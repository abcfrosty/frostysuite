import type { YearData, YearTitle } from './collect';

// Public facts about a title, looked up by its number.
export type Facts = {
    id: string,
    genres: string[],
    directors: string[],
    cast: string[],
    runtime: number | null,
    poster: string | null,
};

export type Tally = { name: string, count: number };

export type Summary = {
    minutes: number,
    films: number,
    episodes: number,
    shows: number,
    genres: Tally[],
    people: (Tally & { job: 'director' | 'actor' })[],
    longest: { day: string, minutes: number, titles: string[] } | null,
    best: YearTitle[],
    posters: string[],
    // Films whose length nobody knows, so they are not in the hours.
    unmeasured: number,
};

const MOST_GENRES = 5;
const MOST_PEOPLE = 5;
const MOST_BEST = 8;
const GOOD = 3.5;

const tally = (names: string[]): Tally[] => {
    const counts = new Map<string, number>();
    names.forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1));
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

const summarize = ({ titles }: YearData, facts: Map<string, Facts>): Summary => {
    const known = titles.map((title) => {
        const fact = facts.get(title.key);
        // A film that is only in the diary was watched as often as it says, each time to the end.
        const times = Object.keys(title.days).length;
        const fromDiary = title.kind === 'movie' && title.minutes === 0 && title.finished && fact?.runtime ? fact.runtime : 0;
        return {
            ...title,
            id: title.id ?? fact?.id ?? null,
            poster: title.poster ?? fact?.poster ?? null,
            minutes: fromDiary > 0 ? fromDiary * Math.max(1, times) : title.minutes,
            days: fromDiary > 0 ? Object.fromEntries(Object.keys(title.days).map((day) => [day, fromDiary])) : title.days,
            fact,
        };
    });

    const days = new Map<string, { minutes: number, titles: [string, number][] }>();
    known.forEach(({ name, days: own }) => Object.entries(own).forEach(([day, minutes]) => {
        if (minutes < 1) return;
        const entry = days.get(day) ?? { minutes: 0, titles: [] };
        entry.minutes += minutes;
        entry.titles.push([name, minutes]);
        days.set(day, entry);
    }));
    const [longest] = [...days].sort(([, a], [, b]) => b.minutes - a.minutes);

    const directors = tally(known.flatMap(({ kind, fact }) => kind === 'movie' ? fact?.directors ?? [] : []));
    const actors = tally(known.flatMap(({ fact }) => fact?.cast ?? []));
    const people = [
        ...directors.map((entry) => ({ ...entry, job: 'director' as const })),
        ...actors.map((entry) => ({ ...entry, job: 'actor' as const })),
    ]
        // Somebody seen once is no favorite yet.
        .filter(({ count }) => count > 1)
        .sort((a, b) => b.count - a.count);

    const best = known
        .filter(({ rating }) => (rating ?? 0) >= GOOD)
        .sort((a, b) => b.rating! - a.rating! || Number(b.film?.liked ?? false) - Number(a.film?.liked ?? false));

    return {
        minutes: known.reduce((sum, { minutes }) => sum + minutes, 0),
        films: known.filter(({ kind, finished }) => kind === 'movie' && finished).length,
        episodes: known.reduce((sum, { episodes }) => sum + episodes, 0),
        shows: known.filter(({ kind, episodes, minutes }) => kind === 'series' && (episodes > 0 || minutes >= 1)).length,
        genres: tally(known.flatMap(({ fact }) => fact?.genres ?? [])).slice(0, MOST_GENRES),
        people: people.filter(({ name }, index) => people.findIndex((other) => other.name === name) === index).slice(0, MOST_PEOPLE),
        longest: longest ? {
            day: longest[0],
            minutes: longest[1].minutes,
            titles: longest[1].titles.sort((a, b) => b[1] - a[1]).map(([name]) => name),
        } : null,
        best: best.slice(0, MOST_BEST),
        posters: [...new Set([...best, ...[...known].sort((a, b) => b.minutes - a.minutes)].map(({ poster }) => poster).filter((poster) => poster !== null))],
        unmeasured: known.filter(({ kind, finished, minutes }) => kind === 'movie' && finished && minutes < 1).length,
    };
};

export default summarize;
