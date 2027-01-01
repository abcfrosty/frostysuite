import { useSyncExternalStore } from 'react';

// What is playing right now, for parts outside the player (night mode, clips, phone remote, watch together).
// Only src/routes/Player writes here. Nobody else touches the video directly.

export type PlayerInfo = {
    // The title's id and type, and the episode or film inside it.
    metaId: string | null,
    type: string | null,
    videoId: string | null,
    title: string,
    // "S1 E3 Name" for a series, otherwise null.
    subtitle: string | null,
    poster: string | null,
    // The address the video itself is read from. Private: never show, log or send it away from this PC.
    videoUrl: string | null,
    // Which sound track of the file is playing, counted from 0.
    audioTrack: number,
    // The captions on screen in milliseconds of the video, null when there are none or they are inside the video.
    // These are the moments they really show at, so captionDelayMs is already in them.
    cues: { start: number, end: number, text: string }[] | null,
    // The captions inside the film that show now, counted from 0. Their text never gets here, the player reads it itself.
    insideCaptions: number | null,
    // The delay the captions have now.
    captionDelayMs: number,
    durationMs: number | null,
    paused: boolean,
    buffering: boolean,
    speed: number,
    // How far one skip goes, as chosen in the settings.
    skipMs: number,
    // 0 to 100.
    volume: number,
    muted: boolean,
};

export type PlayerControls = {
    // Read when needed: the time does not cause redraws.
    getTimeMs: () => number,
    seek: (ms: number) => void,
    setPaused: (paused: boolean) => void,
    // Staying in step with friends takes a slightly different speed for a moment. `shown` is the one people chose.
    setSpeed: (speed: number, shown?: number) => void,
    setVolume: (volume: number) => void,
    setMuted: (muted: boolean) => void,
    // Sets the delay of the captions, replacing the one they have. Positive shows them later.
    // To move them by a bit more: setCaptionDelay(info.captionDelayMs + ms).
    setCaptionDelay: (ms: number) => void,
    next: (() => void) | null,
};

export type PlayerSession = { info: PlayerInfo, controls: PlayerControls };

let session: PlayerSession | null = null;
const listeners = new Set<() => void>();

const setPlayerSession = (value: PlayerSession | null) => {
    if (session === value) return;
    session = value;
    listeners.forEach((listener) => listener());
};

const getPlayerSession = () => session;

const subscribePlayerSession = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const usePlayerSession = () => useSyncExternalStore(subscribePlayerSession, getPlayerSession);

export { getPlayerSession, setPlayerSession, subscribePlayerSession };
export default usePlayerSession;
