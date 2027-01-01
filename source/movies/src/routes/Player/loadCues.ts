import subtitlesConverter from '@stremio/stremio-video/src/withHTMLSubtitles/subtitlesConverter';
import subtitlesParser from '@stremio/stremio-video/src/withHTMLSubtitles/subtitlesParser';
import subtitleTypes from '@stremio/stremio-video/src/withHTMLSubtitles/subtitleTypes';

// Times as written in the caption file, without the delay.
type CaptionCue = { start: number, end: number, text: string };

type CaptionFile = { url: string | null, fallbackUrl: string | null, buffer: ArrayBuffer | null };

const read = async ({ url, fallbackUrl, buffer }: CaptionFile, signal: AbortSignal) => {
    if (buffer !== null) {
        return new TextDecoder().decode(buffer);
    }

    let lastError: unknown = new Error('The captions have no address');
    for (const address of [url, fallbackUrl]) {
        if (address === null) continue;
        try {
            const response = await fetch(address, { signal });
            if (response.ok) return await response.text();
            lastError = new Error(`The captions answered ${response.status}`);
        } catch (error) {
            if (signal.aborted) throw error;
            lastError = error;
        }
    }
    throw lastError;
};

// The video part only hands out the captions around the current moment, so the whole file is read here,
// with the same code that puts them on screen.
const loadCues = async (file: CaptionFile, signal: AbortSignal): Promise<CaptionCue[]> => {
    const text = await read(file, signal);
    const format = subtitleTypes.isASSContent(text) ? 'ass' : undefined;
    const { cues } = await subtitlesParser.parse(subtitlesConverter.convert(text, format));
    return cues.map(({ startTime, endTime, text }) => ({ start: startTime, end: endTime, text }));
};

export type { CaptionCue, CaptionFile };
export default loadCues;
