declare module '@stremio/stremio-video/src/withHTMLSubtitles/subtitlesConverter' {
    const converter: { convert: (text: string, format?: 'ass') => string };
    export default converter;
}

declare module '@stremio/stremio-video/src/withHTMLSubtitles/subtitlesParser' {
    const parser: { parse: (text: string) => Promise<{ cues: { startTime: number, endTime: number, text: string }[] }> };
    export default parser;
}

declare module '@stremio/stremio-video/src/withHTMLSubtitles/subtitleTypes' {
    const types: { isASSContent: (text: string) => boolean };
    export default types;
}
