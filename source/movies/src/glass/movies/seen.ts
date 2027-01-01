import { findFilm, getLetterboxd, readLetterboxd } from '../letterboxd/store';
import { isWatched, readLibrary } from '../home/library';
import { hasTmdb } from './key';
import { findByImdb, getImdbId } from './tmdb';
import type { Kind, Title } from './types';

// What the person has watched: Stremio's library and, when it is connected, their Letterboxd.

export type Watched = { kind: Kind, imdb: string, name: string, at: number };

const FRESH = 5000;
// Asking TMDB for the number of each watched title happens once per title and month, for the latest ones.
const MAX_LOOKUPS = 600;

let known: { at: number, items: Watched[] } | null = null;

// Newest first.
export const getWatched = (): Watched[] => {
    if (known && Date.now() - known.at < FRESH) return known.items;
    const items = readLibrary()
        .filter((item) => /^tt\d+$/.test(item._id) && (item.type === 'movie' || item.type === 'series') && isWatched(item))
        .map(({ _id, name, type, state, _mtime }) => ({ kind: type as Kind, imdb: _id, name, at: Date.parse(state.lastWatched ?? _mtime ?? '') || 0 }))
        .sort((a, b) => b.at - a.at);
    known = { at: Date.now(), items };
    return items;
};

const tmdbKeys = new Map<string, string>();
// The titles whose IMDb id was asked for, by key.
const asked = new Set<string>();

// TMDB's lists do not name the IMDb id, so the watched titles are looked up the other way round.
export const loadSeen = async (max = MAX_LOOKUPS): Promise<void> => {
    const missing = hasTmdb() ? getWatched().filter(({ imdb }) => !tmdbKeys.has(imdb)).slice(0, max) : [];
    await Promise.all([
        readLetterboxd().catch(() => undefined),
        ...missing.map(async ({ imdb }) => {
            const title = await findByImdb(imdb).catch(() => undefined);
            if (title !== undefined) tmdbKeys.set(imdb, title?.key ?? '');
        }),
    ]);
};

// Enough to tell which of these were watched. Asks for their IMDb ids when that is less than looking up
// everything that was watched.
export const loadSeenOf = async (titles: Title[]): Promise<void> => {
    const missing = getWatched().filter(({ imdb }) => !tmdbKeys.has(imdb));
    const unknown = titles.filter(({ key, imdb, tmdb }) => imdb === null && tmdb !== null && !asked.has(key));
    if (missing.length === 0 || unknown.length === 0 || !hasTmdb()) return;
    if (missing.length <= unknown.length) return loadSeen();
    await Promise.all(unknown.map(async ({ kind, tmdb, key }) => {
        const imdb = await getImdbId(kind, tmdb!).catch(() => undefined);
        if (imdb === undefined) return;
        asked.add(key);
        if (imdb) tmdbKeys.set(imdb, key);
    }));
};

export const createSeenCheck = () => {
    const watched = getWatched();
    const ids = new Set(watched.map(({ imdb }) => imdb));
    const keys = new Set(watched.map(({ imdb }) => tmdbKeys.get(imdb)).filter(Boolean));
    const hasFilms = getLetterboxd().films.length > 0;
    return (title: Title) => {
        if (title.imdb !== null && ids.has(title.imdb) || keys.has(title.key)) return true;
        const film = hasFilms && title.kind === 'movie' ? findFilm(title.name, title.year, title.tmdb) : null;
        return film !== null && (film.watched === true || film.rating !== undefined);
    };
};
