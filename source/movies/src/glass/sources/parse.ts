import { findLanguages } from './languages';

// Add-ons describe a stream in free text, each in its own way. This turns that text into facts.
// A fact that is not in the text stays null: nothing is guessed.

// 'link' opens a website, 'action' is an add-on message or button that is not a video.
type SourceKind = 'video' | 'link' | 'action';

type SourceStream = Pick<Stream, 'name' | 'description'> & Partial<Omit<Stream, 'behaviorHints'>> & {
    title?: string,
    behaviorHints?: { bingeGroup?: string, filename?: string | null, videoSize?: number | null },
};

type ParsedStream = {
    kind: SourceKind,
    release: string | null,
    // Everything in the text that names a release, the file first.
    names: string[],
    releaseKey: string | null,
    resolution: number | null,
    hdr: string[],
    codec: string | null,
    audio: string[],
    channels: string | null,
    size: number | null,
    seeders: number | null,
    source: string | null,
    junk: string | null,
    group: string | null,
    languages: string[],
    multiAudio: boolean,
    tracker: string | null,
    cached: boolean | null,
    torrent: boolean,
};

const VIDEO_EXTENSION = /\.(?:mkv|mp4|avi|m4v|webm|mov|wmv|mpg|mpeg|m2ts|ts|iso|flv)$/i;
const LEADING_SYMBOLS = /^[^\p{L}\p{N}[(]+/u;
const RELEASE_MARK = /(?:\b|_)(?:(?:19|20)\d{2}|S\d{1,3}(?:[ ._-]?E\d{1,4})?|\d{1,2}x\d{2}|\d{3,4}[pi])(?:\b|_)/gi;
const TITLE_AND_NUMBER = /\p{L}.*(?:\b|_)(?:(?:19|20)\d{2}|S\d{1,3}(?:[ ._-]?E\d{1,4})?|\d{1,2}x\d{2})(?:\b|_)/iu;
const NOT_IN_A_RELEASE = /[•|]|\p{Extended_Pictographic}/u;
const QUALITY_MARK = /\b(?:\d{3,4}[pi]|4k|uhd|web|web-?dl|web-?rip|blu-?ray|bd-?rip|remux|hdtv|dvd-?rip|x26[45]|h[ .]?26[45]|hevc)\b/i;

const first = <T>(rules: [RegExp, T][], ...texts: string[]): T | null => {
    for (const text of texts) {
        for (const [pattern, value] of rules) {
            if (pattern.test(text)) {
                return value;
            }
        }
    }
    return null;
};

const every = (rules: [RegExp, string][], text: string): string[] => {
    return rules.filter(([pattern]) => pattern.test(text)).map(([, value]) => value);
};

const RESOLUTIONS: [RegExp, number][] = [
    [/(?<!\d)(?:2160[pi]|3840 ?x ?\d{4})/i, 2160],
    [/(?<!\d)1440[pi]/i, 1440],
    [/(?<!\d)(?:1080[pi]|1920 ?x ?\d{3,4})/i, 1080],
    [/(?<!\d)(?:720[pi]|1280 ?x ?\d{3})/i, 720],
    [/(?<!\d)(?:576|540|480|360|240)[pi]/i, 480],
    [/\b(?:4k|uhd)\b/i, 2160],
    [/\b(?:qhd|2k)\b/i, 1440],
    [/\b(?:fhd|full ?hd)\b/i, 1080],
];

const HDR: [RegExp, string][] = [
    [/\b(?:dv|dovi|dolby[ .]?vision)\b/i, 'Dolby Vision'],
    [/\bhdr10(?:\+|p\b|plus\b)/i, 'HDR10+'],
    [/\bhdr10\b(?!\+)/i, 'HDR10'],
    [/\bhdr\b/i, 'HDR'],
    [/\bhlg\b/i, 'HLG'],
];

const CODECS: [RegExp, string][] = [
    [/\b(?:hevc|[xh][ .]?265)\b/i, 'HEVC'],
    [/\bav1\b/i, 'AV1'],
    [/\b(?:avc|[xh][ .]?264)\b/i, 'H.264'],
    [/\bvp9\b/i, 'VP9'],
    [/\b(?:xvid|divx)\b/i, 'XviD'],
];

const AUDIO: [RegExp, string][] = [
    [/\batmos\b|\bddpa/i, 'Atmos'],
    [/\bdts[ :.-]?x\b/i, 'DTS:X'],
    [/\btrue[ .-]?hd/i, 'TrueHD'],
    [/\bdts[ .-]?hd|\bdts[ .-]?ma\b/i, 'DTS-HD'],
    [/\bdts\b(?![ .:-]?(?:hd|x\b|ma\b))/i, 'DTS'],
    [/\bddpa?(?=\b|\d)|\bdd\+|\be-?ac-?3\b|\bdolby digital plus\b/i, 'DD+'],
    [/(?<!e-?)\bac-?3\b|\bdd(?=\b(?!\+)|\d)|\bdolby digital\b(?! plus)/i, 'DD'],
    [/\bflac/i, 'FLAC'],
    [/\baac/i, 'AAC'],
    [/\bopus\b/i, 'Opus'],
    [/\bmp3\b/i, 'MP3'],
];

const CHANNELS = /(?:(?:ddpa?|dd\+?|aac|e?ac-?3|dts|true[ .-]?hd|ma|flac|atmos|opus)[ .-]?|(?<![\d.]))([2567])([ .])([01])(?!\d|\.\d| ?[KMGT]i?B)/gi;

const SOURCES: [RegExp, string][] = [
    [/\bremux\b/i, 'Remux'],
    [/\bblu-?ray\b|\bbd25\b|\bbd50\b/i, 'BluRay'],
    [/\b(?:bd|br)-?rip\b/i, 'BDRip'],
    [/\bweb[ .-]?dl\b/i, 'WEB-DL'],
    [/\bweb[ .-]?rip\b/i, 'WEBRip'],
    [/\bweb\b/i, 'WEB'],
    [/\bhdtv\b|\bpdtv\b/i, 'HDTV'],
    [/\bdvd(?:[ .-]?rip|[ .-]?scr|r|\d)?\b/i, 'DVD'],
];

// Bare "CAM" and "TS" count in capitals only, so that ordinary words are left alone.
const JUNK: [RegExp, string][] = [
    [/\bCAM\b/, 'Cam recording'],
    [/\b(?:hd-?cam|cam-?rip|hq-?cam)\b/i, 'Cam recording'],
    [/\b(?:hd-?ts|telesync|ts-?rip)\b/i, 'Telesync'],
    [/\b(?:hd-?tc|telecine)\b/i, 'Telecine'],
    [/\b(?:dvd-?|web-?)?scr(?:eener)?\b/i, 'Screener'],
];
const JUNK_IN_RELEASE: [RegExp, string][] = [
    [/\bTS\b/, 'Telesync'],
    [/\bTC\b/, 'Telecine'],
];

const UNCACHED = /[⏳⬇📥]|\bdownload\]|\bun-?cached\b|\bnot cached\b/iu;
const CACHED = /⚡|\[[a-z]{2,12}\+\]|\bcached\b|\binstant\b/iu;

const SIZE = /(\d+(?:[.,]\d+)?)\s?([KMGT])i?B\b(?!\/|ps)/i;
const ICON_SIZE = /[💾📦]\uFE0F?\s*(\d+(?:[.,]\d+)?)\s?([KMGT])i?B\b(?!\/|ps)/iu;
const SEEDERS = /[👤👥🌱]\uFE0F?\s*(\d[\d,]*)|\bseed(?:er)?s?\s*[:=]\s*(\d+)/iu;
const TRACKER = /[⚙🔎🔍🔗]\uFE0F?\s*([^\n\p{Extended_Pictographic}]+)/u;
const GROUP_LABEL = /🏷\uFE0F?\s*([^\n|•\p{Extended_Pictographic}]+)/u;
const GROUP_SUFFIX = /-([a-z0-9]{2,}(?:[-_]No1)?)$/i;
const GROUP_PREFIX = /^\[([^\]]{2,30})\]/;
const NOT_A_GROUP = /^(?:dl|rip|ray|hd|ma|web|unknown|none|n\/a|\d+|\d+p)$/i;
const MULTI_AUDIO = /\b(?:multi(?![ ._-]?subs?)|dual(?:[ ._-]?audio)?)\b/i;

const ACTION_SYMBOL = /[❌⚠🚫⛔🔄🔃ℹ📊]/u;
const ACTION_WORDS = /\b(?:sync(?:hroni[sz]e)?|(?:re)?configur(?:e|ation)|refresh|retry|invalid|expired|unauthori[sz]ed|forbidden|api key|log ?in|sign ?in|rate[ -]?limit\w*|too many requests|time[d-]? ?out|no (?:streams?|results?|sources?|links?)|not (?:found|configured|supported)|unavailable|failed|error|exception|something went wrong|donate|support (?:us|the)|update (?:required|available)|statistics|disabled)\b/i;
const LINK_ACTION_WORDS = /\b(?:sync|(?:re)?configure|error|failed|invalid|expired|donate|support (?:us|the)|update (?:required|available)|log ?in)\b/i;

const UNITS: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };

const toLine = (line: string) => line.replace(LEADING_SYMBOLS, '').trim();

// A file name, or a title with a year or episode and a quality after it.
const looksLikeRelease = (line: string) => {
    return VIDEO_EXTENSION.test(line) || (TITLE_AND_NUMBER.test(line) && QUALITY_MARK.test(line) && !NOT_IN_A_RELEASE.test(line));
};

// What follows the title: a film called "The French Dispatch" is not in French because of its name.
const getTail = (release: string) => {
    for (const match of Array.from(release.matchAll(RELEASE_MARK))) {
        if (match.index > 0) {
            return release.slice(match.index);
        }
    }
    return release;
};

const toWords = (text: string) => text.replace(/_/g, ' ');

const toBytes = (match: RegExpMatchArray | null) => {
    return match !== null ? Math.round(parseFloat(match[1].replace(',', '.')) * UNITS[match[2].toUpperCase()]) : null;
};

const parseGroup = (release: string | null, description: string) => {
    const label = description.match(GROUP_LABEL)?.[1].trim();
    if (label && !NOT_A_GROUP.test(label)) {
        return label;
    }
    if (release === null) {
        return null;
    }
    const base = release.replace(VIDEO_EXTENSION, '').replace(/(?:\s*\[[^\]]*\])+$/, '').trim();
    const suffix = base.match(GROUP_SUFFIX)?.[1] ?? release.match(GROUP_PREFIX)?.[1];
    return suffix && !NOT_A_GROUP.test(suffix) ? suffix : null;
};

const parseChannels = (text: string) => {
    for (const [match, front, separator, back] of Array.from(text.matchAll(CHANNELS))) {
        // "5 1" only means channels right after an audio name: "DDP5 1".
        if (separator === '.' || /^[a-z]/i.test(match)) {
            return `${front}.${back}`;
        }
    }
    return null;
};

const parseCached = (name: string, description: string) => {
    for (const text of [name, description]) {
        if (UNCACHED.test(text)) {
            return false;
        }
        if (CACHED.test(text)) {
            return true;
        }
    }
    return null;
};

const parse = (stream: SourceStream): ParsedStream => {
    const name = stream.name ?? '';
    const description = stream.description ?? stream.title ?? '';
    const { filename, videoSize } = stream.behaviorHints ?? {};

    const lines = `${name}\n${description}`.split('\n').map(toLine).filter((line) => line.length > 0);
    const releases = lines.filter(looksLikeRelease);
    const release = filename || releases.find((line) => VIDEO_EXTENSION.test(line)) || releases[0] || null;
    const details = lines.filter((line) => !releases.includes(line)).join('\n');
    const tails = Array.from(new Set([...(release !== null ? [release] : []), ...releases]), (line) => toWords(getTail(line.replace(VIDEO_EXTENSION, ''))));
    const tail = tails.join('\n');
    const facts = `${tail}\n${details}`;

    const resolution = first(RESOLUTIONS, tail, details);
    const size = typeof videoSize === 'number' && videoSize > 0 ? videoSize : toBytes(description.match(ICON_SIZE) ?? facts.match(SIZE));
    const seeders = description.match(SEEDERS);
    const hdr = every(HDR, facts);
    const audio = every(AUDIO, facts);
    const torrent = typeof stream.infoHash === 'string';
    const isLink = typeof stream.externalUrl === 'string' && !torrent && !stream.url && !stream.ytId;
    const isVideo = torrent || Boolean(stream.ytId) || size !== null || resolution !== null || (release !== null && VIDEO_EXTENSION.test(release));
    const text = `${name}\n${description}`;
    const isAction = isLink ? LINK_ACTION_WORDS.test(text) : !isVideo && (ACTION_SYMBOL.test(text) || ACTION_WORDS.test(text));

    return {
        kind: isAction ? 'action' : isLink ? 'link' : 'video',
        release,
        names: Array.from(new Set([...(release !== null ? [release] : []), ...releases])),
        releaseKey: release !== null && QUALITY_MARK.test(release) ? release.replace(VIDEO_EXTENSION, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') : null,
        resolution,
        hdr: hdr.length > 1 ? hdr.filter((kind) => kind !== 'HDR') : hdr,
        codec: first(CODECS, facts),
        audio,
        channels: parseChannels(facts),
        size,
        seeders: seeders !== null ? parseInt((seeders[1] ?? seeders[2]).replace(/,/g, ''), 10) : null,
        source: first(SOURCES, tail, details),
        junk: first([...JUNK, ...JUNK_IN_RELEASE], tail) ?? first(JUNK, details),
        group: parseGroup(release, description),
        languages: findLanguages(text, facts),
        multiAudio: MULTI_AUDIO.test(facts),
        tracker: description.match(TRACKER)?.[1].trim() || null,
        cached: parseCached(name, description),
        torrent,
    };
};

type Known = { name: unknown, description: unknown, hints: unknown, parsed: ParsedStream };
const known = new WeakMap<object, Known>();

// The core sends new stream objects when only "last used" or the progress changed.
// The links inside stay the same object then, so they are what a parsed text is kept with.
const getKnown = (stream: SourceStream) => {
    const last = known.get(stream.deepLinks ?? stream);
    return last && last.name === stream.name && last.description === (stream.description ?? stream.title) && last.hints === stream.behaviorHints ? last.parsed : null;
};

const isParsed = (stream: SourceStream) => getKnown(stream) !== null;

const parseStream = (stream: SourceStream): ParsedStream => {
    const last = getKnown(stream);
    if (last !== null) {
        return last;
    }
    const parsed = parse(stream);
    known.set(stream.deepLinks ?? stream, { name: stream.name, description: stream.description ?? stream.title, hints: stream.behaviorHints, parsed });
    return parsed;
};

export type { ParsedStream, SourceKind, SourceStream };
export { isParsed };
export default parseStream;
