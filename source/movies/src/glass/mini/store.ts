import { useSyncExternalStore } from 'react';

// Leaving a film that plays keeps it on in a small picture. Routes keeps the player for it and says here
// whether it is small, the player says what it plays and whether there is anything to keep.

type Player = { path: string, staysOn: () => boolean };
type Routes = { play: (path: string) => void, close: () => void };

let player: Player | null = null;
let routes: Routes | null = null;
let mini = false;
const listeners = new Set<() => void>();

const setPlayer = (value: Player | null) => {
    player = value;
};

const setRoutes = (value: Routes | null) => {
    routes = value;
};

const setMini = (value: boolean) => {
    if (mini === value) return;
    mini = value;
    listeners.forEach((listener) => listener());
};

const staysOn = () => player?.staysOn() === true;
// The film's address. The address bar only has it while the film is large.
const getPlayerPath = () => player?.path ?? null;
// The next episode, in the same small picture.
const playMini = (path: string) => routes?.play(path);
const closeMini = () => routes?.close();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const useMini = () => useSyncExternalStore(subscribe, () => mini);

export { closeMini, getPlayerPath, playMini, setMini, setPlayer, setRoutes, staysOn };
export default useMini;
