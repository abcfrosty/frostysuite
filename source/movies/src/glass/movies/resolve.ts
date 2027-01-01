import { getMeta, searchCinemeta } from './cinemeta';
import { NO_FILTERS, type Filters } from './filters';
import { hasTmdb } from './key';
import type { Parsed, Role } from './parse';
import type { Wanted } from './request';
import { nameScore, normalize } from './text';
import * as tmdb from './tmdb';
import type { Kind, Named, Title } from './types';

// Finds the people and titles a search speaks about, forgiving slips of the finger.

const present = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;
const KINDS: Kind[] = ['movie', 'series'];
const LIKELY = 0.72;
export const EXACT = 0.97;
const SURE = 0.9;

const capitalize = (name: string) => name === name.toLowerCase() ? name.replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase()) : name;

// "tarantino" is enough for Quentin Tarantino.
export const personScore = (typed: string, name: string) => {
    const [a, b] = [normalize(typed), normalize(name)];
    const surname = b.split(' ').slice(1).join(' ');
    return Math.max(nameScore(a, b), surname.length > 3 ? nameScore(a, surname) * 0.9 : 0);
};

const findPersonWithKey = async (typed: string): Promise<Named | null> => {
    const search = async (query: string) => (await tmdb.searchPeople(query))
        .map((person, index) => ({ person, score: personScore(typed, person.name) + Math.min(person.popularity, 50) / 500 - index / 100 }))
        .filter(({ person, score }) => score >= LIKELY && person.popularity > 0.5)
        .sort((a, b) => b.score - a.score)[0]?.person;
    // TMDB finds no misspelled names, but the first letters are mostly right: "brad pitf", "scorcese".
    const words = typed.split(' ');
    const cut = words.map((word, index) => index === words.length - 1 && word.length > 4 ? word.slice(0, Math.ceil(word.length * 0.6)) : word).join(' ');
    const [whole, shorter] = [search(typed), cut !== typed ? search(cut) : undefined];
    // Only counts when the whole name finds nobody, so only then it may fail.
    shorter?.catch(() => undefined);
    const person = await whole ?? await shorter;
    return person ? { id: person.id, name: person.name } : null;
};

// Cinemeta finds films by the names of the people in them. Who was meant shows in their casts.
const findPersonWithoutKey = async (typed: string): Promise<Named | null> => {
    const found = (await Promise.all(KINDS.map((kind) => searchCinemeta(kind, typed).catch(() => [] as Title[])))).map((titles, index) => titles.slice(0, KINDS[index] === 'movie' ? 8 : 3)).flat();
    const titles = (await Promise.all(found.map(({ kind, imdb }) => getMeta(kind, imdb!).catch(() => null)))).filter(present);
    const counts = new Map<string, number>();
    titles.forEach((title) => new Set([...title.cast, ...title.directors]).forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1)));
    const best = [...counts]
        .map(([name, count]) => ({ name, count, score: personScore(typed, name) }))
        .filter(({ score, count }) => score >= LIKELY && count > 1)
        .sort((a, b) => b.score - a.score || b.count - a.count)[0];
    return best ? { id: null, name: best.name } : null;
};

export const findPerson = async (typed: string): Promise<Named | null> => {
    if (hasTmdb()) {
        try {
            return await findPersonWithKey(typed);
        } catch {
            // Falls through to what works without the key.
        }
    }
    return findPersonWithoutKey(typed);
};

// Best match first. Among equally good names the service's own order, the best known first, decides.
export const rankTitles = <T extends { name: string, originalName?: string | null }>(query: string, titles: T[]): (T & { score: number })[] => titles
    .map((title, index) => {
        const score = Math.max(nameScore(query, title.name), title.originalName ? nameScore(query, title.originalName) : 0);
        return { title: { ...title, score }, index, tier: score >= EXACT ? 10 : Math.round(score * 5) };
    })
    .sort((a, b) => b.tier - a.tier || a.index - b.index)
    .map(({ title }) => title);

const DOUBLED = 6;

// "arival", "holywood": forgotten and extra double letters are the most common slips the services do not forgive.
export const spellings = (text: string): string[] => {
    const found = new Set<string>();
    for (let index = 1; index < text.length; index++) {
        if (text[index] === text[index - 1]) found.add(text.slice(0, index) + text.slice(index + 1));
        else if (index < text.length - 1 && /[bcdfglmnprst]/.test(text[index]) && /[aeiou]/.test(text[index - 1])) found.add(text.slice(0, index) + text[index] + text.slice(index));
    }
    for (let index = 1; index < text.length - 1; index++) {
        if (/[a-z]{2}/.test(text.slice(index, index + 2)) && /(ie|ei|gth|hg|nigth)/.test(text.slice(index, index + 3))) {
            found.add(text.slice(0, index) + text[index + 1] + text[index] + text.slice(index + 2));
        }
    }
    return [...found].slice(0, DOUBLED);
};

const search = async (kind: Kind, query: string, year: number | null, wanted?: Wanted): Promise<Title[]> => {
    if (hasTmdb()) {
        try {
            const { items } = await tmdb.searchTitles(kind, query, { year, wanted });
            return items.filter(({ votes, poster }) => (votes ?? 0) > 0 || poster !== null);
        } catch (error) {
            if (wanted?.() === false) throw error;
            // Falls through to what works without the key.
        }
    }
    const items = await searchCinemeta(kind, query);
    return year === null ? items : items.filter((title) => title.year === null || Math.abs(title.year - year) <= 1);
};

type Ranked = Title & { score: number };

// `more` tries other spellings when the text as it stands does not find the title. When it is `sure`, those
// can only add something at the end. `wanted` says whether somebody still waits for them.
export type Found = { titles: Ranked[], sure: boolean, more: ((wanted?: Wanted) => Promise<Ranked[]>) | null };

export const startTitles = async (query: string, kinds: Kind[] = KINDS, year: number | null = null): Promise<Found> => {
    if (normalize(query).length === 0) return { titles: [], sure: true, more: null };
    const ask = async (text: string, wanted?: Wanted) => {
        let failed = 0;
        const lists = await Promise.all(kinds.map((kind) => search(kind, text, year, wanted).catch((error) => {
            // One kind without the other is still something.
            if (++failed === kinds.length) throw error;
            return [] as Title[];
        })));
        // One of each in turn, so neither movies nor series push the other down.
        const longest = Math.max(0, ...lists.map(({ length }) => length));
        return Array.from({ length: longest }, (_, index) => lists.map((list) => list[index]).filter(present)).flat();
    };
    const first = rankTitles(query, await ask(query));
    const best = first[0]?.score ?? 0;
    if (best >= SURE || query.length < 5) return { titles: first, sure: true, more: null };
    const more = async (wanted?: Wanted) => {
        const tried = spellings(query.toLowerCase());
        const lists = await Promise.all((best >= LIKELY ? tried.slice(0, 2) : tried).map(async (spelling) => (
            // "Arrival" is what was meant by "arival", more than anything that only looks alike.
            (await ask(spelling, wanted).catch(() => [] as Title[])).map((title) => nameScore(spelling, title.name) >= EXACT ? { ...title, meant: true } : title)
        )));
        const meant = lists.flat().filter((title) => 'meant' in title).map((title) => ({ ...title, score: SURE }));
        const others = rankTitles(query, [...first, ...lists.flat()]);
        return [...new Map([...others.filter(({ score }) => score >= SURE), ...meant, ...others].map((title) => [title.key, title])).values()];
    };
    return { titles: first, sure: false, more };
};

export const findTitles = async (query: string, kinds?: Kind[], year?: number | null): Promise<Ranked[]> => {
    const { titles, more } = await startTitles(query, kinds, year);
    return more ? more() : titles;
};

const ROLE: Record<Role, 'cast' | 'directors' | 'people'> = { cast: 'cast', director: 'directors', any: 'people' };

export type Resolved = {
    // The reading that was used, which can be the second guess.
    parsed: Parsed,
    filters: Filters,
    // Names and titles as they were found, to show instead of what was typed.
    names: Record<string, string>,
    // Things asked for that nobody by that name exists for.
    unknown: string[],
};

// Null when the text is nothing but a title.
export const resolve = async (parsed: Parsed): Promise<Resolved | null> => {
    if (parsed.guess) {
        const person = await findPerson(parsed.guess.rest);
        return person && nameScore(parsed.guess.rest, person.name) >= EXACT ? resolve({ ...parsed.guess, guess: null }) : null;
    }
    const names: Record<string, string> = {};
    const unknown: string[] = [];
    const filters: Filters = { ...NO_FILTERS, ...parsed.filters, about: parsed.about };

    const likeKinds = filters.kind === 'all' ? KINDS : [filters.kind];
    const [people, like, maybe] = await Promise.all([
        Promise.all(parsed.people.map(async ({ name, role }) => ({ name, role, person: await findPerson(name) }))),
        parsed.like ? Promise.all([
            findTitles(parsed.like, likeKinds),
            likeKinds.length === KINDS.length ? [] : findTitles(parsed.like),
        ]).then(([[title], [other]]) => (
            (title?.score ?? 0) >= EXACT ? title : [title, other].filter(present).sort((a, b) => b.score - a.score)[0]
        )) : null,
        parsed.rest.length > 0 ? findPerson(parsed.rest) : null,
    ]);

    people.forEach(({ name, role, person }) => {
        const found = person ?? { id: null, name: capitalize(name) };
        names[name] = found.name;
        if (!person) unknown.push(found.name);
        filters[ROLE[role]] = [...filters[ROLE[role]], found];
    });
    if (parsed.like) {
        if (like && like.score > 0.5) {
            filters.like = { id: like.tmdb, name: like.name, kind: like.kind, imdb: like.imdb };
            names[parsed.like] = like.name;
        } else {
            unknown.push(parsed.like);
        }
    }
    // An episode is always short, so a length only means something for a film.
    if (filters.kind === 'all' && (filters.min !== null || filters.max !== null)) filters.kind = 'movie';
    if (parsed.rest.length > 0) {
        // Next to a feeling a word nobody understood is just talk, and only a full name is somebody.
        const talk = filters.feels.length > 0 && (!maybe || !parsed.rest.includes(' ') || nameScore(parsed.rest, maybe.name) < EXACT);
        if (!talk) {
            if (!maybe) return null;
            filters.people = [...filters.people, maybe];
            names[parsed.rest] = maybe.name;
        }
    }
    return { parsed, filters, names, unknown };
};
