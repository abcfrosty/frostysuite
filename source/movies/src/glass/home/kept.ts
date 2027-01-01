import { getPersonId } from './library';

// One title in the picks, with only what a card or the Spotlight shows.
export type HomeTitle = {
    id: string,
    type: 'movie' | 'series',
    name: string,
    year: number | null,
    poster: string | null,
    rating: number | null,
    runtime: number | null,
    genres: string[],
    overview?: string,
    background?: string | null,
};

export type Because = { id: string, name: string, items: HomeTitle[] };

export type Lists = {
    because: Because[],
    week: HomeTitle[],
    rated: HomeTitle[],
    short: HomeTitle[],
    watchlist: HomeTitle[],
};

// What the last visit found. Home starts with it, so the first rows are there at once.
export type Kept = Partial<Lists> & {
    // Changes when it is time for new picks: another day, something new watched, a TMDB key.
    made?: string,
    // The same for the watchlist, which follows Letterboxd instead of the day.
    listed?: string,
};

const keyOf = () => `glass-home-kept:${getPersonId()}`;

export const readKept = (): Kept => {
    try {
        const kept = JSON.parse(localStorage.getItem(keyOf()) ?? '{}');
        return kept && typeof kept === 'object' ? kept : {};
    } catch {
        return {};
    }
};

export const writeKept = (kept: Kept) => {
    try {
        localStorage.setItem(keyOf(), JSON.stringify(kept));
    } catch (error) {
        console.warn('Home could not be kept for the next visit', error);
    }
};
