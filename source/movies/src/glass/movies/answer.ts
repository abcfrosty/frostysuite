import { combine, isNarrowed, NO_FILTERS, toChips, toSearchParams, type Filters } from './filters';
import { parse, type Parsed } from './parse';
import { EXACT, findPerson, personScore, resolve, startTitles, type Found } from './resolve';
import { createStream, narrow } from './streams';
import type { Named, Title } from './types';

// Everything the search shows for a text: titles of that name, somebody of that name, and when the
// text describes something, what fits the description.

export type Part = { id: string, label: string, start: number, end: number };

export type Described = {
    parts: Part[],
    filters: Filters,
    heading: string,
    items: Title[],
    total: number | null,
    about: boolean,
    unknown: string[],
};

export type Answer = {
    text: string,
    // What was asked altogether, the text and the choices next to it.
    asked: string,
    titles: (Title & { score: number })[],
    // At least one title has just this name.
    exact: boolean,
    person: (Named & { exact: boolean }) | null,
    described: Described | null,
    // They would rather be told what to watch.
    undecided: boolean,
    failed: boolean,
    // What the text describes is still being looked for.
    describing: boolean,
    // 'partly': what there is so far, because the rest takes long. 'settled': whatever still comes goes below.
    state: 'partly' | 'settled' | 'done',
};

type Search = { latest: Answer | null, listeners: Set<(answer: Answer) => void>, dropped: boolean };

const LIKELY = 0.72;
const KEPT = 60;
const LEAD = 'something ';
const DECIDE = /\b(what (should|can|do) (i|we) watch|what to watch|something to watch|surprise me|pick (something|one|a (movie|film|show))|recommend (me )?(something|a (movie|film|show))|i('| a)?m bored)\b/i;
const WITH_YEAR = /^(.{2,}?)[\s,(]+((?:19|20)\d\d)\)?$/;

const titlesFor = async (text: string): Promise<Found> => {
    const dated = text.match(WITH_YEAR);
    if (!dated) return startTitles(text);
    const year = Number(dated[2]);
    // "dune 2021": the year says which one, but it is not part of the name.
    const [plain, inYear] = await Promise.all([startTitles(text), startTitles(dated[1], undefined, year)]);
    const right = (titles: Found['titles']) => titles.filter((title) => title.year === year);
    const join = (plain: Found['titles'], inYear: Found['titles']) => {
        if ((plain[0]?.score ?? 0) >= EXACT || (inYear[0]?.score ?? 0) < LIKELY) return plain;
        return [...new Map([...right(inYear), ...inYear, ...plain].map((title) => [title.key, title])).values()];
    };
    return {
        titles: join(plain.titles, inYear.titles),
        sure: plain.sure || inYear.sure && right(inYear.titles).length > 0,
        more: plain.more || inYear.more ?
            async (wanted) => join(...await Promise.all([plain.more?.(wanted) ?? plain.titles, inYear.more?.(wanted) ?? inYear.titles]))
            :
            null,
    };
};

// `ahead` is the length of what was put before the text to make a sentence of it.
const describe = async (parsed: Parsed, search: Search, chosen: Filters, ahead = 0): Promise<Described | null> => {
    const resolved = await resolve(parsed);
    if (!resolved || search.dropped) return null;
    const { names, unknown } = resolved;
    const filters = combine(resolved.filters, chosen);
    const { items, total, about } = await createStream(filters)();
    const parts: Part[] = resolved.parsed.understood.map(({ id, label, start, end }) => ({
        id, start, end,
        // "With brad pit" as it was typed, "With Brad Pitt" as it was found.
        label: Object.entries(names).reduce((text, [typed, found]) => text.replace(typed, found), label),
    }));
    const { rest } = resolved.parsed;
    const start = rest.length > 0 && names[rest] !== undefined ? resolved.parsed.text.toLowerCase().indexOf(rest.toLowerCase()) : -1;
    if (start !== -1) parts.push({ id: 'rest', label: names[rest], start, end: start + rest.length });
    parts.sort((a, b) => a.start - b.start);
    parts.forEach((part) => {
        part.start -= ahead;
        part.end -= ahead;
    });
    return { parts, filters, heading: toChips(filters).map(({ label }) => label).join('  ·  '), items, total, about, unknown };
};

// Nothing but choices.
const onlyChosen = async (filters: Filters): Promise<Described> => {
    const { items, total, about } = await createStream(filters)();
    return { parts: [], filters, heading: toChips(filters).map(({ label }) => label).join('  ·  '), items, total, about, unknown: [] };
};

const madeBy = async (person: Named, chosen: Filters): Promise<Described> => {
    const filters = combine({ ...NO_FILTERS, people: [{ id: person.id, name: person.name }] }, chosen);
    const { items, total, about } = await createStream(filters)();
    return { parts: [], filters, heading: `By or with ${person.name}`, items, total, about, unknown: [] };
};

// One part of the answer. Its value is undefined until it is there.
type Job<T> = { value: T | null | undefined, failed: boolean, done: Promise<T | null> };

// How long to wait for the rest before showing what is there, although something may still come above it.
const PATIENCE = 1000;

const searches = new Map<string, Search>();

const look = async (whole: string, asked: string, chosen: Filters, search: Search): Promise<void> => {
    const narrowed = isNarrowed(chosen);
    // "What should I watch" next to a genre is no longer undecided: it means anything of that genre.
    const text = narrowed && DECIDE.test(whole) ? '' : whole;
    const parsed = parse(text);
    const undecided = DECIDE.test(text);
    const describes = !undecided && (parsed.understood.length > 0 || parsed.guess !== null);
    // Nothing in it is left over that could turn out to be part of a title.
    const certain = describes && parsed.guess === null && parsed.rest.length === 0;
    const isLike = !undecided && /^like\s+\S/i.test(text);
    let titles: Found['titles'] = [];
    let late = false;
    let done = false;

    const isExact = () => (titles[0]?.score ?? 0) >= EXACT;

    const update = () => {
        if (search.dropped) return;
        const exact = isExact();
        const read = understood.value ?? (exact ? null : like.value) ?? null;
        const describing = read === null && (understood.value === undefined || !exact && like.value === undefined);
        const person = read === null && !describing && named.value ? { ...named.value, exact: personScore(text, named.value.name) >= EXACT } : null;
        // A full name means the person, not the films about them.
        const wantsMade = person !== null && person.exact && !exact;
        const described = read ?? (wantsMade ? made.value ?? null : null);
        const shown = undecided && !exact ? [] : (described || describing) && !exact ? titles.filter(({ score }) => score >= LIKELY) : titles;

        let settled = search.latest?.state === 'settled';
        if (!settled && found.value !== undefined) {
            if (described !== null) settled = described.items.length > 0;
            else if (describing) settled = exact;
            else settled = shown.length > 0 && !wantsMade && named.value !== undefined && (found.value?.sure ?? true);
        }
        const something = undecided || late && (shown.length > 0 || person !== null || (described?.items.length ?? 0) > 0);
        if (!done && !settled && !something) return;
        // Only the description can still be missing by now, everything else comes at the end.
        if (!done && search.latest?.state === 'settled' && search.latest.described === described && search.latest.describing === describing) return;

        search.latest = {
            text: whole,
            asked,
            titles: shown,
            exact,
            person,
            described,
            undecided,
            failed: found.failed || understood.failed || !exact && like.failed || read === null && (named.failed || wantsMade && made.failed),
            describing,
            state: done ? 'done' : settled ? 'settled' : 'partly',
        };
        // Asked anew the next time.
        if (done && search.latest.failed && searches.get(asked) === search) searches.delete(asked);
        search.listeners.forEach((listener) => listener(search.latest!));
    };

    const start = <T>(task: () => Promise<T | null>): Job<T> => {
        const job: Job<T> = { value: undefined, failed: false, done: Promise.resolve(null) };
        job.done = task().catch(() => {
            job.failed = true;
            return null;
        }).then((value) => {
            job.value = value;
            update();
            return value;
        });
        return job;
    };

    const patience = setTimeout(() => {
        late = true;
        update();
    }, PATIENCE);

    // Side by side, also what is only needed when something else finds nothing.
    const found = start(async () => {
        const first = await titlesFor(text);
        titles = await narrow(first.titles, chosen);
        return first;
    });
    const understood = start(async () => text.length === 0 ? onlyChosen(chosen) : describes ? describe(parsed, search, chosen) : null);
    // "like arrival" could be a title ("Like Crazy"), so it is only read this way when there is none.
    const like = start(async () => (
        isLike && (!describes || await understood.done === null) && !isExact() ? describe(parse(`${LEAD}${text}`), search, chosen, LEAD.length) : null
    ));
    const named = start(async () => {
        if (undecided || !/^\D{4,}$/.test(text)) return null;
        if ((certain || isLike) && (await understood.done ?? await like.done) !== null) return null;
        return findPerson(text);
    });
    const made = start(async () => {
        const person = await named.done;
        const wanted = person !== null && personScore(text, person.name) >= EXACT && !understood.value && !isExact() && !search.dropped;
        return wanted ? madeBy(person, chosen) : null;
    });

    const first = await found.done;
    // Other spellings are many questions, and below a description they hardly matter: the description goes first.
    await Promise.all([understood.done, like.done]);
    if (first?.more && !search.dropped) titles = await narrow(await first.more(() => !search.dropped), chosen);
    await Promise.all([named.done, made.done]);
    clearTimeout(patience);
    done = true;
    update();
};

// Two searches are the same when both the text and the choices are.
export const askedFor = (text: string, chosen: Filters = NO_FILTERS) => `${text}\n${toSearchParams(chosen)}`;

const begin = (text: string, asked: string, chosen: Filters): Search => {
    const search: Search = { latest: null, listeners: new Set(), dropped: false };
    searches.set(asked, search);
    if (searches.size > KEPT) searches.delete(searches.keys().next().value!);
    look(text, asked, chosen, search).catch(console.error);
    return search;
};

// Tells what is found as soon as it can be shown. The same text again, after going back a letter for
// example, is answered at once. A search nobody waits for any more asks nothing further.
export const watchAnswer = (text: string, listener: (answer: Answer) => void, chosen: Filters = NO_FILTERS): (() => void) => {
    const asked = askedFor(text, chosen);
    const search = searches.get(asked) ?? begin(text, asked, chosen);
    search.listeners.add(listener);
    if (search.latest) listener(search.latest);
    return () => {
        search.listeners.delete(listener);
        if (search.listeners.size > 0 || search.latest?.state === 'done') return;
        search.dropped = true;
        if (searches.get(asked) === search) searches.delete(asked);
    };
};

// The complete answer.
export const answer = (text: string, chosen: Filters = NO_FILTERS): Promise<Answer> => new Promise((resolve) => {
    watchAnswer(text, (found) => {
        if (found.state === 'done') resolve(found);
    }, chosen);
});

export const forgetAnswers = () => searches.clear();
