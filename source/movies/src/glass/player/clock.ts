import { useSyncExternalStore } from 'react';

// Playback values that change several times a second. They live outside the player's React state,
// so a tick only redraws the few parts that show them (time bar, timers), not the whole player.

type LiveTiming = { start: number, end: number, tolerance: number };

type ClockState = {
    time: number | null,
    buffered: number | null,
    live: LiveTiming | null,
    extraSubtitlesPreview: { startTime: number, endTime: number, text: string }[],
};

type Clock = {
    get: () => ClockState,
    set: (changes: Partial<ClockState>) => void,
    subscribe: (listener: () => void) => () => void,
};

const CLOCK_PROPS = ['time', 'buffered', 'live', 'extraSubtitlesPreview'];

const createClock = (): Clock => {
    let state: ClockState = { time: null, buffered: null, live: null, extraSubtitlesPreview: [] };
    const listeners = new Set<() => void>();

    return {
        get: () => state,
        set: (changes) => {
            const keys = Object.keys(changes) as (keyof ClockState)[];
            if (keys.every((key) => state[key] === changes[key])) return;
            state = { ...state, ...changes };
            listeners.forEach((listener) => listener());
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
};

// The selector has to return a plain value or an object that stays the same while nothing changed.
const useClock = <T>(clock: Clock, selector: (state: ClockState) => T): T => {
    return useSyncExternalStore(clock.subscribe, () => selector(clock.get()));
};

// Runs the callback now and again each time the playback position moves, without drawing anything.
const watchTime = (clock: Clock, callback: (time: number | null) => void) => {
    let last = clock.get().time;
    callback(last);
    return clock.subscribe(() => {
        const { time } = clock.get();
        if (time === last) return;
        last = time;
        callback(time);
    });
};

export type { Clock, ClockState, LiveTiming };
export { CLOCK_PROPS, createClock, useClock, watchTime };
