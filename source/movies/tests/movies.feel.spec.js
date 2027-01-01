/* global describe, test, expect, beforeEach */
const load = require('./movies.load')();
const { parse } = load('movies/parse');
const { FEELS } = load('movies/feel');
const { SHELF } = load('movies/shelf');
const { toSearchParams, fromSearchParams, toChips, NO_FILTERS } = load('movies/filters');

const NOW = new Date(2026, 11, 31);
const flat = (text) => {
    const { filters, people, like, about, rest } = parse(text, NOW);
    return Object.fromEntries(Object.entries({
        ...filters, people: people.length > 0 ? people.map(({ name }) => name) : null, like, about: about.length > 0 ? about : null, rest: rest || null,
    }).filter(([, value]) => value !== null && value !== undefined));
};

describe('how it should feel', () => {
    test.each([
        ['give me stuff that people l0ove os much and that will make me so sad and think about it for days but kinda recent', { sort: 'rating', feels: ['sad', 'stay'], from: 2018 }],
        ['i need stuff people love so much, like something that makes me so sad that i think about it for days but kinda recent, can movies like that come up?', { sort: 'rating', feels: ['sad', 'stay'], from: 2018, kind: 'movie' }],
        ['i want to be extremley sad or whatever', { feels: ['sad'] }],
        ['i wanna be extremely sad', { feels: ['sad'] }],
        ['something so sad I think about it for days', { feels: ['sad', 'stay'] }],
        ['make me cry', { feels: ['sad'] }],
        ['something that will make me cry', { feels: ['sad'] }],
        ['i need a good cry', { feels: ['sad'] }],
        ['sad movies', { feels: ['sad'], kind: 'movie' }],
        ['really sad korean movies from the 2010s', { feels: ['sad'], language: 'ko', kind: 'movie', from: 2010, to: 2019 }],
        ['sad and haunting movies', { feels: ['sad', 'stay'], kind: 'movie' }],
        ['something happy', { feels: ['happy'] }],
        ['cheer me up', { feels: ['happy'] }],
        ['im sad cheer me up', { feels: ['happy'] }],
        ['i want to laugh my ass off', { feels: ['funny'] }],
        ['a movie that will scare the shit out of me', { feels: ['scary'], kind: 'movie' }],
        ['edge of my seat thriller under 2 hours', { feels: ['tense'], genres: ['thriller'], max: 120 }],
        ['something that fucks with my head', { feels: ['twist'] }],
        ['mind blowing sci-fi', { feels: ['twist'], genres: ['scifi'] }],
        ['something cozy for a rainy day', { feels: ['cozy'] }],
        ['i want to turn my brain off', { feels: ['cozy'] }],
        ['get me motivated', { feels: ['inspire'] }],
        ['something that makes me want to fall in love', { feels: ['love'] }],
        ['something fucked up', { feels: ['dark'] }],
        ['visually stunning movies', { feels: ['awe'], kind: 'movie' }],
        ['make me feel like a kid again', { feels: ['nostalgia'] }],
        ['movies like arrival but more depressing', { like: 'arrival', feels: ['sad'], kind: 'movie' }],
        ['sad movies with tom hanks', { feels: ['sad'], people: ['tom hanks'], kind: 'movie' }],
        ['movies i won\'t forget', { feels: ['stay'], kind: 'movie' }],
        ['a show about a heist that stresses me out', { kind: 'series', about: ['heist'], feels: ['tense'] }],
        ['movies people love', { kind: 'movie', sort: 'rating' }],
        ['something good', { }],
        ['sad movies like that would be great', { kind: 'movie', feels: ['sad'] }],
        ['movies like that thing you do', { kind: 'movie', like: 'that thing you do' }],
    ])('%s', (text, expected) => {
        const found = flat(text);
        // Alone in a text there may be nothing to understand.
        if (Object.keys(expected).length === 0) expect(found.feels).toBeUndefined();
        else expect(found).toEqual(expected);
    });

    test.each([
        'Cry Macho', 'Boys Don\'t Cry', 'Happy Gilmore', 'Happy Feet', 'Happy Death Day', 'The Pursuit of Happyness', 'Everybody Loves Raymond', 'Dark', 'Dark Waters', 'The Dark Knight',
        'Deep Blue Sea', 'Crazy Stupid Love', 'Shakespeare in Love', 'Falling Down', 'Scream', 'A Beautiful Mind', 'Beautiful Boy', 'Life Is Beautiful', 'Modern Times', 'Modern Family', 'Smile', 'Epic',
        'Sad', 'Think Like a Man', 'Crazy Ex-Girlfriend', 'The Laughing Man', 'Nervous', 'Something\'s Gotta Give', 'Something Borrowed', 'Feeling Minnesota', 'Warm Bodies', 'Weird Science', 'People We Meet on Vacation',
    ])('%s stays a title', (title) => expect(flat(title).feels).toBeUndefined());
});

test('a feeling survives the address and can be taken away', () => {
    const filters = { ...NO_FILTERS, feels: ['sad', 'stay'] };
    expect(fromSearchParams(toSearchParams(filters))).toEqual(filters);
    expect(toChips(filters).map(({ label }) => label)).toEqual(['Very sad', 'Stays with you']);
    expect(toChips(filters)[0].without).toEqual({ feels: ['stay'] });
    expect(fromSearchParams(new URLSearchParams('feel=sad,nothing')).feels).toEqual(['sad']);
});

describe('what comes up', () => {
    const standin = require('./tmdb.standin');
    const stored = new Map();
    let fresh;
    beforeEach(() => {
        fresh = require('./movies.load')();
        stored.clear();
        globalThis.localStorage = { getItem: (name) => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, value), removeItem: (name) => stored.delete(name) };
        // Cinemeta knows every film of the shelf here, TMDB (the stand-in) hardly any.
        globalThis.fetch = async (address, options) => {
            const url = String(address);
            const film = SHELF.find(({ imdb }) => url.endsWith(`/${imdb}.json`));
            const { status, body } = url.startsWith('https://api.themoviedb.org/') ? standin.handle(url, options?.headers) : {
                status: 200, body: film ? { meta: { id: film.imdb, imdb_id: film.imdb, name: film.name, year: `${film.year}`, genres: ['Drama'], runtime: film.year % 2 ? '100 min' : '140 min' } } : { metas: [] },
            };
            return { ok: status < 400, status, headers: new Map(), text: async () => JSON.stringify(body), json: async () => body };
        };
    });
    const all = async (filters) => {
        const { createStream, withDefaults } = fresh('movies/streams');
        const next = createStream(withDefaults(filters));
        const items = [];
        for (let round = 0; round < 12; round++) {
            const batch = await next();
            items.push(...batch.items);
            if (!batch.more) break;
        }
        return items;
    };

    test.each([false, true])('sad, stays with you, recent, with a key: %s', async (key) => {
        if (key) fresh('movies/key').setTmdbKey('test');
        const items = await all({ feels: ['sad', 'stay'], from: 2018, sort: 'rating' });
        const first = items.slice(0, 8).map(({ name }) => name);
        expect(first).toContain('Aftersun');
        expect(first).toContain('The Father');
        expect(items[0].note.length).toBeGreaterThan(5);
        expect(items.every(({ year }) => year >= 2018)).toBe(true);
        expect(new Set(items.map(({ key: id }) => id)).size).toBe(items.length);
    });

    test('one that never answers holds nobody up', async () => {
        const working = globalThis.fetch;
        const slow = SHELF.find(({ name }) => name === 'Aftersun').imdb;
        globalThis.fetch = (address, options) => String(address).includes(slow) ? new Promise((resolve) => setTimeout(() => resolve(working(address, options)), 3000)) : working(address, options);
        const { createStream, withDefaults } = fresh('movies/streams');
        const next = createStream(withDefaults({ feels: ['sad', 'stay'], from: 2018 }));
        const started = Date.now();
        const first = (await next()).items.map(({ name }) => name);
        expect(Date.now() - started).toBeLessThan(2000);
        expect(first).toContain('The Father');
        expect(first).not.toContain('Aftersun');
        const rest = [];
        for (let round = 0; round < 8; round++) rest.push(...(await next()).items.map(({ name }) => name));
        expect(rest).toContain('Aftersun');
    }, 20000);

    test('the other choices still count', async () => {
        const items = await all({ feels: ['sad'], kind: 'movie', max: 120 });
        expect(items.length).toBeGreaterThan(10);
        expect(items.every(({ runtime, kind }) => runtime <= 120 && kind === 'movie')).toBe(true);
        expect((await all({ feels: ['sad'], notGenres: ['drama'] })).length).toBe(0);
    });

    test('like another film, or with somebody, only what never feels that way goes', async () => {
        fresh('movies/key').setTmdbKey('test');
        const plain = await all({ people: [{ id: 287, name: 'Brad Pitt' }] });
        const sad = await all({ people: [{ id: 287, name: 'Brad Pitt' }], feels: ['sad'] });
        expect(sad.length).toBeGreaterThan(0);
        expect(sad.length).toBeLessThan(plain.length);
        expect(sad.every(({ genres }) => !genres.includes('comedy') && !genres.includes('horror'))).toBe(true);
    });

    test('a whole sentence is answered', async () => {
        const { answer } = fresh('movies/answer');
        const { described, person } = await answer('give me stuff that people l0ove os much and that will make me so sad and think about it for days but kinda recent');
        expect(person).toBeNull();
        expect(described.parts.map(({ label }) => label)).toEqual(['Loved by many', 'Very sad', 'Stays with you', `Since ${new Date().getFullYear() - 8}`]);
        expect(described.items.map(({ name }) => name)).toContain('Past Lives');
    });
});

test('the shelf is complete', () => {
    const ids = new Set(FEELS.map(({ id }) => id));
    expect(new Set(SHELF.map(({ imdb }) => imdb)).size).toBe(SHELF.length);
    SHELF.forEach(({ imdb, feels, note, name }) => {
        expect(imdb).toMatch(/^tt\d{7,}$/);
        expect(note.length > 5 && note.length < 60 || name).toBe(true);
        expect(Object.entries(feels).every(([id, value]) => ids.has(id) && value >= 1 && value <= 3)).toBe(true);
    });
    ids.forEach((id) => expect(SHELF.filter(({ feels, kind }) => feels[id] && kind === 'movie').length).toBeGreaterThan(14));
});
