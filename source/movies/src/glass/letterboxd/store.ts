import { useEffect, useSyncExternalStore } from 'react';
import { readBox, writeBox } from '../home/box';
import { getPersonId } from '../home/library';
import { filmKey, mergeFilms, nameKey } from './films';
import type { Film } from './films';

// What came from Letterboxd, kept on this PC only. The export and the feed stay apart, so a newer
// export replaces the older one and doesn't leave films behind that were taken off the watchlist.
type Data = {
    user: string | null,
    feed: Film[],
    feedAt: number | null,
    export: Film[],
    exportAt: number | null,
};

type Letterboxd = {
    // False until what is kept has been read.
    ready: boolean,
    data: Data,
    films: Film[],
};

const EMPTY: Data = { user: null, feed: [], feedAt: null, export: [], exportAt: null };
const NOTHING: Letterboxd = { ready: false, data: EMPTY, films: [] };
// Says that there is something to read, so people without Letterboxd never open the box.
const FLAG = 'glass-letterboxd';

let person: string | null = null;
let state = NOTHING;
let byName = new Map<string, Film[]>();
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const flagKey = () => `${FLAG}:${person}`;
const boxKey = () => `letterboxd:${person}`;

const setState = (data: Data) => {
    const films = mergeFilms(data.export, data.feed);
    byName = new Map();
    films.forEach((film) => {
        const key = nameKey(film.name);
        byName.set(key, [...byName.get(key) ?? [], film]);
    });
    state = { ready: true, data, films };
    listeners.forEach((listener) => listener());
};

const read = () => {
    // People who share this browser keep their own films.
    const current = getPersonId();
    if (person !== current) {
        person = current;
        state = NOTHING;
        byName = new Map();
        reading = null;
    }
    return reading ??= (async () => {
        const wanted = person;
        const kept = localStorage.getItem(flagKey()) !== null ? await readBox<Data>(boxKey()) : null;
        if (person === wanted) setState({ ...EMPTY, ...kept });
    })();
};

const change = async (changes: Partial<Data>) => {
    await read();
    const data = { ...state.data, ...changes };
    const empty = data.user === null && data.export.length === 0;
    if (empty) {
        localStorage.removeItem(flagKey());
    } else {
        localStorage.setItem(flagKey(), '1');
    }
    setState(data);
    await writeBox(boxKey(), empty ? null : data);
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getState = () => state;

const useLetterboxd = () => {
    useEffect(() => {
        read();
    }, []);
    return useSyncExternalStore(subscribe, getState);
};

// Letterboxd and IMDb sometimes disagree by one year. Two films with one name in neighbouring
// years are left alone then: a wrong rating is worse than none.
const findFilm = (name: string | null | undefined, year: number | null, tmdb: number | null = null): Film | null => {
    const films = name ? byName.get(nameKey(name)) : undefined;
    if (!films) return null;
    const byNumber = tmdb !== null ? films.find((film) => film.tmdb === tmdb) : undefined;
    if (byNumber) return byNumber;
    const exact = films.find((film) => film.year === year);
    if (exact) return exact;
    // Without a year it could be another film of the same name.
    if (year === null) return null;
    const near = films.filter((film) => film.year !== null && Math.abs(film.year - year) === 1);
    return near.length === 1 ? near[0] : null;
};

const useOwnRating = (name: string | null | undefined, year: number | null, enabled = true) => {
    useEffect(() => {
        if (enabled) read();
    }, [enabled]);
    return useSyncExternalStore(subscribe, () => enabled ? findFilm(name, year)?.rating ?? null : null);
};

export type { Data, Letterboxd };
export { change as changeLetterboxd, filmKey, findFilm, getState as getLetterboxd, read as readLetterboxd, subscribe as subscribeLetterboxd, useOwnRating };
export default useLetterboxd;
