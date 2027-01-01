import { useCallback, useMemo } from 'react';
import type { RefObject } from 'react';
import getCaptionLimits from './limits';
import useCaptionStyle from './useCaptionStyle';
import type { CaptionStyle } from './style';

type Video = {
    containerRef: RefObject<HTMLElement>,
    state: {
        manifest: { name: string, props: string[] } | null,
        selectedSubtitlesTrackId: string | null,
        selectedExtraSubtitlesTrackId: string | null,
        subtitlesSize: number | null,
        subtitlesOffset: number | null,
        extraSubtitlesSize: number | null,
        extraSubtitlesOffset: number | null,
        assSubtitlesStylingActive: boolean,
    },
    addLocalSubtitles: (filename: string, buffer: ArrayBuffer) => void,
    setSubtitlesSize: (size: number) => void,
    setSubtitlesOffset: (offset: number) => void,
    setSubtitlesTextColor: (color: string) => void,
    setSubtitlesBackgroundColor: (color: string) => void,
    setSubtitlesOutlineColor: (color: string) => void,
    setSubtitlesBold: (bold: boolean) => void,
};

const useCaptionEditor = (video: Video, streamState: StreamState | null, streamStateChanged: (state: Partial<StreamState>) => void) => {
    const [savedStyle, saveStyle] = useCaptionStyle();
    const { manifest, selectedSubtitlesTrackId, selectedExtraSubtitlesTrackId, assSubtitlesStylingActive } = video.state;
    // This title can have its own size and height, set with the keyboard.
    const size = streamState?.subtitleSize ?? savedStyle.size;
    const offset = streamState?.subtitleOffset ?? savedStyle.offset;
    const style = useMemo(() => ({ ...savedStyle, size, offset }), [savedStyle, size, offset]);

    const limits = useMemo(() => getCaptionLimits({
        manifest,
        embedded: selectedSubtitlesTrackId !== null,
        external: selectedExtraSubtitlesTrackId !== null,
        ownStyling: assSubtitlesStylingActive,
    }), [manifest, selectedSubtitlesTrackId, selectedExtraSubtitlesTrackId, assSubtitlesStylingActive]);

    const onPreview = useCallback((changes: Partial<CaptionStyle>) => {
        if (changes.size !== undefined) video.setSubtitlesSize(changes.size);
        if (changes.offset !== undefined) video.setSubtitlesOffset(changes.offset);
        if (changes.textColor !== undefined) video.setSubtitlesTextColor(changes.textColor);
        if (changes.backgroundColor !== undefined) video.setSubtitlesBackgroundColor(changes.backgroundColor);
        if (changes.outlineColor !== undefined) video.setSubtitlesOutlineColor(changes.outlineColor);
        if (changes.bold !== undefined) video.setSubtitlesBold(changes.bold);
    }, [video]);

    const onChange = useCallback((changes: Partial<CaptionStyle>) => {
        onPreview(changes);
        saveStyle(changes);
        if (changes.size !== undefined || changes.offset !== undefined) {
            streamStateChanged({
                ...(changes.size !== undefined && { subtitleSize: changes.size }),
                ...(changes.offset !== undefined && { subtitleOffset: changes.offset }),
            });
        }
    }, [onPreview, saveStyle, streamStateChanged]);

    const onFile = useCallback(async (file: File) => {
        video.addLocalSubtitles(file.name, await file.arrayBuffer());
    }, [video]);

    return useMemo(() => ({
        style,
        limits,
        containerRef: video.containerRef,
        visible: selectedSubtitlesTrackId !== null,
        onStylePreview: onPreview,
        onStyleChange: onChange,
        onFile,
    }), [style, limits, video.containerRef, selectedSubtitlesTrackId, onPreview, onChange, onFile]);
};

export default useCaptionEditor;
