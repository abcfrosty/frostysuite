import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveRef } from 'stremio/common';
import { watchTime } from 'stremio/glass/player/clock';
import type { Clock } from 'stremio/glass/player/clock';
import turnOffPc from 'stremio/glass/night/turnOff';
import useSleep, { EXTRA_MINUTES, MINUTE, getSleep, getTurnOff, setSleep } from 'stremio/glass/player/sleep/store';

const FADE_MS = 20000;
const FADE_STEP_MS = 250;
// Another episode is not worth starting for less than this.
const TOO_SHORT_MS = MINUTE;

type Options = {
    clock: Clock,
    duration: number | null,
    speed: number | null,
    paused: boolean | null,
    stream: unknown,
    setFade: (level: number) => void,
    pause: () => void,
};

const useSleepTimer = ({ clock, duration, speed, paused, stream, setFade, pause }: Options) => {
    const sleep = useSleep();
    const [fading, setFading] = useState(false);
    // True from the moment the timer stopped the video until the person goes on watching.
    const [asleep, setAsleepState] = useState(false);
    const asleepRef = useRef(false);
    const pauseRef = useLiveRef(pause);

    const setAsleep = useCallback((value: boolean) => {
        asleepRef.current = value;
        setAsleepState(value);
    }, []);

    const getLeftInVideo = useCallback(() => {
        const { time } = clock.get();
        return duration !== null && time !== null ? Math.max(0, duration - time) / (speed || 1) : null;
    }, [clock, duration, speed]);

    const stop = useCallback(() => {
        const turnOff = getTurnOff();
        setSleep(null);
        setAsleep(true);
        pauseRef.current();
        setFade(1);
        if (turnOff) turnOffPc();
    }, [setAsleep, setFade]);

    useEffect(() => {
        if (sleep === null) {
            setFade(1);
            setFading(false);
            return;
        }

        const fade = (left: number | null) => {
            const near = left !== null && left < FADE_MS && paused === false;
            setFade(near ? Math.max(0, left / FADE_MS) : 1);
            setFading(near);
        };

        if (sleep.mode === 'episode') {
            return watchTime(clock, () => fade(getLeftInVideo()));
        }

        let timeout = 0;
        const step = () => {
            const left = sleep.at - Date.now();
            if (left <= 0) {
                stop();
                return;
            }
            fade(left);
            timeout = window.setTimeout(step, left <= FADE_MS ? FADE_STEP_MS : left - FADE_MS);
        };
        step();
        return () => window.clearTimeout(timeout);
    }, [sleep, clock, paused, getLeftInVideo, setFade, stop]);

    // The timer can run out while the next video is still loading. That one must not start by itself.
    useEffect(() => {
        if (asleepRef.current && paused === false) pauseRef.current();
    }, [paused, stream]);

    // "After this episode" means the one on screen, not the first one of tomorrow.
    useEffect(() => () => {
        if (getSleep()?.mode === 'episode') setSleep(null);
    }, []);

    const addTime = useCallback(() => {
        const current = getSleep();
        if (current === null) return;
        const at = current.mode === 'time' ? current.at : Date.now() + (getLeftInVideo() ?? 0);
        setSleep({ mode: 'time', at: at + EXTRA_MINUTES * MINUTE });
    }, [getLeftInVideo]);

    // Asked when a video ends, before anything else gets to start.
    const endsHere = useCallback(() => {
        const current = getSleep();
        return asleepRef.current || (current !== null && (current.mode === 'episode' || current.at - Date.now() < TOO_SHORT_MS));
    }, []);

    const isAsleep = useCallback(() => asleepRef.current, []);
    const wake = useCallback(() => setAsleep(false), [setAsleep]);

    return { sleep, fading, asleep, isAsleep, wake, stop, addTime, endsHere };
};

export default useSleepTimer;
