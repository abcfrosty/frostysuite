import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useLiveRef } from 'stremio/common';
import { setPlayerSession } from 'stremio/glass/player/session';
import type { PlayerControls } from 'stremio/glass/player/session';
import type { Clock } from 'stremio/glass/player/clock';
import loadCues from './loadCues';
import type { CaptionCue, CaptionFile } from './loadCues';

type VideoState = {
    stream: unknown,
    loaded?: boolean | null,
    paused: boolean | null,
    buffering: boolean | null,
    duration: number | null,
    volume: number | null,
    muted: boolean | null,
    playbackSpeed: number | null,
    audioTracks?: { id: string }[] | null,
    selectedAudioTrackId?: string | null,
    subtitlesTracks?: { id: string, origin?: string }[] | null,
    selectedSubtitlesTrackId?: string | null,
    extraSubtitlesDelay: number | null,
};

type Options = {
    containerRef: RefObject<HTMLElement>,
    clock: Clock,
    state: VideoState,
    captionFile: CaptionFile | null,
    metaId: string | null,
    type: string | null,
    videoId: string | null,
    title: string,
    subtitle: string | null,
    poster: string | null,
    // Where the video comes from when the browser itself does not know, for example when it is converted first.
    sourceUrl: string | null,
    stopped: boolean,
    skipMs: number,
    controls: Omit<PlayerControls, 'getTimeMs'>,
};

const NO_CUES: CaptionCue[] = [];

const usePlayerSession = ({ containerRef, clock, state, captionFile, metaId, type, videoId, title, subtitle, poster, sourceUrl, stopped, skipMs, controls }: Options) => {
    const live = useLiveRef({ controls });
    const [videoUrl, setVideoUrl] = useState<string | null>(null);
    const [loadedCues, setLoadedCues] = useState<CaptionCue[]>(NO_CUES);
    const started = useRef(false);
    const hasStream = state.stream !== null;
    // Changing the source empties the player for a moment. Whoever watches along should not notice.
    started.current ||= hasStream;

    useEffect(() => {
        const current = state.loaded ? containerRef.current?.querySelector('video')?.currentSrc : null;
        const original = sourceUrl !== null && /^https?:/.test(sourceUrl) ? sourceUrl : null;
        const converted = !current || current.startsWith('blob:') || /\/hlsv2\//.test(current);
        setVideoUrl(converted ? original : current);
    }, [containerRef, state.loaded, state.stream, sourceUrl]);

    useEffect(() => {
        setLoadedCues(NO_CUES);
        if (captionFile === null) return;

        const abort = new AbortController();
        loadCues(captionFile, abort.signal)
            .then((cues) => !abort.signal.aborted && setLoadedCues(cues))
            .catch((error) => !abort.signal.aborted && console.warn('The caption times could not be read', error));
        return () => abort.abort();
    }, [captionFile]);

    const captionDelayMs = state.extraSubtitlesDelay ?? 0;
    const cues = useMemo(() => {
        return loadedCues.length > 0 ? loadedCues.map(({ start, end, text }) => ({ start: start + captionDelayMs, end: end + captionDelayMs, text })) : null;
    }, [loadedCues, captionDelayMs]);

    const canGoNext = controls.next !== null;
    const stableControls = useMemo((): PlayerControls => ({
        getTimeMs: () => {
            const seconds = containerRef.current?.querySelector('video')?.currentTime;
            const { time } = clock.get();
            return time !== null && typeof seconds === 'number' ? Math.round(seconds * 1000) : time ?? 0;
        },
        seek: (ms) => live.current.controls.seek(ms),
        setPaused: (paused) => live.current.controls.setPaused(paused),
        setSpeed: (speed, shown) => live.current.controls.setSpeed(speed, shown),
        setVolume: (volume) => live.current.controls.setVolume(volume),
        setMuted: (muted) => live.current.controls.setMuted(muted),
        setCaptionDelay: (ms) => live.current.controls.setCaptionDelay(ms),
        next: canGoNext ? () => live.current.controls.next?.() : null,
    }), [containerRef, clock, canGoNext]);

    const isStarted = started.current;
    const paused = state.paused ?? stopped;
    const buffering = !stopped && (!hasStream || state.loaded !== true || state.buffering === true);
    const audioTrack = Math.max(0, state.audioTracks?.findIndex(({ id }) => id === state.selectedAudioTrackId) ?? 0);
    const inside = state.subtitlesTracks?.filter(({ id }) => id.startsWith('EMBEDDED_')).findIndex(({ id }) => id === state.selectedSubtitlesTrackId) ?? -1;
    const insideCaptions = captionFile === null && inside >= 0 ? inside : null;
    const session = useMemo(() => isStarted ? {
        info: {
            metaId, type, videoId, title, subtitle, poster, videoUrl, audioTrack, cues, insideCaptions, captionDelayMs, paused, buffering,
            durationMs: state.duration,
            speed: state.playbackSpeed ?? 1,
            skipMs,
            volume: state.volume ?? 100,
            muted: state.muted === true,
        },
        controls: stableControls,
    } : null, [isStarted, metaId, type, videoId, title, subtitle, poster, videoUrl, audioTrack, cues, insideCaptions, captionDelayMs, paused, buffering, state.duration, state.playbackSpeed, skipMs, state.volume, state.muted, stableControls]);

    useEffect(() => setPlayerSession(session), [session]);
    useEffect(() => () => setPlayerSession(null), []);
};

export default usePlayerSession;
