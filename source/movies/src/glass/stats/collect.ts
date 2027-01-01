import { isWatched, toDay } from '../home/library';
import type { StoredItem } from '../home/library';
import { filmKey, nameKey } from '../letterboxd/films';
import type { Film } from '../letterboxd/films';
import type { WatchLog } from './log';

export type YearTitle = {
    key: string,
    kind: 'movie' | 'series',
    // The IMDb number, unknown for films only Letterboxd has.
    id: string | null,
    name: string,
    year: number | null,
    poster: string | null,
    minutes: number,
    episodes: number,
    // Watched to the end, for films.
    finished: boolean,
    // Days it was watched on, as far as anybody wrote that down.
    days: Record<string, number>,
    rating: number | null,
    film: Film | null,
};

export type YearData = {
    titles: YearTitle[],
    // Shows that were started in an earlier year: how much of them belongs to this one is not known.
    older: number,
    // Films of Letterboxd without a day can't be put into a year.
    undated: number,
};

const MINUTE = 60 * 1000;

const yearOf = (date: string | null | undefined) => date ? Number(toDay(date).slice(0, 4)) || null : null;

const fromLog = (log: WatchLog | null, id: string, matches: (year: number) => boolean) => {
    const days: Record<string, number> = {};
    let episodes = 0;
    Object.entries(log?.days ?? {}).forEach(([day, titles]) => {
        const added = titles[id];
        if (!added || !matches(Number(day.slice(0, 4)))) return;
        days[day] = added[0] / MINUTE;
        episodes += added[1];
    });
    return { days, episodes, minutes: Object.values(days).reduce((sum, minutes) => sum + minutes, 0) };
};

const readItem = (item: StoredItem, log: WatchLog | null, year: number): { title: YearTitle, older: boolean } | null => {
    if (item.type !== 'movie' && item.type !== 'series') return null;
    const { state } = item;
    const last = state.lastWatched ? toDay(state.lastWatched) : null;
    const lastYear = yearOf(state.lastWatched);
    const begun = yearOf(item._ctime);
    const logged = fromLog(log, item._id, (other) => other === year);
    const total = (state.overallTimeWatched ?? 0) / MINUTE;
    const isMovie = item.type === 'movie';
    const finished = isMovie && isWatched(item) && lastYear === year;
    let { minutes, episodes } = logged;
    const days = { ...logged.days };
    let older = false;

    if (begun === year) {
        // Everything of it happened in this year, except for what the log has under a later one.
        const after = fromLog(log, item._id, (other) => other > year);
        minutes = Math.max(minutes, total - after.minutes);
        episodes = Math.max(episodes, (state.timesWatched ?? 0) - after.episodes);
        const open = minutes - logged.minutes;
        // On which days is only certain when there was one.
        if (open > 0 && last !== null && (isMovie && finished || toDay(item._ctime!) === last) && lastYear === year) {
            days[last] = (days[last] ?? 0) + open;
        }
    } else if (finished && minutes === 0) {
        minutes = Math.min(total, (state.duration ?? 0) / MINUTE || total);
        if (last !== null) days[last] = minutes;
    } else if (!isMovie && lastYear !== null && lastYear >= year && begun !== null && begun < year && (log === null || log.since > `${year}-01-07`)) {
        older = lastYear === year;
    }
    if (minutes < 1 && !finished && episodes === 0 && !older) return null;

    return {
        older,
        title: {
            key: `id:${item._id}`,
            kind: item.type,
            id: /^tt\d+$/.test(item._id) ? item._id : null,
            name: item.name,
            year: null,
            poster: item.poster ?? null,
            minutes,
            episodes: isMovie ? 0 : episodes,
            finished,
            days,
            rating: null,
            film: null,
        },
    };
};

// What one year had in it, from Stremio's library, the log and the Letterboxd diary.
const collectYear = (library: StoredItem[], log: WatchLog | null, films: Film[], year: number): YearData => {
    const read = library.map((item) => readItem(item, log, year)).filter((entry) => entry !== null);
    const titles = read.map(({ title }) => title);
    const movies = new Map<string, YearTitle[]>();
    titles.filter(({ kind }) => kind === 'movie').forEach((title) => {
        const key = nameKey(title.name);
        movies.set(key, [...movies.get(key) ?? [], title]);
    });

    films.forEach((film) => {
        const watchedOn = (film.watchedOn ?? []).filter((day) => Number(day.slice(0, 4)) === year);
        if (watchedOn.length === 0) return;
        // The library has no years, so a second film of the same name in the diary is a film of its own.
        const known = movies.get(nameKey(film.name))?.find((title) => title.film === null);
        if (known) {
            known.film = film;
            known.year = film.year;
            known.rating = film.rating ?? null;
            known.finished = true;
            return;
        }
        titles.push({
            key: `film:${filmKey(film)}`,
            kind: 'movie',
            id: null,
            name: film.name,
            year: film.year,
            poster: null,
            minutes: 0,
            episodes: 0,
            finished: true,
            days: Object.fromEntries(watchedOn.map((day) => [day, 0])),
            rating: film.rating ?? null,
            film,
        });
    });

    return {
        titles,
        older: read.filter(({ older }) => older).length,
        undated: films.filter(({ watched, watchedOn }) => watched && !watchedOn?.length).length,
    };
};

export const getYears = (library: StoredItem[], films: Film[], current: number): number[] => {
    const years = new Set([
        current,
        ...library.filter(isWatched).map(({ state }) => yearOf(state.lastWatched)),
        ...films.flatMap(({ watchedOn }) => (watchedOn ?? []).map((day) => Number(day.slice(0, 4)))),
    ]);
    return [...years].filter((year): year is number => year !== null && year > 1900 && year <= current).sort((a, b) => b - a);
};

export default collectYear;
