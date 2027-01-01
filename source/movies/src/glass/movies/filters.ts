import { getFeel, isFeel, type Feel } from './feel';
import { GENRES, genreLabel, getGenre } from './genres';
import { countryName, LANGUAGES, languageName } from './places';
import { normalize } from './text';
import type { Kind, Named, Title } from './types';

export type Sort = 'popular' | 'rating' | 'newest' | 'longest' | 'shortest';
export type Seen = 'any' | 'yes' | 'no';

export type Filters = {
    kind: Kind | 'all',
    genres: string[],
    notGenres: string[],
    from: number | null,
    to: number | null,
    // Decades with a gap between them, like 1980 and 2010. Without a gap it is `from` and `to`.
    decades: number[],
    min: number | null,
    max: number | null,
    rating: number | null,
    language: string | null,
    country: string | null,
    // Somebody in front of the camera, somebody who directed, or either.
    cast: Named[],
    directors: Named[],
    people: Named[],
    studio: Named | null,
    // Words for what it is about, like "mars" or "heist".
    about: string[],
    // How it should make them feel.
    feels: Feel[],
    like: (Named & { kind: Kind, imdb?: string | null }) | null,
    seen: Seen,
    sort: Sort,
};

export const NO_FILTERS: Filters = {
    kind: 'all',
    genres: [],
    notGenres: [],
    from: null,
    to: null,
    decades: [],
    min: null,
    max: null,
    rating: null,
    language: null,
    country: null,
    cast: [],
    directors: [],
    people: [],
    studio: null,
    about: [],
    feels: [],
    like: null,
    seen: 'any',
    sort: 'popular',
};

export const SORTS: { id: Sort, label: string }[] = [
    { id: 'popular', label: 'Popular' },
    { id: 'rating', label: 'Best rated' },
    { id: 'newest', label: 'Newest' },
    { id: 'longest', label: 'Longest' },
    { id: 'shortest', label: 'Shortest' },
];

const number = (text: string | null, min: number, max: number) => {
    if (text === null || text.trim() === '') return null;
    const value = Number(text);
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
};

// "287~Brad Pitt" in the address: the name comes along, so a chip can be drawn before anything is asked.
const writeNamed = ({ id, name }: Named) => `${id ?? ''}~${name}`;

const readNamed = (text: string): Named | null => {
    const cut = text.indexOf('~');
    const name = text.slice(cut + 1).trim();
    return name.length > 0 ? { id: cut > 0 ? number(text.slice(0, cut), 1, 1e12) : null, name } : null;
};

const present = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;

type Years = Pick<Filters, 'from' | 'to' | 'decades'>;

const NO_YEARS: Years = { from: null, to: null, decades: [] };
const hasYears = ({ from, to, decades }: Years) => from !== null || to !== null || decades.length > 0;

// The whole decades a choice of years is made of.
export const decadesOf = ({ from, to, decades }: Years): number[] => {
    if (decades.length > 0) return decades;
    if (from === null || to === null || from % 10 !== 0 || to % 10 !== 9 || to < from) return [];
    return Array.from({ length: (to + 1 - from) / 10 }, (_, index) => from + index * 10);
};

export const fromDecades = (list: number[]): Years => {
    const decades = [...new Set(list)].sort((a, b) => a - b);
    if (decades.length === 0) return NO_YEARS;
    const [first, last] = [decades[0], decades[decades.length - 1]];
    return last - first === (decades.length - 1) * 10 ? { from: first, to: last + 9, decades: [] } : { from: null, to: null, decades };
};

// The same years as stretches without a gap, because a list can only be asked for one of those.
export const yearRuns = ({ from, to, decades }: Years): Years[] => {
    if (decades.length === 0) return [{ from, to, decades }];
    const runs: Years[] = [];
    decades.forEach((decade) => {
        const last = runs[runs.length - 1];
        if (last && last.to === decade - 1) last.to = decade + 9;
        else runs.push({ from: decade, to: decade + 9, decades: [] });
    });
    return runs;
};

export const isInYears = (year: number | null, { from, to, decades }: Years) => (
    year !== null && year >= (from ?? 0) && year <= (to ?? 9999) && (decades.length === 0 || decades.includes(Math.floor(year / 10) * 10))
);

export const toSearchParams = (filters: Filters): URLSearchParams => {
    const params = new URLSearchParams();
    const set = (name: string, value: string | number | null | undefined) => {
        if (value !== null && value !== undefined && value !== '') params.set(name, String(value));
    };
    if (filters.kind !== 'all') set('kind', filters.kind);
    set('genre', filters.genres.join(','));
    set('not', filters.notGenres.join(','));
    set('from', filters.from);
    set('to', filters.to);
    set('decades', filters.decades.join(','));
    set('min', filters.min);
    set('max', filters.max);
    set('rating', filters.rating);
    set('lang', filters.language);
    set('country', filters.country);
    filters.cast.forEach((person) => params.append('cast', writeNamed(person)));
    filters.directors.forEach((person) => params.append('director', writeNamed(person)));
    filters.people.forEach((person) => params.append('person', writeNamed(person)));
    if (filters.studio) set('studio', writeNamed(filters.studio));
    filters.about.forEach((word) => params.append('about', word));
    set('feel', filters.feels.join(','));
    if (filters.like) set('like', `${filters.like.kind}:${filters.like.imdb ?? ''}:${writeNamed(filters.like)}`);
    if (filters.seen !== 'any') set('seen', filters.seen);
    if (filters.sort !== 'popular') set('sort', filters.sort);
    return params;
};

export const fromSearchParams = (params: URLSearchParams): Filters => {
    const list = (name: string) => (params.get(name) ?? '').split(',').filter((id) => getGenre(id) !== undefined);
    const named = (name: string) => params.getAll(name).map(readNamed).filter(present);
    const [kind, seen, sort, like] = ['kind', 'seen', 'sort', 'like'].map((name) => params.get(name));
    const likeParts = like?.match(/^(movie|series):(tt\d+)?:(.*)$/);
    const decades = (params.get('decades') ?? '').split(',').map((text) => number(text, 1870, 2200)).filter(present).filter((decade) => decade % 10 === 0);
    const likeTitle = likeParts ? readNamed(likeParts[3]) : null;
    return {
        kind: kind === 'movie' || kind === 'series' ? kind : 'all',
        genres: list('genre'),
        notGenres: list('not'),
        ...(decades.length > 0 ? fromDecades(decades) : { from: number(params.get('from'), 1870, 2200), to: number(params.get('to'), 1870, 2200), decades: [] }),
        min: number(params.get('min'), 1, 2000),
        max: number(params.get('max'), 1, 2000),
        rating: number(params.get('rating'), 0, 10),
        language: /^[a-z]{2}$/.test(params.get('lang') ?? '') ? params.get('lang') : null,
        country: /^[A-Z]{2}$/.test(params.get('country') ?? '') ? params.get('country') : null,
        cast: named('cast'),
        directors: named('director'),
        people: named('person'),
        studio: named('studio')[0] ?? null,
        about: params.getAll('about').map((word) => word.trim()).filter((word) => word.length > 0).slice(0, 8),
        feels: [...new Set((params.get('feel') ?? '').split(',').filter(isFeel))],
        like: likeTitle && likeParts ? { ...likeTitle, kind: likeParts[1] as Kind, imdb: likeParts[2] ?? null } : null,
        seen: seen === 'yes' || seen === 'no' ? seen : 'any',
        sort: SORTS.find(({ id }) => id === sort)?.id ?? 'popular',
    };
};

export const toBrowseHref = (filters: Partial<Filters>) => {
    const search = toSearchParams({ ...NO_FILTERS, ...filters }).toString();
    return `#/discover${search.length > 0 ? `?${search}` : ''}`;
};

export const formatMinutes = (minutes: number) => {
    const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
    return [hours > 0 ? `${hours} h` : '', rest > 0 || hours === 0 ? `${rest} min` : ''].filter(Boolean).join(' ');
};

export const describeYears = (from: number | null, to: number | null, gaps: number[] = []) => {
    const decades = decadesOf({ from, to, decades: gaps }).map((decade) => `${decade}s`);
    if (gaps.length > 0) return decades.join(', ');
    if (decades.length === 2) return decades.join(' and ');
    if (decades.length > 2) return `${decades[0]} to ${decades[decades.length - 1]}`;
    if (from !== null && from === to) return `${from}`;
    if (from !== null && to !== null) return decades[0] ?? `${from} to ${to}`;
    return from !== null ? `Since ${from}` : to !== null ? `Until ${to}` : null;
};

export const describeLength = (min: number | null, max: number | null) => {
    if (min !== null && max !== null) return `${formatMinutes(min)} to ${formatMinutes(max)}`;
    return min !== null ? `Over ${formatMinutes(min)}` : max !== null ? `Under ${formatMinutes(max)}` : null;
};

export type FilterChip = { id: string, label: string, without: Partial<Filters> };

// Every active choice as something to show and take away again.
export const toChips = (filters: Filters): FilterChip[] => {
    const chips: FilterChip[] = [];
    const add = (id: string, label: string | null, without: Partial<Filters>) => label !== null && chips.push({ id, label, without });
    const drop = <T>(list: T[], item: T) => list.filter((other) => other !== item);
    if (filters.kind !== 'all') add('kind', filters.kind === 'movie' ? 'Movies' : 'Series', { kind: 'all' });
    if (filters.like) add('like', `Like ${filters.like.name}`, { like: null });
    filters.feels.forEach((id) => add(`feel-${id}`, getFeel(id)!.label, { feels: drop(filters.feels, id) }));
    filters.genres.forEach((id) => add(`genre-${id}`, genreLabel(id), { genres: drop(filters.genres, id) }));
    filters.notGenres.forEach((id) => add(`not-${id}`, `No ${genreLabel(id).toLowerCase()}`, { notGenres: drop(filters.notGenres, id) }));
    filters.about.forEach((word) => add(`about-${word}`, `About ${word}`, { about: drop(filters.about, word) }));
    filters.cast.forEach((person) => add(`cast-${person.name}`, `With ${person.name}`, { cast: drop(filters.cast, person) }));
    filters.directors.forEach((person) => add(`director-${person.name}`, `Directed by ${person.name}`, { directors: drop(filters.directors, person) }));
    filters.people.forEach((person) => add(`person-${person.name}`, person.name, { people: drop(filters.people, person) }));
    if (filters.studio) add('studio', filters.studio.name, { studio: null });
    add('years', describeYears(filters.from, filters.to, filters.decades), NO_YEARS);
    add('length', describeLength(filters.min, filters.max), { min: null, max: null });
    if (filters.rating !== null) add('rating', `Rated ${filters.rating} or more`, { rating: null });
    if (filters.language !== null) add('language', languageName(filters.language), { language: null });
    if (filters.country !== null) add('country', countryName(filters.country), { country: null });
    if (filters.seen !== 'any') add('seen', filters.seen === 'yes' ? 'Seen' : 'Not seen yet', { seen: 'any' });
    return chips;
};

// Whether anything is chosen at all. The order alone chooses nothing.
export const isNarrowed = (filters: Filters) => toSearchParams({ ...filters, sort: 'popular' }).size > 0;

const joined = <T extends string>(a: T[], b: T[]) => [...new Set([...a, ...b])];
const joinedNames = (a: Named[], b: Named[]) => [...a, ...b.filter(({ name }) => !a.some((other) => normalize(other.name) === normalize(name)))];

// What a text says and what was clicked, as one. Where both say something else, the click counts.
export const combine = (said: Filters, chosen: Filters): Filters => ({
    kind: chosen.kind !== 'all' ? chosen.kind : said.kind,
    genres: joined(said.genres, chosen.genres).filter((id) => !chosen.notGenres.includes(id)),
    notGenres: joined(said.notGenres, chosen.notGenres).filter((id) => !chosen.genres.includes(id)),
    ...(({ from, to, decades }) => ({ from, to, decades }))(hasYears(chosen) ? chosen : said),
    ...(chosen.min !== null || chosen.max !== null ? { min: chosen.min, max: chosen.max } : { min: said.min, max: said.max }),
    rating: chosen.rating ?? said.rating,
    language: chosen.language ?? said.language,
    country: chosen.country ?? said.country,
    cast: joinedNames(said.cast, chosen.cast),
    directors: joinedNames(said.directors, chosen.directors),
    people: joinedNames(said.people, chosen.people),
    studio: chosen.studio ?? said.studio,
    about: joined(said.about, chosen.about),
    feels: joined(said.feels, chosen.feels),
    like: chosen.like ?? said.like,
    seen: chosen.seen !== 'any' ? chosen.seen : said.seen,
    sort: chosen.sort !== 'popular' ? chosen.sort : said.sort,
});

const hasName = (names: string[], { name }: Named) => {
    const wanted = normalize(name);
    return names.some((other) => normalize(other) === wanted);
};

// Checks a title against what it says itself. Something it does not say fails a filter that asks for it.
export const matches = (title: Title, filters: Filters) => {
    if (filters.kind !== 'all' && title.kind !== filters.kind) return false;
    if (!filters.genres.every((id) => title.genres.includes(id))) return false;
    if (filters.notGenres.some((id) => title.genres.includes(id))) return false;
    if (hasYears(filters) && !isInYears(title.year, filters)) return false;
    if ((filters.min !== null || filters.max !== null) && (title.runtime === null || title.runtime < (filters.min ?? 0) || title.runtime > (filters.max ?? 9999))) return false;
    if (filters.rating !== null && (title.rating === null || title.rating < filters.rating)) return false;
    if (filters.country !== null && !title.countries.includes(filters.country)) return false;
    if (filters.language !== null) {
        const homes = LANGUAGES.find(({ code }) => code === filters.language)?.countries ?? [];
        // Cinemeta knows no language. The country listed first is the closest it comes.
        if (title.language !== null ? title.language !== filters.language : !homes.includes(title.countries[0])) return false;
    }
    return true;
};

export const matchesPeople = (title: Title, filters: Filters) => (
    filters.cast.every((person) => hasName(title.cast, person)) &&
    filters.directors.every((person) => hasName(title.directors, person)) &&
    filters.people.every((person) => hasName(title.cast, person) || hasName(title.directors, person))
);

// A rating counts for as much as people voted: with few votes it is pulled towards an ordinary 6.5.
const USUAL = 6.5;
const VOTES = 500;

export const weightedRating = (rating: number | null, votes: number | null) => (
    rating === null ? 0 : votes === null ? rating : (votes * rating + VOTES * USUAL) / (votes + VOTES)
);

export const compareBy: Record<Sort, (a: Title, b: Title) => number> = {
    popular: (a, b) => b.popularity - a.popularity,
    rating: (a, b) => weightedRating(b.rating, b.votes) - weightedRating(a.rating, a.votes),
    newest: (a, b) => (b.date ?? `${b.year ?? 0}`).localeCompare(a.date ?? `${a.year ?? 0}`),
    longest: (a, b) => (b.runtime ?? 0) - (a.runtime ?? 0),
    shortest: (a, b) => (a.runtime ?? 9999) - (b.runtime ?? 9999),
};

export const genreOptions = (kind: Filters['kind']) => GENRES.filter(({ id }) => id !== 'reality' || kind !== 'movie');
