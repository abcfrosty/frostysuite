import { fromCinemetaGenres } from './genres';
import { countryCode } from './places';
import { askCinemeta } from './request';
import type { Kind, Title } from './types';

// Stremio's own open catalog. It needs no key and says genre, year, length, country, director, three
// actors and the IMDb rating, but not how many people voted.

export const PAGE_SIZE = 50;

const toMinutes = (text: unknown) => {
    if (typeof text !== 'string') return null;
    const hours = Number(text.match(/(\d+)\s*h/)?.[1] ?? 0);
    const minutes = Number(text.match(/(\d+)\s*m/)?.[1] ?? (hours ? 0 : text.match(/^\d+$/)?.[0] ?? 0));
    return hours * 60 + minutes || null;
};

const toList = (value: unknown): string[] => (
    Array.isArray(value) ? value.filter((item) => typeof item === 'string') : typeof value === 'string' && value.length > 0 ? value.split(/,\s*/) : []
);

export const toTitle = (raw: any, kind: Kind): Title => ({
    key: `${kind}:${raw.imdb_id ?? raw.id}`,
    kind,
    name: raw.name ?? '',
    originalName: null,
    year: Number(String(raw.year ?? raw.releaseInfo ?? '').slice(0, 4)) || null,
    date: typeof raw.released === 'string' ? raw.released.slice(0, 10) : null,
    imdb: raw.imdb_id ?? raw.id ?? null,
    tmdb: null,
    poster: raw.poster || null,
    backdrop: raw.background || null,
    overview: raw.description ?? '',
    genres: fromCinemetaGenres(toList(raw.genres ?? raw.genre)),
    rating: Number(raw.imdbRating) || null,
    votes: null,
    popularity: Number(raw.popularity) || 0,
    runtime: toMinutes(raw.runtime),
    language: null,
    countries: toList(raw.country).map(countryCode),
    directors: toList(raw.director),
    cast: toList(raw.cast),
});

const toTitles = (kind: Kind) => (answer: any): Title[] => (
    (answer?.metas ?? []).filter((raw: any) => raw?.name && /^tt\d+$/.test(raw.imdb_id ?? raw.id)).map((raw: any) => toTitle(raw, kind))
);

export type Catalog = 'top' | 'year' | 'imdbRating';

export const getCatalog = (kind: Kind, catalog: Catalog, page = 0, genre?: string): Promise<Title[]> => {
    const extra = [genre ? `genre=${encodeURIComponent(genre)}` : '', page > 0 ? `skip=${page * PAGE_SIZE}` : ''].filter(Boolean).join('&');
    return askCinemeta(`catalog/${kind}/${catalog}${extra ? `/${extra}` : ''}`, toTitles(kind));
};

// Finds titles and also people: their name gives what they are known for.
export const searchCinemeta = (kind: Kind, query: string): Promise<Title[]> => (
    askCinemeta(`catalog/${kind}/top/search=${encodeURIComponent(query)}`, toTitles(kind))
);

export const getMeta = (kind: Kind, imdb: string): Promise<Title | null> => (
    askCinemeta(`meta/${kind}/${imdb}`, (answer) => answer?.meta?.name ? toTitle(answer.meta, kind) : null)
);
