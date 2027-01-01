import type { GlassPrefs } from '../prefs';
import { toLanguageCode } from './languages';
import parseStream from './parse';
import type { ParsedStream } from './parse';

type SourceRules = Pick<GlassPrefs, 'streamQuality' | 'streamMaxGb' | 'streamLanguage' | 'streamHideJunk' | 'streamHideDuplicates' | 'streamPreferCached'>;

type SourceGroup = {
    addon: Addon,
    name: string,
    streams: Stream[],
};

type Source = {
    id: string,
    stream: Stream,
    addon: Addon,
    addonName: string,
    parsed: ParsedStream,
    alternatives: Source[],
    hiddenBecause: string | null,
};

type OrganizedSources = {
    ranked: Source[],
    byAddon: { addon: Addon, name: string, sources: Source[] }[],
    hidden: Source[],
    actions: Source[],
};

const GB = 1024 ** 3;
const STEPS = [480, 720, 1080, 1440, 2160];

// Outside these sizes a file is a sample, a bad encode or too heavy for what it is.
const SANE_GB: Record<number, [number, number]> = {
    2160: [1.5, 45],
    1440: [1, 25],
    1080: [0.4, 20],
    720: [0.15, 8],
    480: [0.05, 3],
};

const getHiddenReason = ({ stream, parsed }: Source, rules: SourceRules) => {
    if (parsed.kind !== 'video' || stream.lastUsed === true) {
        return null;
    }
    if (rules.streamHideJunk && parsed.junk !== null) {
        return parsed.junk;
    }
    if (typeof rules.streamMaxGb === 'number' && rules.streamMaxGb > 0 && parsed.size !== null && parsed.size > rules.streamMaxGb * GB) {
        return `Over ${rules.streamMaxGb} GB`;
    }
    return null;
};

const scoreQualityRule = (resolution: number | null, quality: SourceRules['streamQuality']) => {
    if (quality === 'best') {
        return 0;
    }
    if (resolution === null) {
        return -5;
    }
    const distance = STEPS.indexOf(resolution) - STEPS.indexOf(parseInt(quality, 10));
    // The quality asked for, then the ones below it, then the heavier ones.
    return distance <= 0 ? distance : -10 - distance;
};

const scoreLanguage = ({ languages, multiAudio }: ParsedStream, language: string | null) => {
    if (language === null) {
        return 0;
    }
    if (languages.includes(language)) {
        return 2;
    }
    return multiAudio ? 1 : languages.length === 0 ? 0 : -1;
};

const scoreCached = ({ cached, torrent, seeders }: ParsedStream) => {
    if (cached !== null) {
        return cached ? 2 : 0;
    }
    return torrent && seeders === 0 ? 0 : 1;
};

const scoreSize = ({ size, resolution }: ParsedStream) => {
    if (size === null || resolution === null) {
        return 1;
    }
    const [low, high] = SANE_GB[resolution];
    return size >= low * GB && size <= high * GB ? 2 : 0;
};

const scoreExtras = ({ hdr, audio, source }: ParsedStream) => {
    return (hdr.length > 0 ? 2 : 0) +
        (audio.some((kind) => kind === 'Atmos' || kind === 'TrueHD' || kind === 'DTS:X' || kind === 'DTS-HD') ? 1 : 0) +
        (source === 'Remux' || source === 'BluRay' || source === 'WEB-DL' ? 1 : 0);
};

// Compared from left to right: the first difference decides.
const getScore = ({ stream, parsed }: Source, rules: SourceRules, language: string | null, bingeGroup: string | null) => [
    parsed.kind === 'video' ? 1 : 0,
    parsed.junk === null ? 1 : 0,
    scoreLanguage(parsed, language),
    scoreQualityRule(parsed.resolution, rules.streamQuality),
    rules.streamPreferCached ? scoreCached(parsed) : 0,
    parsed.resolution ?? 600,
    stream.lastUsed === true ? 2 : bingeGroup !== null && stream.behaviorHints?.bingeGroup === bingeGroup ? 1 : 0,
    scoreSize(parsed),
    scoreExtras(parsed),
    parsed.seeders ?? -1,
];

const rank = (sources: Source[], rules: SourceRules, bingeGroup: string | null) => {
    const language = rules.streamLanguage ? toLanguageCode(rules.streamLanguage) : null;
    return sources
        .map((source) => ({ source, score: getScore(source, rules, language, bingeGroup) }))
        .sort((a, b) => {
            const index = a.score.findIndex((value, index) => value !== b.score[index]);
            return index === -1 ? 0 : b.score[index] - a.score[index];
        })
        .map(({ source }) => source);
};

const isSameSize = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) <= Math.max(a, b) * 0.03;

const getHashKey = ({ stream }: Source) => stream.infoHash ? `${stream.infoHash.toLowerCase()}/${stream.fileIdx ?? ''}` : null;

// The same release from several places becomes one source. The best ranked one leads.
const merge = (sources: Source[]) => {
    const byHash = new Map<string, Source>();
    const byRelease = new Map<string, Source[]>();
    const merged: Source[] = [];

    sources.forEach((source) => {
        const hashKey = getHashKey(source);
        const { releaseKey, size } = source.parsed;
        const sameRelease = releaseKey !== null ? byRelease.get(releaseKey) ?? [] : [];
        const lead = (hashKey !== null ? byHash.get(hashKey) : undefined) ?? sameRelease.find((other) => isSameSize(other.parsed.size, size));
        const entry = lead ?? { ...source, alternatives: [] };
        if (lead) {
            lead.alternatives.push(source);
        } else {
            merged.push(entry);
            if (releaseKey !== null) {
                byRelease.set(releaseKey, [...sameRelease, entry]);
            }
        }
        if (hashKey !== null && !byHash.has(hashKey)) {
            byHash.set(hashKey, entry);
        }
    });

    return merged;
};

const organizeSources = (groups: SourceGroup[], rules: SourceRules): OrganizedSources => {
    const hidden: Source[] = [];
    const actions: Source[] = [];
    const shown: Source[] = [];

    const byAddon = groups.map(({ addon, name, streams }) => {
        const sources: Source[] = [];
        streams.forEach((stream, index) => {
            const source: Source = {
                id: `${addon.transportUrl}#${index}`,
                stream,
                addon,
                addonName: name,
                parsed: parseStream(stream),
                alternatives: [],
                hiddenBecause: null,
            };
            source.hiddenBecause = getHiddenReason(source, rules);
            if (source.parsed.kind === 'action') {
                actions.push(source);
            } else if (source.hiddenBecause !== null) {
                hidden.push(source);
            } else {
                sources.push(source);
                shown.push(source);
            }
        });
        return { addon, name, sources };
    }).filter(({ sources }) => sources.length > 0);

    const bingeGroup = shown.find(({ stream }) => stream.lastUsed === true)?.stream.behaviorHints?.bingeGroup ?? null;
    const ranked = rank(shown, rules, bingeGroup);

    return {
        ranked: rules.streamHideDuplicates ? merge(ranked) : ranked,
        byAddon,
        hidden: rank(hidden, rules, bingeGroup),
        actions,
    };
};

export type { OrganizedSources, Source, SourceGroup, SourceRules };
export default organizeSources;
