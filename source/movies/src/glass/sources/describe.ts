import type { Source } from './organize';
import type { ParsedStream } from './parse';

const formatResolution = (resolution: number | null) => {
    return resolution === null ? null : resolution === 2160 ? '4K' : resolution === 480 ? 'SD' : `${resolution}p`;
};

const formatSize = (size: number | null) => {
    if (size === null) {
        return null;
    }
    const gigabytes = size / 1024 ** 3;
    return gigabytes >= 1 ? `${gigabytes.toFixed(gigabytes >= 100 ? 0 : 1)} GB` : `${Math.max(1, Math.round(size / 1024 ** 2))} MB`;
};

const getAudioLabel = ({ audio, channels }: ParsedStream) => {
    return [audio[0], channels].filter(Boolean).join(' ') || null;
};

const getFallbackLabel = ({ stream, parsed, addonName }: Source) => {
    const line = (stream.description ?? '').split('\n').map((line) => line.trim()).find((line) => line.length > 0);
    return parsed.release ?? [stream.name?.replace(/\s*\n\s*/g, ' '), line].filter(Boolean).join(' · ') ?? addonName;
};

// The middle of a row: what sets this release apart, most telling first.
const getDetailLabel = (source: Source) => {
    const { parsed } = source;
    const parts = [...parsed.hdr, getAudioLabel(parsed), parsed.junk ?? parsed.source, parsed.codec, parsed.group].filter(Boolean);
    return parts.length > 1 ? parts.join(' · ') : getFallbackLabel(source) || source.addonName;
};

const getChips = ({ parsed }: Source) => {
    return [
        formatResolution(parsed.resolution),
        parsed.hdr[0],
        parsed.audio[0],
        formatSize(parsed.size),
        parsed.cached ? 'Instant' : null,
    ].filter((chip): chip is string => typeof chip === 'string');
};

// Says in a few words which source it is: "4K · 6.9 GB · Comet".
const getSourceLabel = ({ parsed, addonName }: Source) => {
    return [formatResolution(parsed.resolution), formatSize(parsed.size), addonName].filter(Boolean).join(' · ');
};

export { formatResolution, formatSize, getSourceLabel, getChips, getDetailLabel, getFallbackLabel };
