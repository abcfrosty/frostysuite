import { useSyncExternalStore } from 'react';

// Kept only while the app is open: a timer from yesterday should not stop anything today.
type Sleep = { mode: 'episode' } | { mode: 'time', at: number };

const MINUTE = 60000;
const EXTRA_MINUTES = 15;

let sleep: Sleep | null = null;
// Turning the PC off belongs to one timer: without it, it is off again. It is never remembered.
let turnOff = false;
const listeners = new Set<() => void>();

const getSleep = () => sleep;

const setSleep = (value: Sleep | null) => {
    sleep = value;
    if (value === null) turnOff = false;
    listeners.forEach((listener) => listener());
};

const sleepIn = (minutes: number) => setSleep({ mode: 'time', at: Date.now() + minutes * MINUTE });

const getTurnOff = () => turnOff;

const setTurnOff = (value: boolean) => {
    turnOff = value;
    if (value && sleep === null) sleep = { mode: 'episode' };
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const useTurnOff = () => useSyncExternalStore(subscribe, getTurnOff);
const useSleep = () => useSyncExternalStore(subscribe, getSleep);

export type { Sleep };
export { MINUTE, EXTRA_MINUTES, getSleep, setSleep, sleepIn, getTurnOff, setTurnOff, useTurnOff };
export default useSleep;
