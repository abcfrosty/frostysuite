import type { Source } from './organize';

// What is remembered about the source someone played last for a title.
type LastSource = {
    videoId: string,
    addon: string,
    bingeGroup: string | null,
    infoHash: string | null,
    fileIdx: number | null,
    releaseKey: string | null,
    resolution: number | null,
    group: string | null,
    text: string,
    label: string,
};

// 'last' is the very same source, 'family' the same release line for another episode, 'best' the best match.
type PlayReason = 'last' | 'family' | 'best';

type PlayChoice = {
    source: Source,
    reason: PlayReason,
};

const getText = ({ name, description }: Stream) => `${name ?? ''}\n${description ?? ''}`;

const toLastSource = ({ stream, addon, parsed }: Source, videoId: string, label: string): LastSource => ({
    videoId,
    addon: addon.transportUrl,
    bingeGroup: stream.behaviorHints?.bingeGroup ?? null,
    infoHash: stream.infoHash ?? null,
    fileIdx: stream.fileIdx ?? null,
    releaseKey: parsed.releaseKey,
    resolution: parsed.resolution,
    group: parsed.group,
    text: getText(stream),
    label,
});

// Links change from one visit to the next, so the release says whether it is the same source.
const isSameSource = ({ stream, addon, parsed }: Source, last: LastSource) => {
    if (last.infoHash !== null && stream.infoHash) {
        return stream.infoHash === last.infoHash && (stream.fileIdx ?? null) === last.fileIdx;
    }
    if (addon.transportUrl !== last.addon) {
        return false;
    }
    return last.releaseKey !== null ? parsed.releaseKey === last.releaseKey : getText(stream) === last.text;
};

const isSameFamily = ({ addon, parsed }: Source, last: LastSource) => {
    return addon.transportUrl === last.addon && last.group !== null && parsed.group === last.group && parsed.resolution === last.resolution;
};

// The sources of a title in the order to try them. When one is dead, the next one is the fallback.
// Expects the ranked sources; the copies of a release follow right behind it.
const getPlayOrder = (ranked: Source[], last: LastSource | null, videoId: string | null): PlayChoice[] => {
    const all = ranked.flatMap((source) => [source, ...source.alternatives]).filter(({ parsed }) => parsed.kind === 'video');
    const sameVideo = last !== null && last.videoId === videoId;
    const inBingeGroup = (source: Source) => last !== null && last.bingeGroup !== null && source.stream.behaviorHints?.bingeGroup === last.bingeGroup;
    const pick = (reason: PlayReason, matches: (source: Source) => boolean) => all.filter(matches).map((source) => ({ source, reason }));

    const choices: PlayChoice[] = [
        // The core also flags the matching source of a new episode.
        ...pick(last === null || sameVideo ? 'last' : 'family', ({ stream }) => stream.lastUsed === true),
        ...(last !== null && sameVideo ? pick('last', (source) => isSameSource(source, last)) : []),
        ...(last !== null ? [
            ...pick('family', (source) => inBingeGroup(source) && source.addon.transportUrl === last.addon),
            ...pick('family', inBingeGroup),
            ...pick('family', (source) => isSameFamily(source, last)),
        ] : []),
        ...pick('best', () => true),
    ];

    const known = new Set<string>();
    return choices.filter(({ source }) => {
        const isNew = !known.has(source.id);
        known.add(source.id);
        return isNew;
    });
};

export type { LastSource, PlayChoice, PlayReason };
export { toLastSource };
export default getPlayOrder;
