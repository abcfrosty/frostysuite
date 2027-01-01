import { useSyncExternalStore } from 'react';
import { COMPANION_URL, companion } from '../companion';
import openSocket, { LinkSocket } from '../link/socket';
import { NIGHT_MARK } from './resume';

export type NightScreen = {
    id: string,
    label: string,
    primary: boolean,
    // The film runs here, so this one never goes dark.
    movie: boolean,
    // 0 to 100. Below LOWEST_LIGHT a black sheet does the rest.
    value: number,
    // The monitor lets the PC change its brightness.
    ownLight: boolean,
    // Blacked out for now. The value from before comes back with "Show".
    black: boolean,
};

export type Night = { on: boolean, screens: NightScreen[] | null, busy: boolean, error: string | null };

const LOWEST_LIGHT = 30;

let night: Night = { on: false, screens: null, busy: false, error: null };
const listeners = new Set<() => void>();

const update = (changes: Partial<Night>) => {
    night = { ...night, ...changes };
    listeners.forEach((listener) => listener());
};

// The companion ends night mode when this connection stays away: the screens never stay dark
// because the app was closed or crashed. It lives here, so leaving the player changes nothing.
let hold: LinkSocket | null = null;

const receive = (answer: { on: boolean, screens: NightScreen[] }) => {
    update({ ...answer, error: null });
    if (answer.on && hold === null) {
        sessionStorage.setItem(NIGHT_MARK, '1');
        // Asks again after every reconnect too: it may have ended meanwhile.
        hold = openSocket(`${COMPANION_URL.replace('http', 'ws')}/night/hold`, { onOpen: load, onMessage: load });
    } else if (!answer.on) {
        sessionStorage.removeItem(NIGHT_MARK);
        hold?.close();
        hold = null;
    }
};

const fail = (error: unknown) => update({
    error: error instanceof TypeError ? 'The companion does not answer. Start it and try again.' : (error as Error).message,
});

const ask = async (path: string, body?: unknown) => {
    try {
        receive(await companion(path, body));
    } catch (error) {
        fail(error);
    }
};

const load = () => ask('/night/state');

const change = async (path: string, body: object) => {
    if (night.busy) return;
    update({ busy: true });
    await ask(path, body);
    update({ busy: false });
};

const toggle = () => night.on ? change('/night/stop', {}) : change('/night/start', {});

// One screen, or every one but the film's. Outside of night mode it starts it, so there is always a way back.
const blackout = (on: boolean, id?: string) => night.on ? change('/night/black', { id, on }) : change('/night/start', { black: true });

// Monitors are slow. While one change is on its way only the newest value of each screen waits.
// Each knows whether it was meant for the night: once that is over the companion leaves the screen alone.
const waiting = new Map<string, { value: number, night: boolean }>();
let sending = false;

const setBrightness = async (id: string, value: number) => {
    waiting.set(id, { value: Math.round(value), night: night.on });
    update({ screens: night.screens?.map((screen) => screen.id === id ? { ...screen, value, black: false } : screen) ?? null });
    if (sending) return;
    sending = true;
    try {
        while (waiting.size > 0) {
            const [next] = waiting;
            waiting.delete(next[0]);
            await companion('/night/value', { id: next[0], ...next[1] });
        }
    } catch (error) {
        waiting.clear();
        await load();
        fail(error);
    }
    sending = false;
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const useNight = () => useSyncExternalStore(subscribe, () => night);

export { LOWEST_LIGHT, blackout, load, setBrightness, toggle };
export default useNight;
