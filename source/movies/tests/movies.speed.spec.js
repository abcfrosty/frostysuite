/* global describe, test, expect, beforeEach, afterEach */
const standin = require('./tmdb.standin');

// How long somebody waits for a search. Nothing here talks to TMDB or Cinemeta.
const stored = new Map();
globalThis.localStorage = { getItem: (name) => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, value), removeItem: (name) => stored.delete(name) };

let load;
let asked;
let hold;
let held;
let stops;

const reply = (url) => {
    const { status, body } = url.startsWith('https://api.themoviedb.org/') ? standin.handle(url) : { status: 200, body: { metas: [] } };
    return { ok: status < 400, status, headers: new Map(), text: async () => JSON.stringify(body) };
};

beforeEach(() => {
    stored.clear();
    load = require('./movies.load')();
    asked = [];
    held = [];
    stops = [];
    // Says for a question, and how often it was asked before, whether its answer is held back.
    hold = () => false;
    globalThis.fetch = (address, { signal }) => new Promise((resolve, reject) => {
        const url = String(address);
        const before = asked.filter((other) => other === url).length;
        asked.push(url);
        signal.addEventListener('abort', () => reject(new Error('aborted')));
        const go = () => resolve(reply(url));
        if (hold(url, before)) held.push(go);
        else go();
    });
    load('movies/key').setTmdbKey('test');
});

const quiet = async () => {
    for (let index = 0; index < 20; index++) await new Promise((resolve) => setImmediate(resolve));
};
const watch = (text) => {
    const seen = [];
    const stop = load('movies/answer').watchAnswer(text, (answer) => seen.push(answer));
    stops.push(stop);
    return { seen, stop };
};
const until = async (check) => {
    while (!check()) await new Promise((resolve) => setTimeout(resolve, 10));
};
const release = () => held.splice(0).forEach((go) => go());

// Answers everything that was asked in one go and counts how often that is needed.
const roundsUntil = async (text) => {
    hold = () => true;
    const { seen } = watch(text);
    for (let round = 0; ; round++) {
        await quiet();
        if (seen.some(({ state }) => state !== 'partly')) return { rounds: round, answer: seen[0] };
        release();
    }
};

// Nothing of one test goes on asking in the next.
afterEach(async () => {
    stops.forEach((stop) => stop());
    hold = () => false;
    release();
    await quiet();
});

describe('questions that do not need each other are asked together', () => {
    test.each([
        ['interstellar', 1],
        ['arrival 2016', 1],
        ['brad pitt', 2],
        ['90s thriller with brad pitt', 3],
        ['90s thriller with brad pit', 3],
        ['stuck on mars', 2],
        ['movies like arrival', 2],
        ['like arrival', 2],
    ])('%s: something to see after %i', async (text, most) => {
        const { rounds, answer } = await roundsUntil(text);
        expect(rounds).toBeLessThanOrEqual(most);
        expect((answer.described?.items.length ?? 0) + answer.titles.length).toBeGreaterThan(0);
    });
});

describe('one bad answer', () => {
    test('that never comes is asked for again', async () => {
        hold = (url, before) => url.includes('/search/movie') && before === 0;
        const { seen } = watch('interstellar');
        await until(() => seen.some(({ state }) => state === 'done'));
        expect(seen[0].titles[0].name).toBe('Interstellar');
        expect(asked.filter((url) => url.includes('/search/movie'))).toHaveLength(2);
    });

    test('does not hide the rest for good', async () => {
        hold = (url) => url.includes('/search/tv') || url.includes('/search/movie');
        const { seen, stop } = watch('90s thriller with brad pitt');
        await until(() => seen.length > 0);
        expect(seen[0].state).toBe('partly');
        expect(seen[0].described.items.map(({ name }) => name)).toContain('Se7en');
        stop();
    });

    test('without any answer the search says so and asks anew the next time', async () => {
        const working = globalThis.fetch;
        globalThis.fetch = () => Promise.reject(new Error('offline'));
        const { answer } = load('movies/answer');
        expect(await answer('interstellar')).toMatchObject({ failed: true, titles: [] });
        globalThis.fetch = working;
        expect(await answer('interstellar')).toMatchObject({ failed: false, exact: true });
    });
});

describe('while typing', () => {
    test('what still waits in the queue is left out when somebody types on', async () => {
        const { seen, stop } = watch('90s thriller with brad pitt');
        await until(() => seen.some(({ state }) => state !== 'partly'));
        await quiet();
        stop();
        const before = asked.length;
        // The queue lets the next ones through after a second.
        await new Promise((resolve) => setTimeout(resolve, 1300));
        expect(asked.length).toBe(before);
    });

    test('a text that was typed over asks nothing further and tells nothing', async () => {
        hold = () => true;
        const { seen, stop } = watch('that movie where he\'s stuck on mars');
        await quiet();
        const before = asked.length;
        stop();
        release();
        await quiet();
        // The films about it follow their keywords at once, the other spellings are never tried.
        expect(asked.slice(before).filter((url) => url.includes('/search/'))).toEqual([]);
        expect(seen).toEqual([]);
    });

    test('names, keywords and films are looked up once', async () => {
        const { answer } = load('movies/answer');
        await answer('90s thriller with brad pitt');
        const before = asked.length;
        await answer('80s thriller with brad pitt');
        expect(asked.slice(before).filter((url) => /search\/(person|keyword)|\/person\//.test(url))).toEqual([]);
    });
});

test('what still comes goes below what is shown', async () => {
    const seen = {};
    for (const text of ['1917', '90s thriller with brad pitt', 'arrival 2016', 'like arrival', 'brad pitt']) {
        const { seen: answers } = watch(text);
        await until(() => answers.some(({ state }) => state === 'done'));
        const top = ({ exact, titles, described }) => (exact || !described ? titles : described.items)[0].name;
        const [last] = answers.slice(-1);
        answers.filter(({ state }) => state !== 'partly').forEach((answer) => expect(top(answer)).toBe(top(last)));
        seen[text] = top(last);
    }
    expect(seen).toMatchObject({ '1917': '1917', 'arrival 2016': 'Arrival' });
});

test('TMDB is never asked more than 40 times a second', async () => {
    const times = [];
    const plain = globalThis.fetch;
    globalThis.fetch = (...args) => {
        times.push(Date.now());
        return plain(...args);
    };
    const tmdb = load('movies/tmdb');
    await Promise.all(standin.ALL.slice(0, 90).map(({ kind, id }) => tmdb.getDetails(kind === 'tv' ? 'series' : 'movie', id)));
    expect(times).toHaveLength(90);
    // A little room, the clock of a timer is not exact.
    times.forEach((time, index) => index >= 40 && expect(time - times[index - 40]).toBeGreaterThanOrEqual(980));
});

test('a long career is checked only as far as somebody looks, with the same films', async () => {
    const { createStream, withDefaults } = load('movies/streams');
    const next = createStream(withDefaults({ kind: 'movie', people: [{ id: 287, name: 'Brad Pitt' }], max: 120 }));
    const first = await next();
    const details = () => asked.filter((url) => /\/movie\/\d+\?/.test(url)).length;
    const all = standin.ALL.filter(({ kind, cast, runtime }) => kind === 'movie' && cast.includes(287) && runtime <= 120).sort((a, b) => b.popularity - a.popularity);
    const early = details();
    const items = [...first.items];
    for (let batch = first; batch.more;) items.push(...(batch = await next()).items);
    expect(items.map(({ tmdb }) => tmdb)).toEqual(all.map(({ id }) => id));
    expect(early).toBeLessThan(details());
}, 15000);

test('a long history does not have to be looked up to leave out what was watched', async () => {
    const watched = standin.ALL.filter(({ kind }) => kind === 'movie').sort((a, b) => b.popularity - a.popularity).slice(0, 300);
    stored.set('library_recent', JSON.stringify({ uid: null, items: Object.fromEntries(watched.map(({ imdb_id, title }) => [imdb_id, { _id: imdb_id, name: title, type: 'movie', state: { timesWatched: 1, flaggedWatched: 1 } }])) }));
    const { createStream, withDefaults } = load('movies/streams');
    const { items } = await createStream(withDefaults({ kind: 'movie', genres: ['thriller'], seen: 'no' }))();
    const ids = new Set(watched.map(({ id }) => id));
    expect(items.length).toBeGreaterThan(0);
    expect(items.some(({ tmdb }) => ids.has(tmdb))).toBe(false);
    expect(asked.length).toBeLessThan(150);
}, 15000);
