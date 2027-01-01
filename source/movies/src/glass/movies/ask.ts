import { getCatalog, getMeta, searchCinemeta } from './cinemeta';
import { getGenre } from './genres';
import { hasTmdb } from './key';
import { normalize } from './text';
import * as tmdb from './tmdb';
import type { Kind, Title } from './types';

// The questions other screens ask. Each has an answer with and without a TMDB key.

const orWithout = async <T>(withKey: () => Promise<T>, without: () => Promise<T>): Promise<T> => {
    if (!hasTmdb()) return without();
    try {
        return await withKey();
    } catch {
        return without();
    }
};

export const trending = (kind: Kind, page = 1): Promise<Title[]> => orWithout(
    async () => (await tmdb.getTrending(kind, 'week', page)).items,
    () => getCatalog(kind, 'top', page - 1)
);

export const titleFromImdb = (kind: Kind, imdb: string): Promise<Title | null> => orWithout(
    async () => await tmdb.findByImdb(imdb) ?? getMeta(kind, imdb),
    () => getMeta(kind, imdb)
);

const overlap = (a: string[], b: string[]) => a.filter((item) => b.includes(item)).length;

const STOP = new Set('about after again their there these those which while where when with from have into that this they them than then what will your himself herself themselves against before between other being only must finds find young world life story years year'.split(' '));
const words = (text: string) => [...new Set(normalize(text).split(' ').filter((word) => word.length > 3 && !STOP.has(word)))];

export const likeness = (a: Title, b: Title) => {
    const genres = overlap(a.genres, b.genres);
    const union = new Set([...a.genres, ...b.genres]).size || 1;
    return genres / union * 4
        + overlap(a.directors, b.directors) * 2
        + overlap(a.cast, b.cast)
        + Math.min(overlap(words(a.overview), words(b.overview)), 5) * 0.8
        + (a.year && b.year ? Math.max(0, 1 - Math.abs(a.year - b.year) / 25) : 0)
        + (b.rating ? (b.rating - 6) * 0.3 : -0.5);
};

// Without a key: the best known titles of the same genres, those with the most in common first.
export const likeWithoutKey = async (title: Title): Promise<Title[]> => {
    const full = title.imdb && title.genres.length === 0 ? await getMeta(title.kind, title.imdb) ?? title : title;
    const genres = full.genres.map((id) => getGenre(id)?.cinemeta).filter((name): name is string => name !== undefined);
    const pages = await Promise.all((genres.length > 0 ? genres.slice(0, 3) : [undefined]).flatMap((genre) => (
        [0, 1, 2, 3].map((page) => getCatalog(full.kind, 'top', page, genre).catch(() => [] as Title[]))
    )));
    const found = new Map(pages.flat().filter(({ imdb }) => imdb !== full.imdb).map((item) => [item.key, item]));
    return [...found.values()]
        .map((item) => ({ item, score: likeness(full, item) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 60)
        .map(({ item }) => item);
};

// Takes what is known of a title, at least its kind and one of its two ids.
export const recommendations = (title: Pick<Title, 'kind' | 'imdb' | 'tmdb'> & Partial<Title>): Promise<Title[]> => orWithout(
    async () => {
        const id = title.tmdb ?? (title.imdb ? (await tmdb.findByImdb(title.imdb))?.tmdb : null);
        if (!id) return [];
        const [recommended, similar] = await Promise.all([
            tmdb.getRecommendations(title.kind, id),
            tmdb.getSimilar(title.kind, id),
        ]);
        return [...new Map([...recommended.items, ...similar.items].map((item) => [item.key, item])).values()];
    },
    async () => {
        const full = title.imdb ? await getMeta(title.kind, title.imdb) : null;
        return full ? likeWithoutKey(full) : [];
    }
);

// Every other part of the app knows titles by their IMDb id.
export const imdbIdOf = async (title: Title): Promise<string | null> => {
    if (title.imdb) return title.imdb;
    if (title.tmdb && hasTmdb()) {
        const id = await tmdb.getImdbId(title.kind, title.tmdb).catch(() => null);
        if (id) return id;
    }
    const found = await searchCinemeta(title.kind, title.name).catch(() => [] as Title[]);
    return found.find(({ name, year }) => normalize(name) === normalize(title.name) && (!title.year || !year || Math.abs(year - title.year) <= 1))?.imdb ?? null;
};

// The page of a title. A movie opens with its sources at once, a series with its episodes.
export const detailsHref = (kind: Kind, imdb: string) => `#/metadetails/${kind}/${imdb}${kind === 'movie' ? `/${imdb}` : ''}`;
