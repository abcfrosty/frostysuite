import { likeWithoutKey, recommendations, titleFromImdb } from './ask';
import { getCatalog, getMeta, searchCinemeta } from './cinemeta';
import { getFeel } from './feel';
import { compareBy, isInYears, isNarrowed, matches, matchesPeople, NO_FILTERS, weightedRating, yearRuns, type Filters, type Sort } from './filters';
import { getGenre } from './genres';
import { hasTmdb } from './key';
import { MovieDataError, type Params } from './request';
import { SHELF, type Shelved } from './shelf';
import { createSeenCheck, getWatched, loadSeen, loadSeenOf } from './seen';
import { nameScore, normalize } from './text';
import * as tmdb from './tmdb';
import { wordsFor } from './topics';
import type { Credit, Kind, Named, Title } from './types';

// Turns a set of filters into a list that keeps growing while the person scrolls.

export type Batch = {
    items: Title[],
    // How many there are altogether; null while that is not known yet.
    total: number | null,
    // True when `total` can still shrink, because watched titles are taken out along the way.
    about: boolean,
    more: boolean,
    // Said once under the number, in plain words.
    note: string | null,
};

export type Stream = () => Promise<Batch>;

// One sorted list, page by page. An empty page is no end, null is.
// `slow` says that the next page takes a while, so what there is should be shown first.
type Source = { next: () => Promise<Title[] | null>, total: () => number | null, note?: string, slow?: boolean };

const present = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;
const kindsOf = (filters: Filters): Kind[] => filters.kind === 'all' ? ['movie', 'series'] : [filters.kind];
const unique = (items: Title[]) => [...new Map(items.map((item) => [item.key, item])).values()];
const today = () => new Date().toISOString().slice(0, 10);

const ofList = (load: () => Promise<Title[]>, note?: string): Source => {
    let total: number | null = null;
    let done = false;
    return {
        total: () => total,
        note,
        next: async () => {
            if (done) return null;
            const items = await load();
            done = true;
            total = items.length;
            return items;
        },
    };
};

// A quick answer first, the thorough one after it.
const inStages = (quick: () => Promise<Title[]>, all: () => Promise<Title[]>): Source => {
    let stage = 0;
    let total: number | null = null;
    return {
        slow: true,
        total: () => total,
        next: async () => {
            if (stage === 2) return null;
            const items = await [quick, all][stage]();
            if (++stage === 2) total = items.length;
            return items;
        },
    };
};

// Several sorted lists read as one.
const merge = (sources: Source[], sort: Sort): Source => {
    if (sources.length === 1) return sources[0];
    const lanes = sources.map((source) => ({ source, waiting: [] as Title[], done: false }));
    const compare = compareBy[sort];
    return {
        note: sources.find(({ note }) => note)?.note,
        total: () => {
            const totals = sources.map((source) => source.total());
            return totals.every(present) ? totals.reduce((sum, value) => sum + value, 0) : null;
        },
        next: async () => {
            await Promise.all(lanes.map(async (lane) => {
                while (!lane.done && lane.waiting.length === 0) {
                    const page = await lane.source.next();
                    if (page === null) lane.done = true;
                    else lane.waiting.push(...page);
                }
            }));
            const items: Title[] = [];
            for (;;) {
                const open = lanes.filter((lane) => !lane.done || lane.waiting.length > 0);
                if (open.length === 0) return items.length > 0 ? items : null;
                // As soon as one list has to be asked again, what is sorted so far goes out.
                if (open.some((lane) => lane.waiting.length === 0)) return items;
                items.push(open.reduce((best, lane) => compare(lane.waiting[0], best.waiting[0]) < 0 ? lane : best).waiting.shift()!);
            }
        },
    };
};

// ---- With a TMDB key ----

const keywordIds = async (words: string[]): Promise<number[]> => {
    const lists = await Promise.all(words.slice(0, 7).map(async (word, index) => {
        // Without the other words there is still the main one.
        const found = await tmdb.searchKeywords(word).catch((error) => index === 0 ? Promise.reject(error) : []);
        const wanted = normalize(word);
        const same = found.filter(({ name }) => normalize(name) === wanted);
        // For the main word something that starts with it also helps: "samurai" and "samurai sword".
        return same.length > 0 || index > 0 ? same : found.filter(({ name }) => normalize(name).startsWith(wanted)).slice(0, 3);
    }));
    return [...new Set(lists.flat().map(({ id }) => id).filter(present))];
};

const genreParams = async (kind: Kind, filters: Filters) => {
    const wanted = filters.genres.map(getGenre).filter(present);
    const ids = [...new Set(wanted.map((genre) => genre[kind]).filter(present))];
    const words = wanted.filter((genre) => genre[kind] === undefined).map(({ keyword }) => keyword).filter(present);
    // A genre this kind does not have at all, like reality films.
    const impossible = wanted.some((genre) => genre[kind] === undefined && !genre.keyword);
    const keywords = (await Promise.all(words.map(async (word) => (await keywordIds([word]))[0]))).filter(present);
    return { ids, keywords, impossible: impossible || keywords.length < words.length };
};

const studioIds = async (studio: Named) => {
    if (studio.id !== null) return `${studio.id}`;
    const found = await tmdb.searchStudios(studio.name);
    const same = found.filter(({ name }) => normalize(name) === normalize(studio.name));
    return (same.length > 0 ? same : found.slice(0, 1)).slice(0, 5).map(({ id }) => id).join('|');
};

const discoverParams = async (kind: Kind, filters: Filters, topicIds: Promise<number[]> | null): Promise<Params | null> => {
    const [genres, topic, studio] = await Promise.all([genreParams(kind, filters), topicIds, filters.studio ? studioIds(filters.studio) : null]);
    if (genres.impossible || topic?.length === 0 || studio === '') return null;
    const date = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
    const until = filters.to !== null ? `${filters.to}-12-31` : null;
    const past = filters.sort === 'newest' && (until === null || until > today()) ? today() : until;
    // Films of a few minutes are not what "short" means to most people.
    const shortest = filters.min ?? (filters.max !== null && filters.max > 45 && kind === 'movie' ? 40 : filters.max !== null ? 1 : null);
    return {
        with_genres: genres.ids.join(','),
        without_genres: filters.notGenres.map((id) => getGenre(id)?.[kind]).filter(present).join(','),
        // "," means all of them, "|" any of them. The two cannot be mixed, so next to a genre keyword one topic word has to do.
        with_keywords: genres.keywords.length > 0 ? [...genres.keywords, ...(topic ?? []).slice(0, 1)].join(',') : topic?.join('|'),
        [`${date}.gte`]: filters.from !== null ? `${filters.from}-01-01` : null,
        [`${date}.lte`]: past,
        'with_runtime.gte': shortest,
        'with_runtime.lte': filters.max,
        'vote_average.gte': filters.rating,
        with_original_language: filters.language,
        with_origin_country: filters.country,
        with_companies: studio,
    };
};

const TMDB_SORT: Record<Kind, Record<'popular' | 'rating' | 'newest', string>> = {
    movie: { popular: 'popularity.desc', rating: 'vote_average.desc', newest: 'primary_release_date.desc' },
    series: { popular: 'popularity.desc', rating: 'vote_average.desc', newest: 'first_air_date.desc' },
};

// How many people have to have voted, from strict to lenient. The first one that leaves enough titles is used.
const FLOORS: Record<Sort, number[]> = { popular: [0], rating: [200, 30, 5], newest: [5, 0], longest: [50, 10], shortest: [50, 10] };
const ENOUGH = 20;

const discoverPages = (kind: Kind, params: Params): Source => {
    let page = 0;
    let pages = 1;
    let total: number | null = null;
    return {
        total: () => total,
        next: async () => {
            if (page >= pages) return null;
            const answer = await tmdb.discover(kind, params, ++page);
            pages = answer.pages;
            total ??= answer.total;
            return answer.items;
        },
    };
};

// Best rated with votes taken into account. TMDB sorts by the plain average, so a title is held back until
// nothing further down can beat it: a weighted rating is never above the plain one.
const byRating = (source: Source): Source => {
    let waiting: Title[] = [];
    let done = false;
    const weight = ({ rating, votes }: Title) => weightedRating(rating, votes);
    return {
        total: source.total,
        next: async () => {
            if (done && waiting.length === 0) return null;
            const pages = done ? [] : [await source.next()];
            for (const page of pages) {
                if (page === null) done = true;
                else waiting.push(...page);
            }
            waiting.sort((a, b) => weight(b) - weight(a));
            const last = pages[0]?.[pages[0].length - 1]?.rating ?? 10;
            const ready = done ? waiting.length : waiting.findIndex((title) => weight(title) < last);
            const items = waiting.slice(0, ready === -1 ? waiting.length : ready);
            waiting = waiting.slice(items.length);
            return items;
        },
    };
};

const STEP = 6;
const FEW = 100;
const LENGTHS = { movie: [1, 300], series: [1, 180] };

const withDetails = async (titles: Title[]) => Promise.all(titles.map(async (title) => {
    if (title.tmdb === null) return title;
    const { runtime, countries } = await tmdb.getDetails(title.kind, title.tmdb).catch(() => title);
    return { ...title, runtime, countries: countries.length > 0 ? countries : title.countries };
}));

// TMDB cannot sort by length, but it can filter by it: one minute after the other gives the right order.
// When there are only a few titles, asking for the length of each is quicker.
const byLength = (kind: Kind, params: Params, sort: 'longest' | 'shortest'): Source => {
    const down = sort === 'longest';
    const [low, high] = [Number(params['with_runtime.gte'] ?? (kind === 'movie' ? 40 : LENGTHS[kind][0])), Number(params['with_runtime.lte'] ?? 100000)];
    let total: number | null = null;
    let minute: number | null = null;
    const top = Math.min(high, LENGTHS[kind][1]);

    const all = async (range: Params) => {
        const search = (page: number) => tmdb.discover(kind, { ...params, ...range, sort_by: 'popularity.desc' }, page);
        const first = await search(1);
        const others = await Promise.all(Array.from({ length: Math.max(first.pages - 1, 0) }, (_, index) => search(index + 2)));
        return [first, ...others].flatMap(({ items }) => items);
    };

    return {
        total: () => total,
        next: async () => {
            if (total === null) {
                const range = { 'with_runtime.gte': low, 'with_runtime.lte': params['with_runtime.lte'] };
                total = (await tmdb.discover(kind, { ...params, ...range, sort_by: 'popularity.desc' })).total;
                if (total <= FEW) {
                    minute = Infinity;
                    return (await withDetails(await all(range))).sort(compareBy[sort]);
                }
                minute = down ? top : low;
                // Whatever is longer than the last minute looked at one by one.
                if (down && high > top) return (await withDetails(await all({ 'with_runtime.gte': top + 1, 'with_runtime.lte': params['with_runtime.lte'] }))).sort(compareBy[sort]);
            }
            if (minute === null || minute === Infinity || (down ? minute < low : minute > top)) return null;
            const minutes = Array.from({ length: STEP }, (_, index) => minute! + (down ? -index : index)).filter((value) => value >= low && value <= top);
            minute += down ? -STEP : STEP;
            const lists = await Promise.all(minutes.map(async (value) => (
                (await all({ 'with_runtime.gte': value, 'with_runtime.lte': value })).map((title) => ({ ...title, runtime: value }))
            )));
            return lists.flat();
        },
    };
};

const discoverSource = async (kind: Kind, filters: Filters, topic: Promise<number[]> | null = null): Promise<Source> => {
    const params = await discoverParams(kind, filters, topic);
    if (params === null) return ofList(async () => []);
    const { sort } = filters;
    // A rating filter without a word about votes would let in everything one person gave a ten.
    const floors = filters.rating !== null && sort === 'popular' ? [50] : FLOORS[sort];
    const count = async (floor: number) => (
        (await tmdb.discover(kind, { ...params, 'vote_count.gte': floor, sort_by: sort === 'longest' || sort === 'shortest' ? 'popularity.desc' : TMDB_SORT[kind][sort] })).total
    );
    let floor = floors[0];
    if (floors.length > 1 && await count(floor) < ENOUGH) {
        const others = floors.slice(1);
        const totals = await Promise.all(others.slice(0, -1).map(count));
        floor = others.find((_, index) => totals[index] >= ENOUGH) ?? others[others.length - 1];
    }
    const full = { ...params, 'vote_count.gte': floor || null };
    if (sort === 'longest' || sort === 'shortest') return byLength(kind, full, sort);
    const pages = discoverPages(kind, { ...full, sort_by: TMDB_SORT[kind][sort] });
    return sort === 'rating' ? byRating(pages) : pages;
};

const findPerson = async (person: Named) => {
    if (person.id !== null) return person.id;
    const found = await tmdb.searchPeople(person.name);
    return found.sort((a, b) => nameScore(person.name, b.name) - nameScore(person.name, a.name))[0]?.id ?? null;
};

const DIRECTED = ['Director', 'Creator', 'Series Director'];
const actedIn = (credit: Credit) => credit.jobs.includes('Actor') && !credit.cameo;
const directed = (credit: Credit) => credit.jobs.some((job) => DIRECTED.includes(job));

export const mentions = (text: string, topic: string) => {
    const padded = ` ${normalize(text)} `;
    return wordsFor(topic).some((word) => padded.includes(` ${normalize(word)} `));
};

const MAX_DETAILS = 160;

// All of MAX_DETAILS fits in the rounds of one call.
const STEP_DETAILS = 28;

// Checks a list that is already here. What the list does not say is asked for title by title, but only as
// far down as somebody looks. `inOrder` puts the titles the way they are shown.
const checkedHere = (titles: Title[], filters: Filters, inOrder: (titles: Title[]) => Title[]): Source => {
    const keywordGenres = filters.genres.filter((id) => kindsOf(filters).some((kind) => getGenre(id)?.[kind] === undefined));
    const simple = { ...filters, min: null, max: null, country: null, genres: filters.genres.filter((id) => !keywordGenres.includes(id)) };
    const rough = titles.filter((title) => matches(title, simple));
    const needsMore = filters.min !== null || filters.max !== null || filters.country !== null || filters.studio !== null || filters.about.length > 0
        || keywordGenres.length > 0 || filters.sort === 'longest' || filters.sort === 'shortest';
    if (!needsMore) return ofList(async () => inOrder(rough));
    const check = async (title: Title) => {
        const details = title.tmdb !== null ? await tmdb.getDetails(title.kind, title.tmdb).catch(() => null) : null;
        if (details === null) return null;
        const words = details.keywords.map(({ name }) => name).join(' . ');
        const genres = [...new Set([...details.genres, ...keywordGenres.filter((id) => mentions(words, getGenre(id)?.keyword ?? id))])];
        const studio = filters.studio;
        if (studio && !details.studios.some(({ id, name }) => id === studio.id || normalize(name) === normalize(studio.name))) return null;
        if (!filters.about.every((topic) => mentions(`${words} . ${details.overview} . ${details.name}`, topic))) return null;
        return { ...title, genres, runtime: details.runtime, countries: details.countries };
    };
    const top = inOrder([...rough].sort(compareBy.popular).slice(0, MAX_DETAILS));
    // The order by length is only known at the end, and a short rest is not worth another round.
    const all = filters.sort === 'longest' || filters.sort === 'shortest' || top.length <= STEP_DETAILS * 1.5;
    let at = 0;
    let found = 0;
    return {
        total: () => at >= top.length ? found : null,
        next: async () => {
            if (at > 0 && at >= top.length) return null;
            const step = all ? top : top.slice(at, at + STEP_DETAILS);
            at += Math.max(step.length, 1);
            const items = (await Promise.all(step.map(check))).filter(present).filter((title) => matches(title, filters));
            found += items.length;
            return all ? inOrder(items) : items;
        },
    };
};

const MOST_NAMED = 40;

// Keeps what fits of titles that were found by their name, in the order they came.
export const narrow = async <T extends Title>(titles: T[], filters: Filters): Promise<T[]> => {
    if (titles.length === 0 || !isNarrowed(filters)) return titles;
    const named = titles.slice(0, MOST_NAMED);
    // What TMDB found it also knows more about. Anything else came from Cinemeta, which says next to nothing
    // about a title it finds by name: without a key, and also when TMDB did not answer just now.
    const [known, others] = [named.filter(({ tmdb }) => hasTmdb() && tmdb !== null), named.filter(({ tmdb }) => !hasTmdb() || tmdb === null)];
    const fitting: Title[] = [];
    if (known.length > 0) {
        const source = checkedHere(known, filters, (kept) => kept);
        for (let page = await source.next(); page !== null; page = await source.next()) fitting.push(...page);
        if (filters.cast.length + filters.directors.length + filters.people.length > 0) {
            const details = await Promise.all(fitting.map((title) => tmdb.getDetails(title.kind, title.tmdb!).catch(() => null)));
            fitting.splice(0, fitting.length, ...fitting.filter((_, index) => details[index] !== null && matchesPeople(details[index]!, filters)));
        }
    }
    const full = await Promise.all(others.map((title) => title.imdb ? getMeta(title.kind, title.imdb).catch(() => null) : null));
    fitting.push(...others.filter((_, index) => {
        const title = full[index];
        return title !== null && matches(title, filters) && matchesPeople(title, filters) && filters.about.every((topic) => mentions(`${title.name} . ${title.overview}`, topic));
    }));
    let kept = fitting;
    if (filters.seen !== 'any') {
        await loadSeen(0);
        await loadSeenOf(fitting);
        const isSeen = createSeenCheck();
        kept = fitting.filter((title) => isSeen(title) === (filters.seen === 'yes'));
    }
    const keys = new Set(kept.map(({ key }) => key));
    return named.filter(({ key }) => keys.has(key));
};

const creditsSource = async (filters: Filters): Promise<Source> => {
    const wanted = [
        ...filters.cast.map((person) => ({ person, test: actedIn })),
        ...filters.directors.map((person) => ({ person, test: directed })),
        ...filters.people.map((person) => ({ person, test: (credit: Credit) => actedIn(credit) || directed(credit) })),
    ];
    const lists = await Promise.all(wanted.map(async ({ person, test }) => {
        const id = await findPerson(person);
        return id === null ? [] : (await tmdb.getPerson(id)).credits.filter(test);
    }));
    const shared = lists.slice(1).reduce((left, list) => {
        const keys = new Set(list.map(({ key }) => key));
        return left.filter(({ key }) => keys.has(key));
    }, lists[0]);
    return checkedHere(shared.filter(({ poster }) => poster !== null), filters, (titles) => titles.sort(compareBy[filters.sort]));
};

const likeSource = async (filters: Filters): Promise<Source> => {
    const like = filters.like!;
    const id = like.id ?? (like.imdb ? (await tmdb.findByImdb(like.imdb))?.tmdb ?? null : null);
    let titles: Title[] = [];
    if (id !== null && (filters.kind === 'all' || filters.kind === like.kind)) {
        const [first, more] = await Promise.all([
            recommendations({ kind: like.kind, tmdb: id, imdb: null }),
            tmdb.getRecommendations(like.kind, id, 2).catch(() => null),
        ]);
        titles = unique([...first, ...more?.items ?? []]);
    } else if (id !== null) {
        // "Films like Breaking Bad": TMDB recommends only the same kind, so what it is about has to lead there.
        const { keywords, genres } = await tmdb.getDetails(like.kind, id);
        const params: Params = { with_keywords: keywords.slice(0, 12).map((keyword) => keyword.id).join('|'), with_genres: genres.map((genre) => getGenre(genre)?.[kindsOf(filters)[0]]).filter(present).slice(0, 2).join('|'), sort_by: 'vote_count.desc' };
        const pages = await Promise.all([1, 2, 3].map((page) => tmdb.discover(kindsOf(filters)[0], params, page)));
        titles = unique(pages.flatMap(({ items }) => items));
    }
    // In TMDB's order, the closest first, unless another order was asked for.
    const order = new Map(titles.map(({ key }, index) => [key, index]));
    return checkedHere(titles, filters, (kept) => kept.sort(filters.sort === 'popular' ? (a, b) => order.get(a.key)! - order.get(b.key)! : compareBy[filters.sort]));
};

const TOPIC_PAGES = [1, 2, 3];

// Several things at once ("stranded" and "mars"): the more of them a title has, the higher it comes.
const topicsSource = (filters: Filters): Source => ofList(async () => {
    const hits = new Map<string, { title: Title, topics: Set<string> }>();
    await Promise.all(filters.about.map(async (topic) => {
        const ids = keywordIds(wordsFor(topic));
        await Promise.all(kindsOf(filters).flatMap((kind) => yearRuns(filters).map(async (years) => {
            const params = await discoverParams(kind, { ...filters, ...years }, ids);
            if (params === null) return;
            const pages = await Promise.all(TOPIC_PAGES.map((page) => tmdb.discover(kind, { ...params, sort_by: 'vote_count.desc' }, page).catch((error) => page === 1 ? Promise.reject(error) : null)));
            pages.filter(present).flatMap(({ items }) => items).forEach((title) => {
                const hit = hits.get(title.key) ?? { title, topics: new Set<string>() };
                hit.topics.add(topic);
                hits.set(title.key, hit);
            });
        })));
    }));
    const scored = [...hits.values()].map(({ title, topics }) => ({
        title,
        score: filters.about.filter((topic) => topics.has(topic) || mentions(`${title.name} . ${title.overview}`, topic)).length,
    }));
    const best = Math.max(0, ...scored.map(({ score }) => score));
    const compare = filters.sort === 'popular' ? (a: Title, b: Title) => (b.votes ?? 0) - (a.votes ?? 0) : compareBy[filters.sort];
    return scored
        .filter(({ score }) => score === best || score > 1)
        .sort((a, b) => b.score - a.score || compare(a.title, b.title))
        .map(({ title }) => title);
});

// ---- By how it should feel ----

const SHELF_STEP = 24;
// Nobody waits for the last of a shelf: whoever is late comes with the next ones.
const SHELF_PATIENCE = 1200;
const SHELF_LEAST = 7;
const SHELF_ENOUGH = 10;
const strength = (film: Shelved, filters: Filters) => filters.feels.reduce((sum, feel) => sum + (film.feels[feel] ?? 0), 0);
const fitting = (film: Shelved, filters: Filters) => filters.feels.filter((feel) => film.feels[feel] !== undefined).length;

// Those that do all of it, the strongest first. When hardly any do, those that do most of it come after them.
const shelfFor = (filters: Filters): Shelved[] => {
    const known = SHELF.filter((film) => kindsOf(filters).includes(film.kind) && isInYears(film.year, filters));
    const all = known.filter((film) => fitting(film, filters) === filters.feels.length);
    const most = all.length < SHELF_ENOUGH && filters.feels.length > 1 ? known.filter((film) => fitting(film, filters) === filters.feels.length - 1) : [];
    const strongest = (films: Shelved[]) => films.sort((a, b) => strength(b, filters) - strength(a, filters));
    return [...strongest(all), ...strongest(most)];
};

const needsMeta = ({ min, max, country, sort }: Filters) => min !== null || max !== null || country !== null || sort === 'longest' || sort === 'shortest';

const fromShelf = async (films: Shelved[], filters: Filters): Promise<Title[]> => {
    const titles = await Promise.all(films.map((film) => shelved(film, filters)));
    return titles.filter(present);
};

const shelved = async ({ kind, imdb, note }: Shelved, filters: Filters): Promise<Title | null> => {
    const [found, meta] = await Promise.all([
        titleFromImdb(kind, imdb).catch(() => null),
        needsMeta(filters) ? getMeta(kind, imdb).catch(() => null) : null,
    ]);
    if (!found) return null;
    const title: Title = { ...found, imdb, note, runtime: found.runtime ?? meta?.runtime ?? null, countries: found.countries.length > 0 ? found.countries : meta?.countries ?? [] };
    return matches(title, filters) && filters.about.every((topic) => mentions(`${title.name} . ${title.overview} . ${note}`, topic)) ? title : null;
};

type Coming = { job: Promise<void>, title: Title | null, there: boolean };

const coming = (film: Shelved, filters: Filters): Coming => {
    const entry: Coming = { job: Promise.resolve(), title: null, there: false };
    entry.job = shelved(film, filters).catch(() => null).then((title) => {
        entry.title = title;
        entry.there = true;
    });
    return entry;
};

// Done when all are there, or after a while when there are enough to look at.
const mostOf = (list: Coming[]) => new Promise<void>((resolve) => {
    let late = false;
    const check = () => {
        if (list.every(({ there }) => there) || late && list.filter(({ title }) => title !== null).length >= SHELF_LEAST) {
            clearTimeout(timer);
            resolve();
        }
    };
    const timer = setTimeout(() => {
        late = true;
        check();
    }, SHELF_PATIENCE);
    list.forEach(({ job }) => job.then(check));
    check();
});

const FEEL_PAGES = [1, 2, 3];
const FEEL_VOTES = 300;
const FEEL_RATING = 6.7;

const saying = (words: string[], { rating }: Title) => [words.join(', '), rating !== null ? `rated ${rating.toFixed(1)}` : null].filter(Boolean).join(', ');

// Whatever TMDB says the same about. Only what many people voted for, and well.
const byKeywords = async (filters: Filters): Promise<Title[]> => {
    const hits = new Map<string, { title: Title, words: string[] }>();
    await Promise.all(filters.feels.map(async (feel) => {
        const entry = getFeel(feel)!;
        const found = await Promise.all(entry.keywords.map((word) => tmdb.searchKeywords(word).then((list) => list.filter(({ name }) => normalize(name) === normalize(word))).catch(() => [])));
        const ids = [...new Set(found.flat().map(({ id }) => id).filter(present))];
        if (ids.length === 0) return;
        await Promise.all(kindsOf(filters).flatMap((kind) => yearRuns(filters).map(async (years) => {
            const params = await discoverParams(kind, { ...filters, ...years }, filters.about.length > 0 ? keywordIds(wordsFor(filters.about[0])) : null);
            if (params === null) return;
            const unwanted = entry.not.filter((id) => !filters.genres.includes(id)).map((id) => getGenre(id)?.[kind]).filter(present);
            const wanted = filters.genres.length > 0 ? params.with_genres : entry.genres.map((id) => getGenre(id)?.[kind]).filter(present).join('|');
            const pages = await Promise.all(FEEL_PAGES.map((page) => tmdb.discover(kind, {
                ...params,
                with_keywords: ids.join('|'),
                with_genres: wanted,
                without_genres: [params.without_genres, ...unwanted].filter(Boolean).join(','),
                'vote_count.gte': FEEL_VOTES,
                'vote_average.gte': Math.max(filters.rating ?? 0, FEEL_RATING),
                sort_by: 'vote_average.desc',
            }, page).catch((error) => page === 1 ? Promise.reject(error) : null)));
            pages.filter(present).flatMap(({ items }) => items).forEach((title) => {
                const hit = hits.get(title.key) ?? { title, words: [] };
                hit.words.push(hit.words.length === 0 ? entry.word : entry.word.toLowerCase());
                hits.set(title.key, hit);
            });
        })));
    }));
    return [...hits.values()]
        .filter(({ title }) => filters.about.every((topic) => mentions(`${title.name} . ${title.overview}`, topic)) || filters.about.length === 1)
        .sort((a, b) => b.words.length - a.words.length || compareBy.rating(a.title, b.title))
        .map(({ title, words }) => ({ ...title, note: saying(words, title) }));
};

// Without a key only the genre says something, so nothing more is claimed than the rating.
const byGenre = async (filters: Filters): Promise<Title[]> => {
    const entries = filters.feels.map(getFeel).filter(present);
    const genre = cinemetaGenre(filters) ?? getGenre(entries[0].genres[0])?.cinemeta;
    const pools = await Promise.all(kindsOf(filters).map((kind) => poolOf(kind, genre)));
    return pools.flat()
        .filter((title) => isOut(title) && matches(title, filters) && (title.rating ?? 0) >= 7.5)
        .filter((title) => entries.every((entry) => entry.genres.some((id) => title.genres.includes(id)) && !entry.not.some((id) => title.genres.includes(id) && !filters.genres.includes(id))))
        .filter((title) => filters.about.every((topic) => mentions(`${title.name} . ${title.overview}`, topic)))
        .sort(compareBy.rating)
        .map((title) => ({ ...title, note: saying([], title).replace(/^r/, 'R') }));
};

const sameFilm = (title: Title) => `${normalize(title.name)} ${title.kind}`;

const feelSource = (filters: Filters): Source => {
    const films = filters.studio ? [] : shelfFor(filters);
    const names = new Map(films.map((film) => [`${normalize(film.name)} ${film.kind}`, film.year]));
    // Found a second time by another service, where it has another key.
    const isShelved = (title: Title) => Math.abs((names.get(sameFilm(title)) ?? 0) - (title.year ?? -9)) <= 1;
    const others = async () => (hasTmdb() && !needsPeople(filters) ? await byKeywords(filters) : await byGenre(filters)).filter((title) => !isShelved(title));
    // Shelf and the rest only make one list when somebody wants another order than the one that fits best.
    if (filters.sort !== 'popular' && filters.sort !== 'rating') {
        return ofList(async () => [...await fromShelf(films, filters), ...await others()].sort(compareBy[filters.sort]));
    }
    let at = 0;
    let found = 0;
    let done = false;
    let open: Coming[] = [];
    return {
        slow: true,
        total: () => done ? found : null,
        next: async () => {
            if (done) return null;
            let items: Title[];
            if (at < films.length || open.length > 0) {
                open.push(...films.slice(at, at + SHELF_STEP).map((film) => coming(film, filters)));
                at += SHELF_STEP;
                await mostOf(open);
                items = open.map(({ title }) => title).filter(present);
                open = open.filter(({ there }) => !there);
            } else {
                items = await others();
                done = true;
            }
            found += items.length;
            return items;
        },
    };
};

const needsPeople = ({ cast, directors, people }: Filters) => cast.length + directors.length + people.length > 0;

// Films of somebody, or like another one: what is known to feel that way goes first, what never does is left out.
const feelFirst = (source: Source, filters: Filters): Source => {
    const shelf = new Map(SHELF.filter((film) => fitting(film, filters) > 0).map((film) => [`${normalize(film.name)} ${film.kind}`, film]));
    const entries = filters.feels.map(getFeel).filter(present);
    const filmOf = (title: Title) => {
        const film = shelf.get(sameFilm(title));
        return film && Math.abs(film.year - (title.year ?? 0)) <= 1 ? film : undefined;
    };
    const score = (title: Title) => {
        const film = filmOf(title);
        return film ? strength(film, filters) + 1 : entries.every(({ genres }) => genres.some((id) => title.genres.includes(id))) ? 1 : 0;
    };
    return {
        ...source,
        next: async () => {
            const page = await source.next();
            return page && page
                .filter((title) => filmOf(title) || !entries.some(({ not }) => not.some((id) => title.genres.includes(id) && !filters.genres.includes(id))))
                .map((title) => ({ title, score: score(title) }))
                .sort((a, b) => b.score - a.score)
                .map(({ title }) => ({ ...title, note: filmOf(title)?.note }));
        },
    };
};

const withFeel = async (filters: Filters, other: (filters: Filters) => Source | Promise<Source>): Promise<Source> => {
    if (filters.feels.length === 0) return other(filters);
    return filters.like || needsPeople(filters) ? feelFirst(await other(filters), filters) : feelSource(filters);
};

const withKey = async (filters: Filters): Promise<Source> => {
    if (filters.like) return likeSource(filters);
    if (filters.cast.length + filters.directors.length + filters.people.length > 0) return creditsSource(filters);
    if (filters.about.length > 1) return topicsSource(filters);
    const topic = filters.about.length > 0 ? keywordIds(wordsFor(filters.about[0])) : null;
    return merge(await Promise.all(kindsOf(filters).flatMap((kind) => yearRuns(filters).map((years) => discoverSource(kind, { ...filters, ...years }, topic)))), filters.sort);
};

// ---- Without a key ----

const POOL_PAGES = { movie: 20, series: 8 };
const SCROLL_PAGES = { movie: 60, series: 24 };
const AT_ONCE = 4;
const PAGES_PER_YEAR = 12;

const cinemetaGenre = (filters: Filters) => filters.genres.map((id) => getGenre(id)?.cinemeta).find(present);

const poolOf = async (kind: Kind, genre: string | undefined, pages = POOL_PAGES[kind]): Promise<Title[]> => (
    unique((await Promise.all(Array.from({ length: pages }, (_, page) => getCatalog(kind, 'top', page, genre).catch(() => [] as Title[])))).flat())
);

const yearOf = async (kind: Kind, year: number): Promise<Title[]> => {
    const items: Title[] = [];
    for (let page = 0; page < PAGES_PER_YEAR; page += AT_ONCE) {
        const pages = await Promise.all(Array.from({ length: AT_ONCE }, (_, index) => getCatalog(kind, 'year', page + index, `${year}`).catch(() => [] as Title[])));
        items.push(...pages.flat());
        if (pages[AT_ONCE - 1].length === 0) break;
    }
    return unique(items);
};

// Announced titles rank high at Cinemeta, but nobody can watch them yet.
const isOut = ({ date, year }: Title) => date !== null ? date <= today() : (year ?? 0) <= new Date().getFullYear();

const popularPages = (kind: Kind, filters: Filters): Source => {
    let page = 0;
    let found = 0;
    let done = false;
    return {
        total: () => done ? found : null,
        next: async () => {
            if (done) return null;
            const pages = await Promise.all(Array.from({ length: AT_ONCE }, (_, index) => getCatalog(kind, 'top', page + index, cinemetaGenre(filters))));
            page += AT_ONCE;
            done = page >= SCROLL_PAGES[kind] || pages[AT_ONCE - 1].length === 0;
            const items = pages.flat().filter((title) => isOut(title) && matches(title, filters));
            found += items.length;
            return items;
        },
    };
};

const newestYears = (kind: Kind, filters: Filters): Source => {
    const oldest = Math.max(filters.from ?? 1920, 1920);
    let year = Math.min(filters.to ?? 9999, new Date().getFullYear());
    return {
        total: () => null,
        next: async () => {
            if (year < oldest) return null;
            const items = await yearOf(kind, year--);
            return items.filter((title) => (title.date ?? '') <= today() && matches({ ...title, year: title.year ?? year + 1 }, filters)).sort(compareBy.newest);
        },
    };
};

const FEW_YEARS = 3;

const withoutKeyKind = (kind: Kind, filters: Filters): Source => {
    const { sort, from, to } = filters;
    if (sort === 'newest') return merge(yearRuns(filters).map((years) => newestYears(kind, { ...filters, ...years })), sort);
    const thisYear = new Date().getFullYear();
    const last = Math.min(to ?? thisYear, thisYear);
    if (from !== null && last - from < FEW_YEARS) {
        return ofList(async () => {
            const years = await Promise.all(Array.from({ length: Math.max(last - from + 1, 0) }, (_, index) => yearOf(kind, from + index)));
            return unique(years.flat()).filter((title) => isOut(title) && matches(title, filters)).sort(compareBy[sort]);
        });
    }
    if (sort === 'popular') return popularPages(kind, filters);
    return ofList(async () => (await poolOf(kind, cinemetaGenre(filters))).filter((title) => isOut(title) && matches(title, filters)).sort(compareBy[sort]));
};

// The page of a series names every episode and is big, so only the best matches are looked at.
const NAMED = { movie: 24, series: 5 };

const namedTitles = async (kind: Kind, name: string): Promise<Title[]> => {
    const found = (await searchCinemeta(kind, name)).slice(0, NAMED[kind]);
    return (await Promise.all(found.map(({ imdb }) => getMeta(kind, imdb!).catch(() => null)))).filter(present);
};

const peopleWithoutKey = (filters: Filters): Source => {
    const names = [...filters.cast, ...filters.directors, ...filters.people];
    const read = (lists: Title[][]) => unique(lists.flat()).filter((title) => matches(title, filters) && matchesPeople(title, filters)).sort(compareBy[filters.sort]);
    const byName = () => Promise.all(kindsOf(filters).flatMap((kind) => names.map(({ name }) => namedTitles(kind, name))));
    const all = async () => read([...await byName(), ...await Promise.all(kindsOf(filters).map((kind) => poolOf(kind, cinemetaGenre(filters))))]);
    // Any other order is only right once everything is there.
    return filters.sort === 'popular' ? inStages(async () => read(await byName()), all) : ofList(all);
};

const FIRST_PAGES = { movie: 8, series: 3 };

const topicsWithoutKey = (filters: Filters): Source => {
    const find = async (pages: Record<Kind, number>) => {
        const titles = unique((await Promise.all(kindsOf(filters).map((kind) => poolOf(kind, cinemetaGenre(filters), pages[kind])))).flat());
        const scored = titles.filter((title) => matches(title, filters)).map((title) => ({
            title,
            score: filters.about.filter((topic) => mentions(`${title.name} . ${title.overview}`, topic)).length,
        }));
        return scored.sort((a, b) => b.score - a.score || compareBy[filters.sort](a.title, b.title));
    };
    const all = async () => {
        const scored = await find(POOL_PAGES);
        const best = scored[0]?.score ?? 0;
        return scored.filter(({ score }) => score > 0 && (score === best || score > 1)).map(({ title }) => title);
    };
    return filters.sort === 'popular' ? inStages(async () => (await find(FIRST_PAGES)).filter(({ score }) => score === filters.about.length).map(({ title }) => title), all) : ofList(all);
};

const withoutKey = (filters: Filters): Source => {
    if (filters.like) {
        return ofList(async () => {
            const like = filters.like!;
            const imdb = like.imdb ?? (await searchCinemeta(like.kind, like.name)).sort((a, b) => nameScore(like.name, b.name) - nameScore(like.name, a.name))[0]?.imdb;
            const title = imdb ? await getMeta(like.kind, imdb) : null;
            const titles = title ? await likeWithoutKey({ ...title, kind: filters.kind === 'all' ? like.kind : filters.kind }) : [];
            const kept = titles.filter((other) => matches(other, filters));
            return filters.sort === 'popular' ? kept : kept.sort(compareBy[filters.sort]);
        });
    }
    if (filters.cast.length + filters.directors.length + filters.people.length > 0) return peopleWithoutKey(filters);
    if (filters.about.length > 0) return topicsWithoutKey(filters);
    return merge(kindsOf(filters).map((kind) => withoutKeyKind(kind, filters)), filters.sort);
};

// ---- What was watched ----

const HISTORY_MAX = 400;

const historySource = (filters: Filters): Source => {
    const watched = getWatched().filter(({ kind }) => filters.kind === 'all' || filters.kind === kind);
    return ofList(async () => {
        const titles = (await Promise.all(watched.slice(0, HISTORY_MAX).map(({ kind, imdb }) => getMeta(kind, imdb).catch(() => null)))).filter(present);
        return titles
            .filter((title) => matches(title, filters) && matchesPeople(title, filters) && filters.about.every((topic) => mentions(`${title.name} . ${title.overview}`, topic)))
            .sort(compareBy[filters.sort]);
    }, watched.length > HISTORY_MAX ? `Out of the ${HISTORY_MAX} you watched last` : undefined);
};

const WANTED = 20;
// How often a call goes on looking before it hands over what it has.
const MAX_ROUNDS = 6;

export const createStream = (filters: Filters): Stream => {
    let source: Source | null = null;
    let isSeen: ((title: Title) => boolean) | null = null;
    const shown = new Set<string>();
    let removed = 0;

    const open = async (): Promise<Source> => {
        if (filters.seen === 'no') {
            await loadSeen(0);
            isSeen = createSeenCheck();
        }
        if (filters.seen === 'yes') return historySource(filters);
        if (!hasTmdb()) return withFeel(filters, withoutKey);
        try {
            return await withFeel(filters, withKey);
        } catch (error) {
            if (error instanceof MovieDataError && error.problem === 'key') return withFeel(filters, withoutKey);
            throw error;
        }
    };

    return async () => {
        source ??= await open();
        const items: Title[] = [];
        let more = true;
        for (let round = 0; round < MAX_ROUNDS && more && items.length < WANTED; round++) {
            let page: Title[] | null;
            try {
                page = await source.next();
            } catch (error) {
                // The key was turned down: go on with what Cinemeta gives.
                if (!(error instanceof MovieDataError && error.problem === 'key') || shown.size > 0) throw error;
                source = await withFeel(filters, withoutKey);
                page = await source.next();
            }
            if (page === null) {
                more = false;
                break;
            }
            if (isSeen) {
                await loadSeenOf(page);
                isSeen = createSeenCheck();
            }
            page.forEach((title) => {
                if (shown.has(title.key)) return;
                shown.add(title.key);
                if (isSeen?.(title) || filters.notGenres.some((id) => title.genres.includes(id))) removed++;
                else items.push(title);
            });
            if (source.slow && items.length > 0) break;
        }
        const total = source.total();
        return {
            items,
            more,
            total: !more ? shown.size - removed : total !== null ? Math.max(total - removed, shown.size - removed) : null,
            about: more && isSeen !== null,
            note: source.note ?? null,
        };
    };
};

export const withDefaults = (filters: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...filters });
