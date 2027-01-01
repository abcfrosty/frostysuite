import { normalize } from '../movies/text';

// One film as Letterboxd knows it. Dates are plain days, like 2026-12-27.
export type Film = {
    name: string,
    year: number | null,
    tmdb?: number,
    // Half a star to five stars.
    rating?: number,
    ratedOn?: string,
    watched?: boolean,
    watchedOn?: string[],
    listedOn?: string,
    liked?: boolean,
};

const DAY = /^\d{4}-\d{2}-\d{2}/;

export const toDay = (text: string | null | undefined) => DAY.exec(text ?? '')?.[0];

export const toRating = (text: string | null | undefined) => {
    const rating = Number(text);
    return rating >= 0.5 && rating <= 5 ? rating : undefined;
};

export const toYear = (text: string | null | undefined) => {
    const year = Number(text);
    return Number.isInteger(year) && year > 1800 && year < 2200 ? year : null;
};

// Names in signs that normalize() drops altogether ("!!!") still need to differ from each other.
export const nameKey = (name: string) => normalize(name) || name.trim().toLowerCase();

export const filmKey = ({ name, year }: Pick<Film, 'name' | 'year'>) => `${nameKey(name)}|${year ?? ''}`;

const union = (a: string[] | undefined, b: string[] | undefined) => a && b ? [...new Set([...a, ...b])].sort() : a ?? b;

const later = (a: string | undefined, b: string | undefined) => a !== undefined && a >= (b ?? '') ? a : b;

const clean = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;

// The newer of two ratings counts. Without a date the second one does.
export const mergeFilm = (known: Film | undefined, film: Film): Film => {
    if (!known) return clean({ ...film });
    const keepRating = known.rating !== undefined && (film.rating === undefined || (known.ratedOn ?? '') > (film.ratedOn ?? '9'));
    return clean({
        name: known.name,
        year: known.year ?? film.year,
        tmdb: known.tmdb ?? film.tmdb,
        rating: keepRating ? known.rating : film.rating,
        ratedOn: keepRating ? known.ratedOn : film.ratedOn,
        watched: known.watched || film.watched || undefined,
        watchedOn: union(known.watchedOn, film.watchedOn),
        listedOn: later(known.listedOn, film.listedOn),
        liked: known.liked || film.liked || undefined,
    });
};

export const mergeFilms = (...lists: Film[][]): Film[] => {
    const films = new Map<string, Film>();
    lists.flat().forEach((film) => {
        const key = filmKey(film);
        films.set(key, mergeFilm(films.get(key), film));
    });
    return [...films.values()];
};
