import { getLetterboxd, readLetterboxd } from '../../letterboxd/store';
import { recommendations, titleFromImdb } from '../ask';
import { getCatalog, getMeta } from '../cinemeta';
import { formatMinutes, isNarrowed, matches, NO_FILTERS, weightedRating, type Filters } from '../filters';
import { getGenre } from '../genres';
import { hasTmdb } from '../key';
import { findTitles } from '../resolve';
import { createStream } from '../streams';
import { createSeenCheck, getWatched, loadSeen } from '../seen';
import { normalize } from '../text';
import * as tmdb from '../tmdb';
import type { Kind, Title } from '../types';

// A few things to watch tonight, each with an honest reason: only what is known for sure is said.

export type Time = 'episode' | '90' | '120' | 'long' | 'any';
export type Company = 'alone' | 'together';
// `filters` is whatever else was narrowed down: genres, years, a score, people and so on.
export type Wish = { time: Time, moods: string[], company: Company, filters?: Filters };
export type Pick = { title: Title, reason: string };

type Mood = { id: string, label: string, genres: string[], not: string[], word: string };

export const TIMES: { id: Time, label: string }[] = [
    { id: 'episode', label: 'An episode' },
    { id: '90', label: 'An hour and a half' },
    { id: '120', label: 'Two hours' },
    { id: 'long', label: 'A long one' },
    { id: 'any', label: 'Any length' },
];

export const COMPANIES: { id: Company, label: string }[] = [{ id: 'alone', label: 'Just me' }, { id: 'together', label: 'With others' }];

export const MOODS: Mood[] = [
    { id: 'funny', label: 'Make me laugh', genres: ['comedy'], not: ['horror', 'war'], word: 'funny' },
    { id: 'tense', label: 'Keep me on edge', genres: ['thriller', 'crime', 'mystery'], not: ['family', 'animation'], word: 'tense' },
    { id: 'scary', label: 'Scare me', genres: ['horror'], not: ['family'], word: 'scary' },
    { id: 'exciting', label: 'Lots going on', genres: ['action', 'adventure'], not: ['documentary'], word: 'fast' },
    { id: 'moving', label: 'Make me feel something', genres: ['drama', 'romance'], not: ['horror', 'reality'], word: 'moving' },
    { id: 'thoughtful', label: 'Make me think', genres: ['scifi', 'mystery', 'drama'], not: ['family', 'reality'], word: 'clever' },
    { id: 'cozy', label: 'Easy and warm', genres: ['family', 'animation', 'comedy', 'romance'], not: ['horror', 'war', 'crime', 'thriller'], word: 'warm' },
    { id: 'true', label: 'Something true', genres: ['documentary', 'biography', 'history'], not: ['fantasy', 'scifi'], word: 'true' },
];

type Loved = { title: Title, why: string };
type Candidate = { title: Title, like: Loved | null };

const GOOD = 6.8;
const LOVED_STARS = 4;
const SEEDS = 4;
// The length is only known once a title is asked for by itself, so it goes on until enough of them fit.
const FINALISTS = 12;
const MOST_ASKED = 240;
const ENOUGH_VOTES = 400;

const limitOf = ({ time }: Wish) => time === '90' ? 95 : time === '120' ? 125 : null;
const leastOf = ({ time }: Wish) => time === 'long' ? 145 : null;
const filtersOf = ({ filters }: Wish) => filters && isNarrowed(filters) ? filters : null;
const kindsOf = ({ time }: Wish): Kind[] => time === 'episode' ? ['series'] : ['movie'];

const unique = (candidates: Candidate[]) => {
    const found = new Map<string, Candidate>();
    // Something that was both found by mood and by taste keeps its reason.
    candidates.forEach((candidate) => {
        if (!found.get(candidate.title.key)?.like) found.set(candidate.title.key, candidate);
    });
    return [...found.values()];
};

const mixed = <T>(items: T[]) => items.map((item) => ({ item, at: Math.random() })).sort((a, b) => a.at - b.at).map(({ item }) => item);

const moodsOf = ({ moods }: Wish) => MOODS.filter(({ id }) => moods.includes(id));

export const fits = (title: Title, wish: Wish) => {
    const limit = limitOf(wish);
    const least = leastOf(wish);
    if (limit !== null && title.runtime !== null && title.runtime > limit) return false;
    if (least !== null && title.runtime !== null && title.runtime < least) return false;
    const moods = moodsOf(wish);
    // A genre they picked themselves is never ruled out by a mood.
    const wanted = [...moods.flatMap(({ genres }) => genres), ...wish.filters?.genres ?? []];
    if (moods.some(({ not }) => not.some((id) => title.genres.includes(id) && !wanted.includes(id)))) return false;
    return moods.every(({ genres }) => genres.some((id) => title.genres.includes(id)));
};

// ---- What they love ----

const lovedTitles = async (kind: Kind): Promise<Loved[]> => {
    await readLetterboxd().catch(() => undefined);
    const films = kind === 'movie' ? getLetterboxd().films.filter(({ rating, liked }) => (rating ?? 0) >= LOVED_STARS || liked && rating === undefined) : [];
    const fromFilms = mixed(films).slice(0, SEEDS).map(async ({ name, year, rating }): Promise<Loved | null> => {
        const title = (await findTitles(name, ['movie'], year))[0];
        return title && title.score > 0.9 ? { title, why: rating !== undefined ? `you gave ${title.name} ${rating} stars` : `you liked ${title.name}` } : null;
    });
    const wanted = SEEDS - Math.min(films.length, SEEDS - 1);
    const fromHistory = mixed(getWatched().filter((item) => item.kind === kind).slice(0, 12)).slice(0, wanted).map(async ({ imdb }): Promise<Loved | null> => {
        const title = await titleFromImdb(kind, imdb);
        return title && { title, why: `you watched ${title.name}` };
    });
    const loved = await Promise.all([...fromFilms, ...fromHistory].map((job) => job.catch(() => null)));
    return loved.filter((item): item is Loved => item !== null);
};

const byTaste = async (wish: Wish): Promise<Candidate[]> => {
    const loved = (await Promise.all(kindsOf(wish).map(lovedTitles))).flat();
    const lists = await Promise.all(loved.map(async (like) => {
        const titles = await recommendations(like.title).catch(() => [] as Title[]);
        return titles.slice(0, 30).map((title) => ({ title, like }));
    }));
    return lists.flat();
};

// ---- What fits the mood ----

// How far down the lists are read when everything further up was shown before.
const DEEPEST = 8;

const pagesAt = (depth: number, narrow: boolean) => {
    const block = (size: number, index: number) => Array.from({ length: size }, (_, at) => index * size + at + 1);
    if (narrow) return block(3, depth);
    return depth === 0 ? [1 + Math.floor(Math.random() * 3), 4 + Math.floor(Math.random() * 5)] : block(8, depth - 1);
};

// What to ask for so that every mood is met: "comedy or drama" for one, each pair of both for two.
const genreQueries = (wish: Wish, kind: Kind): (string | undefined)[] => {
    const moods = moodsOf(wish).map(({ genres }) => [...new Set(genres.map((id) => getGenre(id)?.[kind]).filter((id) => id !== undefined))]);
    if (moods.length === 0) return [undefined];
    if (moods.length === 1) return moods[0].length > 0 ? [moods[0].join('|')] : [];
    return [...new Set(moods[0].flatMap((a) => moods[1].map((b) => [...new Set([a, b])].sort().join(','))))];
};

const moodWithKey = async (wish: Wish, depth: number): Promise<Candidate[]> => {
    const narrow = moodsOf(wish).length > 1;
    const pages = await Promise.all(kindsOf(wish).flatMap((kind) => genreQueries(wish, kind).flatMap((genres) => (
        pagesAt(depth, narrow).flatMap((page) => ['popularity.desc', 'vote_average.desc'].map((sort) => (
            tmdb.discover(kind, {
                sort_by: sort,
                with_genres: genres,
                'vote_average.gte': GOOD,
                'vote_count.gte': sort === 'vote_average.desc' ? ENOUGH_VOTES * 3 : ENOUGH_VOTES,
                ...(kind === 'movie' ? { 'with_runtime.gte': leastOf(wish) ?? 60, 'with_runtime.lte': limitOf(wish) ?? undefined } : {}),
            }, page).then(({ items }) => items)
        )))
    ))));
    return pages.flat().map((title) => ({ title, like: null }));
};

const CATALOG_PAGES = 5;

const moodWithoutKey = async (wish: Wish, depth: number): Promise<Candidate[]> => {
    const names = [...new Set(moodsOf(wish).flatMap(({ genres }) => genres).map((id) => getGenre(id)?.cinemeta))].filter((name) => name !== undefined);
    const lists = await Promise.all(kindsOf(wish).flatMap((kind) => (names.length > 0 ? names : [undefined]).flatMap((name) => (
        Array.from({ length: CATALOG_PAGES }, (_, index) => getCatalog(kind, 'top', depth * CATALOG_PAGES + index, name).catch(() => [] as Title[]))
    ))));
    return lists.flat().map((title) => ({ title, like: null }));
};

// Reads on until there are `needed` that can be taken, or the lists end.
const byMood = async (wish: Wish, canTake: (title: Title) => boolean, needed: number): Promise<Candidate[]> => {
    const found = new Map<string, Candidate>();
    for (let depth = 0; depth < DEEPEST; depth++) {
        const batch = hasTmdb() ? await moodWithKey(wish, depth).catch(() => moodWithoutKey(wish, depth)) : await moodWithoutKey(wish, depth);
        batch.forEach((candidate) => found.set(candidate.title.key, candidate));
        // The first pages are picked by chance, so those being empty is no end yet.
        if (batch.length === 0 && depth > 0 || [...found.values()].filter(({ title }) => canTake(title)).length >= needed) break;
    }
    return [...found.values()];
};

// ---- What was narrowed down ----

// From what most people would call good down to what is still decent, so a rare wish is not left empty.
const GOOD_ENOUGH = [GOOD, 6];
const ROUNDS = 2;
const MOST_ROUNDS = 40;
// More than are shown, so there is something to choose from.
const FEW = 12;

// These are the choices a title out of a list says nothing about.
const needsDetails = ({ min, max, country, studio, about, cast, directors, people }: Filters) => (
    min !== null || max !== null || country !== null || studio !== null || about.length + cast.length + directors.length + people.length > 0
);

const byFilters = async (wish: Wish, filters: Filters, canTake: (title: Title) => boolean, needed: number): Promise<Candidate[]> => {
    const genres = [...new Set(moodsOf(wish).flatMap(({ genres }) => genres))].filter((id) => !filters.notGenres.includes(id));
    const open = (kind: Kind, genre: string | null, rating: number, sort: 'popular' | 'rating') => createStream({
        ...filters,
        kind,
        genres: genre === null || filters.genres.includes(genre) ? filters.genres : [...filters.genres, genre],
        rating,
        min: leastOf(wish),
        max: limitOf(wish),
        seen: 'no',
        sort,
    });
    const found = new Map<string, Title>();
    let problem: unknown = null;
    const enough = () => [...found.values()].filter(canTake).length >= needed;
    for (const rating of filters.rating !== null ? [filters.rating] : GOOD_ENOUGH) {
        let streams = kindsOf(wish).flatMap((kind) => (genres.length > 0 ? genres : [null]).flatMap((genre) => (['popular', 'rating'] as const).map((sort) => open(kind, genre, rating, sort))));
        // What was shown before is further up, so it goes on below that.
        for (let round = 0; round < MOST_ROUNDS && streams.length > 0 && (round < ROUNDS || !enough()); round++) {
            const batches = await Promise.all(streams.map((next) => next().catch((error) => {
                // One of several lists without the others is still something.
                problem = error;
                return null;
            })));
            batches.forEach((batch) => batch?.items.filter((title) => fits(title, wish)).forEach((title) => found.set(title.key, title)));
            streams = streams.filter((_, index) => batches[index]?.more);
        }
        if (enough()) break;
    }
    if (found.size === 0 && problem !== null) throw problem;
    return [...found.values()].map((title) => ({ title, like: null }));
};

// ---- Choosing ----

const LARGE = 5000;

const scoreOf = ({ title, like }: Candidate, { company }: Wish) => {
    const known = Math.min((title.votes ?? LARGE / 2) / LARGE, 1);
    return weightedRating(title.rating, title.votes)
        + (like ? 0.9 : 0)
        // With others something most people like is the better bet, alone it may be less known.
        + (company === 'together' ? known * 0.8 - (title.genres.includes('documentary') ? 0.4 : 0) : (1 - known) * 0.4)
        // Otherwise it would be the same three every evening.
        + Math.random() * 1.4;
};

const today = () => new Date().toISOString().slice(0, 10);

const complete = async (candidate: Candidate): Promise<Candidate> => {
    const { title } = candidate;
    const full = title.tmdb !== null && hasTmdb() ? await tmdb.getDetails(title.kind, title.tmdb).catch(() => null)
        : title.imdb && title.runtime === null ? await getMeta(title.kind, title.imdb).catch(() => null) : null;
    return { ...candidate, title: full ? { ...full, poster: full.poster ?? title.poster } : title };
};

const RATED_BY = 1000;
const OLD = 1985;

// What can be said about it, the most telling first. Every line is a fact.
export const reasonsFor = ({ title, like }: Candidate, wish: Wish): { id: string, text: string }[] => {
    const director = like?.title.directors.find((name) => title.directors.includes(name));
    const actor = like?.title.cast.find((name) => title.cast.includes(name));
    const length = title.kind === 'movie' && title.runtime ? formatMinutes(title.runtime) : null;
    const words = moodsOf(wish).filter(({ genres }) => genres.some((id) => title.genres.includes(id))).map(({ word }) => word);
    const rated = title.rating !== null ? `rated ${title.rating.toFixed(1)}${(title.votes ?? 0) >= RATED_BY ? ` by ${title.votes!.toLocaleString('en-US')} people` : ''}` : null;
    const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
    const say = (id: string, ...parts: (string | null)[]) => ({ id, text: `${capital(parts.filter((part) => part !== null).join(', '))}.` });
    const reasons: { id: string, text: string }[] = [];
    if (like) {
        reasons.push(director ? say('like', `also by ${director}, and ${like.why}`, length)
            : actor ? say('like', `also with ${actor}, and ${like.why}`, length)
                : say('like', `goes well with what you like: ${like.why}`, length));
    }
    if (words.length > 0) reasons.push(say('mood', words.length > 1 ? `${words.join(' and ')} at once` : words[0], rated, length));
    if (title.year !== null && title.year < OLD && rated) reasons.push(say('old', `from ${title.year} and still ${rated}`, length));
    if (title.cast[0] && title.directors[0]) reasons.push(say('people', `${title.cast[0]} in a film by ${title.directors[0]}`, length));
    if (title.kind === 'series' && title.cast[0]) reasons.push(say('people', `with ${title.cast.slice(0, 2).join(' and ')}`, rated));
    reasons.push(say('rated', rated ?? 'well liked', length));
    return reasons;
};

// Never two of one series of films or by one director next to each other.
const isRelated = (a: Title, b: Title) => (
    a.directors.some((name) => b.directors.includes(name)) || normalize(a.name).split(' ').slice(0, 2).join(' ') === normalize(b.name).split(' ').slice(0, 2).join(' ')
);

// The same wish as a list in Discover. A mood stands for several genres there, so only the choices go along.
export const wishFilters = (wish: Wish): Filters => ({ ...NO_FILTERS, ...wish.filters, kind: kindsOf(wish)[0], min: leastOf(wish), max: limitOf(wish), seen: 'no' });

export const findPicks = async (wish: Wish, shown: Set<string>, count = 3): Promise<Pick[]> => {
    const filters = filtersOf(wish);
    await loadSeen();
    const isSeen = createSeenCheck();
    // Something narrow, like Korean westerns, has few voters but good films too. Those lists were checked for a rating already.
    const [good, votes] = filters ? [filters.rating ?? GOOD_ENOUGH[GOOD_ENOUGH.length - 1], 0] : [GOOD, ENOUGH_VOTES / 2];
    const canTake = (title: Title) => (
        !shown.has(title.key) && !isSeen(title) && title.poster !== null && (title.rating ?? 0) >= good
        && (title.votes === null || title.votes >= votes) && (title.date === null || title.date <= today()) && fits(title, wish)
    );
    const needed = count + FEW;
    const [taste, mood] = await Promise.all([
        byTaste(wish).catch(() => [] as Candidate[]),
        filters ? byFilters(wish, filters, canTake, needed) : byMood(wish, canTake, needed),
    ]);
    const listed = new Set(mood.map(({ title }) => title.key));
    const fitsFilters = (title: Title) => !filters || listed.has(title.key) || !needsDetails(filters) && matches(title, { ...filters, kind: 'all', seen: 'any' });
    const isGood = ({ title }: Candidate) => canTake(title) && fitsFilters(title);
    const ranked = unique([...taste, ...mood]).filter(isGood)
        .map((candidate) => ({ candidate, score: scoreOf(candidate, wish) }))
        .sort((a, b) => b.score - a.score)
        .map(({ candidate }) => candidate);
    const hasLength = ({ title }: Candidate) => (
        limitOf(wish) === null && leastOf(wish) === null || title.runtime !== null && title.runtime <= (limitOf(wish) ?? Infinity) && title.runtime >= (leastOf(wish) ?? 0)
    );
    const chosen: Candidate[] = [];
    const finalists: Candidate[] = [];
    for (let asked = 0; asked < Math.min(ranked.length, MOST_ASKED) && chosen.length < count; asked += FINALISTS) {
        const fitting = (await Promise.all(ranked.slice(asked, asked + FINALISTS).map(complete))).filter(hasLength);
        finalists.push(...fitting);
        fitting.forEach((candidate) => {
            if (chosen.length === count || chosen.some(({ title, like }) => isRelated(title, candidate.title) || like !== null && like === candidate.like)) return;
            chosen.push(candidate);
        });
    }
    // Too few that differ that much: then what was left out for it is taken after all.
    finalists.forEach((candidate) => {
        if (chosen.length < count && !chosen.includes(candidate)) chosen.push(candidate);
    });
    // The same sentence again and again says nothing, so each gets another kind of reason where there is one.
    const said = new Set<string>();
    return chosen.map((candidate) => {
        const reasons = reasonsFor(candidate, wish);
        const reason = reasons.find(({ id }) => id === 'like' || !said.has(id)) ?? reasons[0];
        said.add(reason.id);
        return { title: candidate.title, reason: reason.text };
    });
};

// A mood is a wish and no rule. When (almost) nothing is everything at once, the nearest comes too, and that is said.
const loosened = (wish: Wish): { wish: Wish, note: string }[] => {
    const steps: { wish: Wish, note: string }[] = [];
    const words = moodsOf(wish).map(({ word }) => word);
    if (wish.moods.length > 1) wish.moods.forEach((id) => steps.push({ wish: { ...wish, moods: [id] }, note: `Hardly anything is ${words.join(' and ')} at once, so some are only one of them.` }));
    if (wish.moods.length > 0 && filtersOf(wish)) steps.push({ wish: { ...wish, moods: [] }, note: 'Hardly anything fits the mood too, so some only fit your other choices.' });
    if (limitOf(wish) !== null || leastOf(wish) !== null) {
        steps.push({ wish: { ...wish, time: 'any' }, note: 'Hardly anything has that length, so some are longer or shorter.' });
        if (wish.moods.length > 0) steps.push({ wish: { ...wish, moods: [], time: 'any' }, note: 'Hardly anything fits all of that, so these come close.' });
    }
    return steps;
};

const FEW_PICKS = 3;

export const findNearest = async (wish: Wish, shown: Set<string>, count = 3): Promise<{ picks: Pick[], note: string | null }> => {
    const picks = await findPicks(wish, shown, count);
    let note: string | null = null;
    const wanted = Math.min(count, FEW_PICKS);
    for (const step of loosened(wish)) {
        if (picks.length >= wanted) break;
        const more = await findPicks(step.wish, new Set([...shown, ...picks.map(({ title }) => title.key)]), count - picks.length).catch(() => [] as Pick[]);
        if (more.length > 0) note = step.note;
        picks.push(...more);
    }
    return { picks, note };
};

// One mood and a length by chance, never the same as before. What they narrowed down stays.
export const rollWish = <T extends Wish>(wish: T): T => {
    const moods = MOODS.filter(({ id }) => !wish.moods.includes(id));
    const times: Time[] = ['90', '120', 'long', 'any'];
    return { ...wish, moods: [moods[Math.floor(Math.random() * moods.length)].id], time: times[Math.floor(Math.random() * times.length)] };
};
