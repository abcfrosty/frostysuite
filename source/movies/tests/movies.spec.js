/* global describe, test, expect, beforeEach */
const standin = require('./tmdb.standin');

// Everything here talks to a stand-in, never to TMDB or Cinemeta.
const stored = new Map();
globalThis.localStorage = { getItem: (name) => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, value), removeItem: (name) => stored.delete(name) };

let load;
let asked;
let cinemeta;

beforeEach(() => {
    load = require('./movies.load')();
    asked = [];
    cinemeta = {};
    stored.clear();
    globalThis.fetch = async (address, options) => {
        const url = String(address);
        asked.push(url);
        const { status, body } = url.startsWith('https://api.themoviedb.org/') ? standin.handle(url, options?.headers) : { status: 200, body: { metas: [], ...cinemeta[decodeURIComponent(url).replace('https://v3-cinemeta.strem.io/', '')] } };
        return { ok: status < 400, status, headers: new Map(), text: async () => JSON.stringify(body), json: async () => body };
    };
});

const useKey = () => load('movies/key').setTmdbKey('test');
const find = (filters, rounds = 1) => {
    const { createStream, withDefaults } = load('movies/streams');
    const next = createStream(withDefaults(filters));
    return (async () => {
        const items = [];
        let batch;
        for (let round = 0; round < rounds; round++) {
            batch = await next();
            items.push(...batch.items);
            if (!batch.more) break;
        }
        return { ...batch, items, names: items.map(({ name }) => name) };
    })();
};

describe('the TMDB client', () => {
    test('asks once for the same thing and never keeps the key', async () => {
        useKey();
        const { tmdb } = { tmdb: load('movies/tmdb') };
        const [a, b] = await Promise.all([tmdb.getDetails('movie', 807), tmdb.getDetails('movie', 807)]);
        await tmdb.getDetails('movie', 807);
        expect(a).toEqual(b);
        expect(asked).toHaveLength(1);
        expect(a).toMatchObject({ name: 'Se7en', year: 1995, imdb: 'tt0114369', runtime: 127, directors: ['David Fincher'], genres: ['crime', 'mystery', 'thriller'] });
    });

    test('a refused key is noticed and the app goes on without it', async () => {
        const key = load('movies/key');
        key.setTmdbKey('wrong');
        cinemeta['catalog/movie/top.json'] = { metas: [{ id: 'tt0000001', imdb_id: 'tt0000001', name: 'From Cinemeta', year: '2001' }] };
        expect((await load('movies/ask').trending('movie'))[0].name).toBe('From Cinemeta');
        expect(key.hasTmdb()).toBe(false);
        expect(key.isTmdbKeyRefused()).toBe(true);
    });

    test('the long kind of key goes in a header, not in the address', async () => {
        load('movies/key').setTmdbKey('test'.repeat(12));
        await load('movies/tmdb').getDetails('movie', 807);
        expect(asked[0]).not.toContain('test');
    });

    test('IMDb ids both ways', async () => {
        useKey();
        const { findByImdb, getImdbId } = load('movies/tmdb');
        expect(await findByImdb('tt0903747')).toMatchObject({ kind: 'series', tmdb: 1396, imdb: 'tt0903747' });
        expect(await getImdbId('movie', 286217)).toBe('tt3659388');
        expect(await findByImdb('tt9999999')).toBeNull();
    });
});

describe('lists with a key', () => {
    beforeEach(useKey);

    test('best rated: a perfect ten from 12 people does not win', async () => {
        const { items, names } = await find({ kind: 'movie', sort: 'rating' }, 3);
        const { weightedRating } = load('movies/filters');
        const weights = items.map(({ rating, votes }) => weightedRating(rating, votes));
        expect(names).not.toContain('Tiny Miracle');
        expect(weights).toEqual([...weights].sort((a, b) => b - a));
        const best = standin.ALL.filter(({ kind, vote_count }) => kind === 'movie' && vote_count >= 200).map((item) => weightedRating(item.vote_average, item.vote_count)).sort((a, b) => b - a);
        expect(weights.slice(0, 20)).toEqual(best.slice(0, 20));
    });

    test('a narrow search asks for fewer votes instead of showing nothing', async () => {
        expect((await find({ kind: 'movie', sort: 'rating', studio: { id: 41077, name: 'A24' } })).names).toEqual(['Tiny Miracle']);
    });

    test.each(['longest', 'shortest'])('%s: in the right order, also across pages', async (sort) => {
        const { items } = await find({ kind: 'movie', sort }, 4);
        const lengths = items.map(({ runtime }) => runtime);
        expect(items.length).toBeGreaterThan(60);
        expect(lengths).toEqual([...lengths].sort((a, b) => sort === 'longest' ? b - a : a - b));
        const all = standin.ALL.filter(({ kind, vote_count }) => kind === 'movie' && vote_count >= 50).map(({ runtime }) => runtime).sort((a, b) => sort === 'longest' ? b - a : a - b);
        expect(lengths).toEqual(all.slice(0, lengths.length));
    });

    test('movies and series together stay in order and count right', async () => {
        const { items, total } = await find({ from: 1990, to: 1999 }, 5);
        expect(new Set(items.map(({ kind }) => kind)).size).toBe(2);
        const popularity = items.map((item) => item.popularity);
        expect(popularity).toEqual([...popularity].sort((a, b) => b - a));
        expect(total).toBe(standin.ALL.filter(({ release_date }) => release_date >= '1990' && release_date < '2000').length);
        expect(new Set(items.map(({ key }) => key)).size).toBe(items.length);
    });

    test('newest leaves out what is not out yet', async () => {
        const { items } = await find({ kind: 'movie', sort: 'newest' }, 2);
        const now = new Date().toISOString().slice(0, 10);
        expect(items.every(({ date }) => date <= now)).toBe(true);
    });

    test('genres a kind does not have are found by keyword', async () => {
        const { items } = await find({ kind: 'series', genres: ['horror'] });
        const horror = standin.ALL.filter(({ kind, keywords }) => kind === 'tv' && keywords.includes('horror'));
        expect(items).toHaveLength(Math.min(items.length, horror.length));
        expect(items.length).toBeGreaterThan(0);
    });

    test('people: together, without talk shows, with every other filter', async () => {
        const [pitt, norton, fincher] = [{ id: 287, name: 'Brad Pitt' }, { id: null, name: 'Edward Norton' }, { id: 7467, name: 'David Fincher' }];
        expect((await find({ cast: [pitt, norton] })).names).toEqual(['Fight Club']);
        expect((await find({ cast: [pitt], directors: [fincher], sort: 'newest' })).names).toEqual(['Fight Club', 'Se7en']);
        expect((await find({ cast: [pitt] }, 9)).names).not.toContain('Some Talk Show');
        expect((await find({ cast: [pitt], directors: [fincher], max: 130 })).names).toEqual(['Se7en']);
        expect((await find({ directors: [{ id: 9273, name: 'Amy Adams' }] })).items).toEqual([]);
    });

    test('seen or not', async () => {
        stored.set('library_recent', JSON.stringify({ uid: null, items: { tt0137523: { _id: 'tt0137523', name: 'Fight Club', type: 'movie', state: { timesWatched: 1, flaggedWatched: 1 } } } }));
        const fincher = { directors: [{ id: 7467, name: 'David Fincher' }] };
        expect(await find({ ...fincher, seen: 'no' })).toMatchObject({ names: ['Se7en'], total: 1 });
        cinemeta['meta/movie/tt0137523.json'] = { meta: { id: 'tt0137523', imdb_id: 'tt0137523', name: 'Fight Club', year: '1999', genres: ['Drama'], runtime: '139 min' } };
        expect((await find({ seen: 'yes' })).names).toEqual(['Fight Club']);
        expect((await find({ seen: 'yes', genres: ['comedy'] })).names).toEqual([]);
    });
});

describe('from words to results', () => {
    const search = async (text) => {
        const resolved = await load('movies/resolve').resolve(load('movies/parse').parse(text));
        return resolved && find(resolved.filters, 9);
    };

    beforeEach(useKey);

    test.each([
        ['90s thriller with brad pitt', 'Se7en'],
        ['90s thriller with brad pit', 'Se7en'],
        ['that movie where he\'s stuck on mars', 'The Martian'],
        ['movies like arrival', 'The Martian'],
        ['movies like arival', 'The Martian'],
        ['tarantino movies', 'Pulp Fiction'],
        ['movie with matt damon about space', 'Interstellar'],
        ['shows like breaking bad', 'Better Call Saul'],
        ['jack black comedy', 'School of Rock'],
        ['commedy with jack black', 'School of Rock'],
    ])('%s', async (text, expected) => {
        const found = await search(text);
        expect(found.names.slice(0, 3)).toContain(expected);
    });

    test('things that happen are found by keyword', async () => {
        expect((await search('the one where he lives the same day')).names).toContain('Groundhog Day');
    });

    test('a plain title is no description', async () => {
        expect(await search('the big short')).toBeNull();
    });

    test('exact titles come first, also with a year', async () => {
        const { findTitles } = load('movies/resolve');
        for (const [typed, name] of [['1917', '1917'], ['2012', '2012'], ['se7en', 'Se7en'], ['the 40-year-old virgin', 'The 40 Year Old Virgin'], ['martian', 'The Martian'], ['interstelar', 'Interstellar'], ['arival', 'Arrival']]) {
            const [first] = await findTitles(typed);
            expect(first.name).toBe(name);
        }
        expect((await findTitles('1917'))[0].score).toBe(1);
        expect((await findTitles('arrival', ['movie'], 2016))[0].name).toBe('Arrival');
    });
});

describe('without a key', () => {
    const meta = (id, name, more) => ({ id, imdb_id: id, name, year: '1995', genres: ['Thriller'], runtime: '127 min', imdbRating: '8.6', popularity: 1, poster: 'x', country: 'United States', ...more });

    test('filters and sorts what Cinemeta gives', async () => {
        cinemeta['catalog/movie/top/genre=Thriller.json'] = { metas: [
            meta('tt0000001', 'Short one', { runtime: '80 min', popularity: 3 }), meta('tt0000002', 'Long one', { runtime: '3h 10min', popularity: 2 }),
            meta('tt0000003', 'New one', { year: '2020' }), meta('tt0000004', 'French one', { country: 'France, Italy' }),
        ] };
        expect((await find({ kind: 'movie', genres: ['thriller'] })).names).toEqual(['Short one', 'Long one', 'New one', 'French one']);
        expect((await find({ kind: 'movie', genres: ['thriller'], from: 1990, to: 1999, min: 100, sort: 'longest' })).names).toEqual(['Long one', 'French one']);
        expect((await find({ kind: 'movie', genres: ['thriller'], language: 'fr' })).names).toEqual(['French one']);
        expect(asked.every((url) => !url.includes('themoviedb'))).toBe(true);
    });

    test('people and what a film is about', async () => {
        const film = meta('tt0114369', 'Se7en', { cast: ['Morgan Freeman', 'Brad Pitt'], director: ['David Fincher'] });
        const mars = meta('tt3659388', 'The Martian', { description: 'An astronaut becomes stranded on Mars.', genres: ['Sci-Fi'] });
        cinemeta['catalog/movie/top/search=Brad Pitt.json'] = { metas: [film] };
        cinemeta['meta/movie/tt0114369.json'] = { meta: film };
        cinemeta['catalog/movie/top.json'] = { metas: [mars, meta('tt0000009', 'Other', { description: 'Someone buys a hat.' })] };
        expect((await find({ kind: 'movie', cast: [{ id: null, name: 'Brad Pitt' }] })).names).toEqual(['Se7en']);
        expect((await find({ kind: 'movie', about: ['stranded', 'mars'] })).names).toEqual(['The Martian']);
    });
});

test('the address holds every filter and gives it back', () => {
    const { toSearchParams, fromSearchParams, NO_FILTERS } = load('movies/filters');
    const filters = {
        ...NO_FILTERS, kind: 'movie', genres: ['thriller', 'crime'], notGenres: ['horror'], from: 1990, to: 1999, min: 80, max: 120, rating: 7.5, language: 'ko', country: 'KR',
        cast: [{ id: 287, name: 'Brad Pitt' }, { id: null, name: 'Ana de Armas' }], directors: [{ id: 7467, name: 'David Fincher' }], people: [{ id: 1, name: 'A ~ B' }], studio: { id: 41077, name: 'A24' },
        about: ['time travel'], like: { id: 329865, name: 'Arrival: Part 1', kind: 'movie', imdb: null }, seen: 'no', sort: 'rating',
    };
    expect(fromSearchParams(new URLSearchParams(toSearchParams(filters).toString()))).toEqual(filters);
    expect(fromSearchParams(new URLSearchParams())).toEqual(NO_FILTERS);
    expect(fromSearchParams(new URLSearchParams('genre=nonsense&from=abc&rating=99&kind=x&like=y&cast=~&sort=1'))).toEqual(NO_FILTERS);
});

describe('answers and picks', () => {
    test('puts an exact title first and a person before the films about them', async () => {
        useKey();
        const { answer } = load('movies/answer');
        const year = await answer('1917');
        expect(year.exact).toBe(true);
        expect(year.titles[0].name).toBe('1917');
        const person = await answer('brad pitt');
        expect(person.person).toMatchObject({ name: 'Brad Pitt', exact: true });
        expect(person.described.items.length).toBeGreaterThan(1);
        const like = await answer('like arrival');
        expect(like.described.filters.like.name).toBe('Arrival');
        expect(like.described.parts).toEqual([expect.objectContaining({ start: 0, end: 12 })]);
        const seven = await answer('se7en');
        expect(seven.titles[0].imdb ?? seven.titles[0].tmdb).toBeTruthy();
        expect((await answer('what should i watch')).undecided).toBe(true);
        expect((await answer('dune 2021')).undecided).toBe(false);
    });

    test('reads digits that stand for letters', () => {
        const { nameScore } = load('movies/text');
        expect(nameScore('se7en', 'Seven')).toBeGreaterThanOrEqual(0.97);
        expect(nameScore('1917', '1917')).toBe(1);
    });

    test('choices next to the text narrow down titles, descriptions and people, and stand alone', async () => {
        useKey();
        const { answer } = load('movies/answer');
        const { NO_FILTERS, combine, isNarrowed } = load('movies/filters');
        const chosen = (choices) => ({ ...NO_FILTERS, ...choices });
        expect(isNarrowed(NO_FILTERS)).toBe(false);
        expect(isNarrowed(chosen({ sort: 'newest' }))).toBe(false);

        const alone = await answer('', chosen({ kind: 'movie', genres: ['scifi'], from: 2010, to: 2019, rating: 7 }));
        expect(alone.described.items.length).toBeGreaterThan(2);
        alone.described.items.forEach(({ genres, year, rating }) => {
            expect(genres).toContain('scifi');
            expect(year).toBeGreaterThanOrEqual(2010);
            expect(year).toBeLessThanOrEqual(2019);
            expect(rating).toBeGreaterThanOrEqual(7);
        });

        expect((await answer('arrival', chosen({ genres: ['scifi'] }))).titles[0].name).toBe('Arrival');
        expect((await answer('arrival', chosen({ genres: ['comedy'] }))).titles.some(({ name }) => name === 'Arrival')).toBe(false);
        // The length is nothing a search result says, so it is looked up.
        expect((await answer('arrival', chosen({ max: 120 }))).titles[0].name).toBe('Arrival');
        expect((await answer('arrival', chosen({ max: 90 }))).titles.some(({ name }) => name === 'Arrival')).toBe(false);
        // The same text without choices is another question.
        expect((await answer('arrival')).titles[0].name).toBe('Arrival');

        const both = await answer('90s thriller', chosen({ directors: [{ id: null, name: 'David Fincher' }] }));
        expect(both.described.items.map(({ name }) => name).sort()).toEqual(['Fight Club', 'Se7en']);
        const person = await answer('brad pitt', chosen({ genres: ['crime'] }));
        expect(person.described.items.length).toBeGreaterThan(0);
        person.described.items.forEach(({ genres }) => expect(genres).toContain('crime'));
        const undecided = await answer('what should i watch', chosen({ genres: ['horror'], kind: 'movie' }));
        expect(undecided.undecided).toBe(false);
        expect(undecided.described.items.length).toBeGreaterThan(0);

        expect(combine(chosen({ genres: ['drama', 'comedy'], from: 1990, to: 1999 }), chosen({ notGenres: ['comedy'], from: 2000 }))).toMatchObject({ genres: ['drama'], notGenres: ['comedy'], from: 2000, to: null });
    });

    test('choices also work on what Cinemeta finds', async () => {
        const { answer } = load('movies/answer');
        const { NO_FILTERS } = load('movies/filters');
        const brief = (id, name) => ({ id, imdb_id: id, type: 'movie', name, releaseInfo: '2016' });
        const full = (id, name, genres) => ({ ...brief(id, name), genres, year: '2016', runtime: '116 min', imdbRating: '7.9', director: ['Denis Villeneuve'], cast: ['Amy Adams'], description: 'About an alien.' });
        cinemeta['catalog/movie/top/search=arrival.json'] = { metas: [brief('tt2543164', 'Arrival'), brief('tt0000002', 'Arrival')] };
        cinemeta['meta/movie/tt2543164.json'] = { meta: full('tt2543164', 'Arrival', ['Drama', 'Sci-Fi']) };
        cinemeta['meta/movie/tt0000002.json'] = { meta: full('tt0000002', 'Arrival', ['Comedy']) };
        const ids = async (choices) => (await answer('arrival', { ...NO_FILTERS, ...choices })).titles.map(({ imdb }) => imdb);
        expect(await ids({})).toEqual(['tt2543164', 'tt0000002']);
        expect(await ids({ genres: ['scifi'], max: 120, rating: 7 })).toEqual(['tt2543164']);
        expect(await ids({ directors: [{ id: null, name: 'Somebody Else' }] })).toEqual([]);
    });

    test('picks keep to every choice, also together with a mood', async () => {
        useKey();
        const { findPicks, wishFilters } = load('movies/pick/engine');
        const { NO_FILTERS } = load('movies/filters');
        const filters = { ...NO_FILTERS, genres: ['drama'], notGenres: ['romance'], from: 1980, to: 2015, rating: 7 };
        const picks = await findPicks({ time: 'any', moods: ['tense'], company: 'alone', filters }, new Set());
        expect(picks.length).toBeGreaterThan(0);
        picks.forEach(({ title }) => {
            expect(title.genres).toContain('drama');
            expect(title.genres).not.toContain('romance');
            expect(title.genres.some((id) => ['thriller', 'crime', 'mystery'].includes(id))).toBe(true);
            expect(title.year).toBeGreaterThanOrEqual(1980);
            expect(title.year).toBeLessThanOrEqual(2015);
            expect(title.rating).toBeGreaterThanOrEqual(7);
        });
        // Few people voted for these, which must not empty the list.
        const korean = await findPicks({ time: 'any', moods: [], company: 'alone', filters: { ...NO_FILTERS, language: 'ko' } }, new Set());
        expect(korean).toHaveLength(3);
        korean.forEach(({ title }) => expect(title.language).toBe('ko'));
        const director = await findPicks({ time: 'any', moods: [], company: 'alone', filters: { ...NO_FILTERS, directors: [{ id: 7467, name: 'David Fincher' }] } }, new Set());
        expect(director.map(({ title }) => title.name).sort()).toEqual(['Fight Club', 'Se7en']);
        const long = await findPicks({ time: 'long', moods: [], company: 'together' }, new Set());
        long.forEach(({ title }) => expect(title.runtime).toBeGreaterThanOrEqual(145));
        expect(long.length).toBeGreaterThan(0);
        expect(wishFilters({ time: '90', moods: [], company: 'alone', filters })).toMatchObject({ kind: 'movie', max: 95, genres: ['drama'], seen: 'no' });
    });

    test('asking again and again brings new ones until there are no more', async () => {
        useKey();
        const { findNearest, findPicks } = load('movies/pick/engine');
        const { NO_FILTERS } = load('movies/filters');
        for (const filters of [undefined, { ...NO_FILTERS, genres: ['drama'] }]) {
            const wish = { time: 'any', moods: [], company: 'alone', filters };
            const shown = new Set();
            let rounds = 0;
            for (; rounds < 400; rounds++) {
                const { picks } = await findNearest(wish, shown, 24);
                if (picks.length === 0) break;
                picks.forEach(({ title }) => {
                    expect(shown.has(title.key)).toBe(false);
                    shown.add(title.key);
                });
            }
            expect(rounds).toBeLessThan(400);
            expect(shown.size).toBeGreaterThan(40);
            expect(await findPicks(wish, shown, 3)).toEqual([]);
        }
    }, 60000);

    test('several decades at once, also with a gap between them', async () => {
        useKey();
        const { createStream } = load('movies/streams');
        const { NO_FILTERS, combine, decadesOf, describeYears, fromDecades, fromSearchParams, toSearchParams } = load('movies/filters');
        expect(fromDecades([2020, 2010])).toEqual({ from: 2010, to: 2029, decades: [] });
        expect(decadesOf({ from: 2010, to: 2029, decades: [] })).toEqual([2010, 2020]);
        expect(describeYears(2010, 2029)).toBe('2010s and 2020s');
        const gap = { ...NO_FILTERS, ...fromDecades([2010, 1980]) };
        expect(gap.decades).toEqual([1980, 2010]);
        expect(fromSearchParams(toSearchParams(gap))).toEqual(gap);
        expect(combine({ ...NO_FILTERS, from: 1990, to: 1999 }, gap)).toMatchObject({ from: null, to: null, decades: [1980, 2010] });
        for (const sort of ['popular', 'rating', 'newest']) {
            const { items, total } = await createStream({ ...gap, kind: 'movie', sort })();
            expect(new Set(items.map(({ year }) => Math.floor(year / 10) * 10)).size).toBeGreaterThan(0);
            items.forEach(({ year }) => expect([1980, 2010]).toContain(Math.floor(year / 10) * 10));
            const one = async (decade) => (await createStream({ ...NO_FILTERS, kind: 'movie', sort, from: decade, to: decade + 9 })()).total;
            if (sort === 'popular') expect(total).toBe(await one(1980) + await one(2010));
        }
    });

    test('a mood never leaves an empty answer', async () => {
        useKey();
        const { findNearest, findPicks, fits, MOODS, rollWish } = load('movies/pick/engine');
        const { NO_FILTERS } = load('movies/filters');
        for (const { id } of MOODS) for (const time of id === 'moving' ? ['90', '120', 'long', 'any'] : ['120']) {
            for (const filters of [undefined, { ...NO_FILTERS, genres: ['horror'] }, { ...NO_FILTERS, language: 'ko' }]) {
                const { picks } = await findNearest({ time, moods: [id], company: 'alone', filters }, new Set());
                expect([id, time, filters?.genres, picks.length > 0]).toEqual([id, time, filters?.genres, true]);
            }
        }
        // Somebody who picks horror themselves gets it, also when it should be moving.
        const title = { runtime: 100, genres: ['horror', 'drama'] };
        expect(fits(title, { time: '120', moods: ['moving'], company: 'alone', filters: { ...NO_FILTERS, genres: ['horror'] } })).toBe(true);
        expect(fits(title, { time: '120', moods: ['moving'], company: 'alone' })).toBe(false);
        const many = await findPicks({ time: 'any', moods: [], company: 'alone' }, new Set(), 12);
        expect(many).toHaveLength(12);
        expect(new Set(many.map(({ title }) => title.key)).size).toBe(12);
        const before = { time: '120', moods: ['funny'], company: 'together', count: 6 };
        for (let n = 0; n < 50; n++) expect(rollWish(before)).toMatchObject({ company: 'together', count: 6, moods: [expect.not.stringMatching('funny')] });
    }, 60000);

    test('only picks what fits the wish and gives each another reason', async () => {
        useKey();
        const { findPicks, fits, reasonsFor } = load('movies/pick/engine');
        const wish = { time: '120', moods: ['tense'], company: 'alone' };
        const picks = await findPicks(wish, new Set());
        expect(picks.length).toBeGreaterThan(0);
        picks.forEach(({ title, reason }) => {
            expect(fits(title, wish)).toBe(true);
            expect(title.runtime).toBeLessThanOrEqual(125);
            expect(reason).toMatch(/\.$/);
        });
        const others = await findPicks(wish, new Set(picks.map(({ title }) => title.key)));
        expect(others.some(({ title }) => picks.some((pick) => pick.title.key === title.key))).toBe(false);
        const title = { ...picks[0].title, directors: ['Denis Villeneuve'], runtime: 121 };
        const like = { title: { ...title, name: 'Sicario' }, why: 'you gave Sicario 4.5 stars' };
        expect(reasonsFor({ title, like }, wish)[0].text).toBe('Also by Denis Villeneuve, and you gave Sicario 4.5 stars, 2 h 1 min.');
    });
});
