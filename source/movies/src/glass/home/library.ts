import { nameKey } from '../letterboxd/films';

// Stremio's own library, read from where the core keeps it on this PC. The lists the core hands out
// come one page at a time and leave out how long something was watched. Only ever read here.
export type StoredItem = {
    _id: string,
    name: string,
    type: string,
    poster?: string | null,
    posterShape?: string,
    removed?: boolean,
    temp?: boolean,
    _ctime?: string | null,
    _mtime?: string | null,
    state: {
        lastWatched?: string | null,
        timeWatched?: number,
        timeOffset?: number,
        overallTimeWatched?: number,
        timesWatched?: number,
        flaggedWatched?: number,
        duration?: number,
        video_id?: string | null,
        watched?: string | null,
    },
};

// A day where the person is, like 2026-12-31.
export const toDay = (date: Date | string | number = new Date()): string => {
    const local = new Date(date);
    return [local.getFullYear(), local.getMonth() + 1, local.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
};

const parse = (key: string): any => {
    try {
        return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
        return null;
    }
};

// Whose library this is. People who share this browser have their own rows and films.
let person: string | null = null;

export const getPersonId = (): string => person ??= parse('profile')?.auth?.user?._id ?? 'guest';

// Home says so when somebody else signs in.
export const setPersonId = (id: string | null | undefined) => {
    person = id ?? 'guest';
};

export const readLibrary = (): StoredItem[] => {
    const person = getPersonId();
    // The recent ones are kept apart because they change often, so they are the newer copy.
    const items = ['library', 'library_recent'].flatMap((key) => {
        const bucket = parse(key);
        return bucket?.items && (bucket.uid ?? 'guest') === person ? Object.entries<StoredItem>(bucket.items) : [];
    });
    return [...new Map(items).values()].filter((item) => item?._id && item.name && item.state);
};

const FINISHED = 0.7;

export const isWatched = ({ type, state }: StoredItem) => (
    (state.timesWatched ?? 0) > 0 || (state.flaggedWatched ?? 0) > 0
    || (type === 'movie' && (state.duration ?? 0) > 0 && (state.timeWatched ?? 0) >= state.duration! * FINISHED)
);

// Something somebody began belongs into "Continue watching", not into the picks.
export const isStarted = (item: StoredItem) => isWatched(item) || (item.state.timeOffset ?? 0) > 0 || (item.state.overallTimeWatched ?? 0) > 0;

export type Known = { ids: Set<string>, names: Set<string> };

export const getStarted = (library: StoredItem[]): Known => {
    const started = library.filter(isStarted);
    return {
        ids: new Set(started.map(({ _id }) => _id)),
        names: new Set(started.map(({ name, type }) => `${type}|${nameKey(name)}`)),
    };
};

const lastWatched = ({ state }: StoredItem) => state.lastWatched ?? '';

// What the picks lean on: the last things somebody really watched.
export const getRecentlyWatched = (library: StoredItem[]) => library
    .filter((item) => ['movie', 'series'].includes(item.type) && /^tt\d+$/.test(item._id) && isWatched(item) && lastWatched(item))
    .sort((a, b) => lastWatched(b).localeCompare(lastWatched(a)));
