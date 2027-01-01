import { cinemeta, hasTmdb, imdbIdOf, recommendations, tmdb, trending } from '../movies';
import type { Title } from '../movies';
import { nameKey } from '../letterboxd/films';
import type { Film } from '../letterboxd/films';
import { toDay } from './library';
import type { Known, StoredItem } from './library';
import type { Because, Lists, HomeTitle } from './kept';
import { readBox, writeBox } from './box';

// Finds what Home shows. Loaded when there is something to find, after the page is up.

// More than fit on the screen, because the same title in a row above takes some away.
const WANTED = 30;
const FEW = 6;
const SHORT = 95;
const FEATURE = 40;
const WATCHLIST = 40;
const OVERVIEW = 320;

const isOut = ({ date }: Title) => date !== null && date <= toDay();

type Seen = (title: Asked) => boolean;
type Asked = { imdb: string | null, kind: string, name: string, year: number | null };

const toPick = (title: Title, id: string): HomeTitle => ({
    id,
    type: title.kind,
    name: title.name,
    year: title.year,
    poster: title.poster,
    rating: title.rating,
    runtime: title.runtime,
    genres: title.genres.slice(0, 3),
    overview: title.overview.length > OVERVIEW ? `${title.overview.slice(0, OVERVIEW).replace(/\s+\S*$/, '')}…` : title.overview,
    background: title.backdrop,
});

const unique = (titles: Title[]) => [...new Map(titles.map((title) => [title.key, title])).values()];

// TMDB knows titles by its own number, everything else in the app by the one of IMDb.
const toPicks = async (titles: Title[], seen: Seen, count = WANTED): Promise<HomeTitle[]> => {
    const wanted = unique(titles).filter((title) => title.poster && isOut(title) && !seen(title)).slice(0, count);
    const ids = await Promise.all(wanted.map((title) => imdbIdOf(title).catch(() => null)));
    const picks = wanted.flatMap((title, index) => {
        const id = ids[index];
        return id && !seen({ ...title, imdb: id }) ? [toPick(title, id)] : [];
    });
    return [...new Map(picks.map((pick) => [pick.id, pick])).values()];
};

// The same mix all day, another one tomorrow.
const shuffle = <T>(items: T[], seed: string): T[] => {
    let state = 2166136261;
    for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
    const next = () => {
        state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x9E3779B9 | 0;
        return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
    };
    const mixed = [...items];
    for (let index = mixed.length - 1; index > 0; index--) {
        const other = Math.floor(next() * (index + 1));
        [mixed[index], mixed[other]] = [mixed[other], mixed[index]];
    }
    return mixed;
};

const inTurns = <T>(a: T[], b: T[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, index) => [a[index], b[index]])
    .flat()
    .filter((item) => item !== undefined);

const findWeek = async (seen: Seen) => {
    const [movies, series] = await Promise.all([trending('movie'), trending('series')]);
    // Titles nobody has rated yet are mostly not out anywhere.
    const known = (titles: Title[]) => titles.filter(({ rating }) => rating !== null);
    return toPicks(inTurns(known(movies), known(series)), seen);
};

// Without a key: the best known movies, from which the highly rated and the short ones are taken.
const findKnownMovies = async () => {
    const genres = [undefined, 'Drama', 'Comedy', 'Thriller', 'Animation'];
    const pages = await Promise.all(genres.flatMap((genre) => (
        [0, 1].map((page) => cinemeta.getCatalog('movie', 'top', page, genre).catch(() => [] as Title[]))
    )));
    return unique(pages.flat());
};

const findRated = async (seen: Seen) => {
    if (!hasTmdb()) {
        return toPicks(shuffle((await findKnownMovies()).filter(({ rating }) => (rating ?? 0) >= 8), toDay()), seen);
    }
    const pages = await Promise.all([1, 2, 3, 4, 5].map((page) => (
        tmdb.discover('movie', { sort_by: 'vote_average.desc', 'vote_count.gte': 2000 }, page)
    )));
    return toPicks(shuffle(pages.flatMap(({ items }) => items), toDay()), seen);
};

const findShort = async (seen: Seen) => {
    const seed = `${toDay()} short`;
    if (!hasTmdb()) {
        const movies = (await findKnownMovies())
            .filter(({ runtime, rating }) => runtime !== null && runtime >= FEATURE && runtime <= SHORT && (rating ?? 0) >= 6.8);
        return toPicks(shuffle(movies, seed), seen);
    }
    const pages = await Promise.all([1, 2, 3].map((page) => (
        tmdb.discover('movie', { sort_by: 'popularity.desc', 'vote_count.gte': 800, 'vote_average.gte': 7, 'with_runtime.gte': FEATURE, 'with_runtime.lte': SHORT }, page)
    )));
    return toPicks(shuffle(pages.flatMap(({ items }) => items), seed), seen);
};

// The last thing watched, and one from the days before that changes daily.
export const getSeeds = (recent: StoredItem[]): StoredItem[] => {
    const [last, ...before] = recent.slice(0, 5);
    return last ? [last, ...shuffle(before, toDay()).slice(0, 1)] : [];
};

const findBecause = async (seeds: StoredItem[], seen: Seen): Promise<Because[]> => {
    const rows = await Promise.all(seeds.map(async ({ _id, name, type }) => {
        const titles = await recommendations({ kind: type === 'series' ? 'series' : 'movie', imdb: _id, tmdb: null });
        // Without a key they only share their genres with it, so at least they should be good ones.
        const good = hasTmdb() ? titles : titles.filter(({ rating }) => (rating ?? 0) >= 7.2);
        return { id: _id, name, items: await toPicks(good, seen) };
    }));
    return rows.filter(({ items }) => items.length >= FEW);
};

const makeSeen = ({ ids, names }: Known, films: Film[]): Seen => {
    const watched = new Set(films.filter((film) => film.watched).map((film) => `${nameKey(film.name)}|${film.year}`));
    return ({ imdb, kind, name, year }) => {
        const key = nameKey(name);
        if (imdb !== null && ids.has(imdb)) return true;
        // The library has no years. Without an id to compare, a title that shares its name with one that
        // was watched is left out too: showing something watched is the worse mistake.
        if (imdb === null && names.has(`${kind}|${key}`)) return true;
        return year !== null && [year, year - 1, year + 1].some((near) => watched.has(`${key}|${near}`));
    };
};

// Each list is handed over as soon as it is there. One that can't be found keeps what was there.
export const findPicks = async (started: Known, seeds: StoredItem[], films: Film[], onList: (lists: Partial<Lists>) => void) => {
    const seen = makeSeen(started, films);
    const results = await Promise.allSettled([
        findWeek(seen).then((week) => onList({ week })),
        findRated(seen).then((rated) => onList({ rated })),
        findShort(seen).then((short) => onList({ short })),
        findBecause(seeds, seen).then((because) => onList({ because })),
    ]);
    return results.every(({ status }) => status === 'fulfilled');
};

type Match = { at: number, pick: HomeTitle | null };

const MATCHES = 'matches';
const RETRY = 14 * 24 * 3600 * 1000;

// The right one of several films with the same name: the exact year first, one year off after that.
const choose = (film: Film, titles: Title[]): Title | null => {
    const same = titles.filter(({ name, originalName }) => [name, originalName].some((text) => text && nameKey(text) === nameKey(film.name)));
    return same.find(({ year }) => year === film.year)
        ?? same.find(({ year }) => film.year !== null && year !== null && Math.abs(year - film.year) === 1)
        ?? (film.year === null ? same[0] : undefined)
        ?? null;
};

export const matchFilm = async (film: Film): Promise<HomeTitle | null> => {
    const titles = hasTmdb() ?
        [...(await tmdb.searchTitles('movie', film.name, { year: film.year })).items]
        :
        await cinemeta.searchCinemeta('movie', film.name);
    // A film whose year differs by one at TMDB is not in the answer for the exact year.
    if (hasTmdb() && titles.length === 0) titles.push(...(await tmdb.searchTitles('movie', film.name)).items);
    const title = (film.tmdb ? titles.find(({ tmdb }) => tmdb === film.tmdb) : null) ?? choose(film, titles);
    const id = title && await imdbIdOf(title);
    return id ? toPick(title, id) : null;
};

export const findWatchlist = async (films: Film[], started: Known): Promise<HomeTitle[]> => {
    const kept = await readBox<Record<string, Match>>(MATCHES) ?? {};
    const wanted = films
        .filter(({ listedOn, watched }) => listedOn !== undefined && !watched)
        .sort((a, b) => b.listedOn!.localeCompare(a.listedOn!))
        .slice(0, WATCHLIST * 2);
    const picks: HomeTitle[] = [];
    let failed: unknown = null;
    // A few at a time, and no further than the row needs.
    for (let index = 0; index < wanted.length && picks.length < WATCHLIST; index += 8) {
        const group = await Promise.all(wanted.slice(index, index + 8).map(async (film) => {
            const key = `${nameKey(film.name)}|${film.year}`;
            const known = kept[key];
            if (known && (known.pick !== null || Date.now() - known.at < RETRY)) return known.pick;
            try {
                const pick = await matchFilm(film);
                kept[key] = { at: Date.now(), pick };
                return pick;
            } catch (error) {
                failed = error;
                return null;
            }
        }));
        picks.push(...group.filter((pick) => pick !== null && !started.ids.has(pick.id)) as HomeTitle[]);
        if (failed !== null) break;
    }
    await writeBox(MATCHES, kept);
    if (failed !== null && picks.length === 0) throw failed;
    return [...new Map(picks.map((pick) => [pick.id, pick])).values()].slice(0, WATCHLIST);
};
