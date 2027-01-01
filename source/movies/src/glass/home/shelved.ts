import type { useCore } from 'stremio/core';
import { getPersonId, readLibrary, type StoredItem } from './library';

// Something they once began and took out of the library keeps the place where they stopped, unseen.
// Putting it on the watchlist brings that place back too, and with it the core counts the title as being
// watched. It stays out of "Continue watching" until it really is played on: then the place changes.
// The place itself is never touched, so its own page still offers to resume.

const KEY = 'glass-shelved';

type Shelved = Record<string, number>;
type Shown = { _id: string, progress?: number };

const readAll = (): Record<string, Shelved> => {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return kept !== null && typeof kept === 'object' && !Array.isArray(kept) ? kept : {};
    } catch {
        return {};
    }
};

// The same number the core works out, so what it lists can be compared without asking for more.
const progressOf = ({ state }: StoredItem) => (state.duration ?? 0) > 0 ? (state.timeOffset ?? 0) / state.duration! * 100 : 0;

const shelve = (id: string) => {
    const item = readLibrary().find(({ _id }) => _id === id);
    // `temp` is what the core calls a title that is being watched without having been kept: that one is in the row already.
    if (!item || !item.removed || item.temp || !((item.state.timeOffset ?? 0) > 0)) return;
    const all = readAll();
    const person = getPersonId();
    localStorage.setItem(KEY, JSON.stringify({ ...all, [person]: { ...all[person], [id]: progressOf(item) } }));
};

const CLOSE = 1e-6;

// What was put back on the watchlist before this was known, once for each person. Playing notes the time in both
// places, so a title that changed well after it was last watched was only added since. And a title that was opened
// for a moment was never being watched.
const SWEPT = 'glass-shelved-swept';
const ADDED_LATER = 5 * 60 * 1000;
const A_MOMENT = 2 * 60 * 1000;

const sweep = () => {
    const person = getPersonId();
    try {
        const swept: string[] = JSON.parse(localStorage.getItem(SWEPT) ?? '[]');
        if (swept.includes(person)) return;
        const items = readLibrary();
        // Right after the start, or right after a login, there is nothing to look through yet.
        if (items.length === 0) return;
        const stuck = items.filter(({ removed, temp, type, state, _mtime }) => !removed && !temp && type === 'movie' && (state.timeOffset ?? 0) > 0 &&
            (!state.lastWatched || Date.parse(_mtime ?? '') - Date.parse(state.lastWatched) > ADDED_LATER || state.timeOffset! < A_MOMENT));
        const all = readAll();
        localStorage.setItem(KEY, JSON.stringify({ ...all, [person]: { ...Object.fromEntries(stuck.map((item) => [item._id, progressOf(item)])), ...all[person] } }));
        localStorage.setItem(SWEPT, JSON.stringify([...swept, person]));
    } catch (error) {
        console.error('The watchlist could not be looked through', error);
    }
};

export const getShelvedCheck = () => {
    sweep();
    const shelved = readAll()[getPersonId()] ?? {};
    return ({ _id, progress }: Shown) => _id in shelved && Math.abs((progress ?? 0) - shelved[_id]) < CLOSE;
};

// The only way a title gets into the library from here.
export const addToLibrary = <T extends { id: string }>(core: ReturnType<typeof useCore>, item: T) => {
    shelve(item.id);
    core.transport.dispatch({ action: 'Ctx', args: { action: 'AddToLibrary', args: item } });
};
