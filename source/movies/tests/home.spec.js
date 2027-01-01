/* global describe, test, expect */
// Everything in here is made up: the films people "watched", the diary and the export.
const { deflateRawSync } = require('zlib');
const load = require('./movies.load')();
const { default: readCsv } = load('letterboxd/csv');
const { default: readExport, countFilms } = load('letterboxd/readExport');
const { mergeFilms, filmKey } = load('letterboxd/films');
const { addToLog } = load('stats/log');
const { default: collectYear, getYears } = load('stats/collect');
const { default: summarize } = load('stats/summary');
const { formatTime, listNames } = load('stats/format');
const { withoutRepeats, sortRows } = load('home/rows');

const toBuffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

const makeZip = (files) => {
    const locals = [];
    const central = [];
    let offset = 0;
    files.forEach(([path, text, { stored = false, flags = 0 } = {}]) => {
        const name = Buffer.from(path);
        const packed = stored ? Buffer.from(text) : deflateRawSync(Buffer.from(text));
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(name.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(flags, 8);
        entry.writeUInt16LE(stored ? 0 : 8, 10);
        entry.writeUInt32LE(packed.length, 20);
        entry.writeUInt16LE(name.length, 28);
        entry.writeUInt32LE(offset, 42);
        locals.push(local, name, packed);
        central.push(entry, name);
        offset += 30 + name.length + packed.length;
    });
    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, directory, end]);
};

const WATCHLIST = '\uFEFFDate,Name,Year,Letterboxd URI\r\n2026-03-01,"Me, Myself & ""Irene""",2000,x\r\n2026-04-02,千と千尋の神隠し,2001,x\r\n2026-04-03,Suspiria,1977,x\r\n2026-04-03,Suspiria,2018,x\r\n2026-04-04,Watched Already,2020,x\r\n';
const RATINGS = 'Date,Name,Year,Letterboxd URI,Rating\n2026-05-01,Suspiria,1977,x,4.5\n2026-05-02,Watched Already,2020,x,3\n2026-05-02,Odd Rating,2020,x,9\n';
const DIARY = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-06-02,Suspiria,1977,x,5,,"a, b",2026-06-01\n2026-07-02,Suspiria,1977,x,,Yes,,2026-07-01\n2025-01-01,Old One,1950,x,4,,,2024-12-31\n';

describe('the export of Letterboxd', () => {
    test('fields with commas, quotes and line breaks', () => {
        expect(readCsv('Name,Review\n"A ""b"", c","two\r\nlines"\n\nLast,')).toEqual([{ name: 'A "b", c', review: 'two\r\nlines' }, { name: 'Last', review: '' }]);
    });

    test('a zip, with only the files that matter', async () => {
        const zip = makeZip([
            ['profile.csv', 'secret'], ['watchlist.csv', WATCHLIST], ['ratings.csv', RATINGS, { stored: true }], ['diary.csv', DIARY],
            ['deleted/diary.csv', DIARY.replace(/Suspiria/g, 'Deleted')], ['likes/films.csv', 'Date,Name,Year,Letterboxd URI\n2026-01-01,Suspiria,1977,x\n'], ['lists/watchlist.csv', 'nonsense'],
        ]);
        const { films, parts } = await readExport([{ name: 'letterboxd-made-up.zip', buffer: toBuffer(zip) }]);
        const find = (name, year) => films.find((film) => film.name === name && film.year === year);
        expect(parts.sort()).toEqual(['diary', 'likes', 'ratings', 'watchlist']);
        expect(find('Me, Myself & "Irene"', 2000).listedOn).toBe('2026-03-01');
        expect(find('千と千尋の神隠し', 2001)).toBeTruthy();
        expect(find('Suspiria', 1977)).toMatchObject({ rating: 5, watchedOn: ['2026-06-01', '2026-07-01'], liked: true });
        expect(find('Suspiria', 2018).rating).toBeUndefined();
        expect(find('Odd Rating', 2020).rating).toBeUndefined();
        expect(films.some(({ name }) => name === 'Deleted')).toBe(false);
        expect(countFilms(films)).toEqual({ watchlist: 3, ratings: 3, watched: 4 });
    });

    test('a file downloaded twice, and files that are something else', async () => {
        const file = (name, text) => ({ name, buffer: toBuffer(Buffer.from(text)) });
        expect((await readExport([file('ratings (1).csv', RATINGS)])).films).toHaveLength(3);
        await expect(readExport([file('bank.csv', 'a,b\n1,2')])).rejects.toThrow('nothing from Letterboxd');
        await expect(readExport([file('ratings.csv', 'a,b\n1,2')])).rejects.toThrow('does not look like');
        const zip = makeZip([['ratings.csv', RATINGS]]);
        await expect(readExport([{ name: 'a.zip', buffer: toBuffer(zip.subarray(0, zip.length - 30)) }])).rejects.toThrow('not complete');
        await expect(readExport([{ name: 'a.zip', buffer: toBuffer(makeZip([['ratings.csv', RATINGS, { flags: 1 }]])) }])).rejects.toThrow('can\'t be read');
    });

    test('names in other signs stay apart', () => {
        expect(filmKey({ name: '千と千尋の神隠し', year: 2001 })).not.toBe(filmKey({ name: 'もののけ姫', year: 2001 }));
        expect(filmKey({ name: '!!!', year: 2001 })).not.toBe(filmKey({ name: '???', year: 2001 }));
        expect(mergeFilms([{ name: 'Amélie', year: 2001, rating: 4 }], [{ name: 'Amelie', year: 2001, tmdb: 194 }])).toEqual([{ name: 'Amélie', year: 2001, rating: 4, tmdb: 194 }]);
    });
});

const MINUTE = 60000;
const item = (_id, type, { begun = '2026-02-01T12:00:00Z', last = begun, minutes = 0, times = 0, length = 100, name = _id }) => ({
    _id, type, name, _ctime: begun, poster: null,
    state: { lastWatched: last, overallTimeWatched: minutes * MINUTE, timeWatched: 0, timesWatched: times, flaggedWatched: 0, duration: length * MINUTE },
});

describe('the year', () => {
    test('the log writes down what was added since the last look', () => {
        const first = addToLog(null, [item('tt1', 'series', { minutes: 500, times: 10 })], '2026-03-01');
        expect(first.days).toEqual({});
        const second = addToLog(first, [item('tt1', 'series', { last: '2026-03-02T12:00:00', minutes: 545, times: 11 }), item('tt2', 'movie', { begun: '2026-03-02T12:00:00', minutes: 90, times: 1 })], '2026-03-02');
        expect(second.days).toEqual({ '2026-03-02': { tt1: [45 * MINUTE, 1], tt2: [90 * MINUTE, 1] } });
        expect(addToLog(second, [item('tt1', 'series', { last: '2026-03-02T12:00:00', minutes: 545, times: 11 })], '2026-03-03').days).toEqual(second.days);
    });

    test('only counts what surely belongs to it', () => {
        const library = [
            item('tt1', 'movie', { minutes: 95, times: 1 }),
            item('tt2', 'series', { minutes: 400, times: 9 }),
            item('tt3', 'series', { begun: '2024-01-01T12:00:00Z', last: '2026-05-05T12:00:00Z', minutes: 4000, times: 90 }),
            item('tt4', 'movie', { begun: '2024-01-01T12:00:00Z', last: '2026-05-06T12:00:00Z', minutes: 300, times: 3 }),
            item('tt5', 'movie', { begun: '2024-01-01T12:00:00Z', minutes: 100, times: 1 }),
            item('tt6', 'channel', { minutes: 100, times: 1 }),
        ];
        const data = collectYear(library, null, [], 2026);
        const summary = summarize(data, new Map());
        expect(data.older).toBe(1);
        expect(summary).toMatchObject({ films: 2, episodes: 9, shows: 1, minutes: 95 + 400 + 100 });
        expect(getYears(library, [], 2026)).toEqual([2026, 2024]);
    });

    test('Letterboxd and the library are one film, with facts and the longest day', () => {
        const library = [item('tt1', 'movie', { minutes: 95, times: 1, name: 'Suspiria' })];
        const films = [
            { name: 'Suspiria', year: 1977, rating: 4.5, watched: true, watchedOn: ['2026-02-01'] },
            { name: 'Suspiria', year: 2018, rating: 2, watched: true, watchedOn: ['2026-02-01'] },
            { name: 'Undated', year: 2018, watched: true },
        ];
        const data = collectYear(library, null, films, 2026);
        expect(data.titles).toHaveLength(2);
        expect(data.undated).toBe(1);
        const facts = new Map(data.titles.map(({ key }, index) => [key, { id: `tt${index}`, genres: ['Horror'], directors: ['Somebody'], cast: [], runtime: 150, poster: null }]));
        const summary = summarize(data, facts);
        expect(summary).toMatchObject({ films: 2, minutes: 95 + 150, longest: { day: '2026-02-01', minutes: 245 }, genres: [{ name: 'Horror', count: 2 }], people: [{ name: 'Somebody', count: 2, job: 'director' }] });
        expect(summary.best.map(({ year }) => year)).toEqual([1977]);
    });

    test('words', () => {
        expect([1, 45, 60, 119.6, 125, 599.7, 12840].map(formatTime)).toEqual(['1 minute', '45 minutes', '1 hour', '2 hours', '2 h 5 min', '10 hours', '214 hours']);
        expect([['a'], ['a', 'b'], ['a', 'b', 'c', 'd']].map((names) => listNames(names))).toEqual(['a', 'a and b', 'a, b, c and 1 more']);
    });
});

test('rows: no title twice, and new rows keep their place', () => {
    const list = (...ids) => ids.map((id) => ({ id }));
    expect(withoutRepeats([list('a', 'b'), list('b', 'c', 'd')], ['d'])).toEqual([list('a', 'b'), list('c')]);
    const names = (order) => sortRows(list('one', 'two', 'three', 'new'), order).map(({ id }) => id);
    expect(names([])).toEqual(['one', 'two', 'three', 'new']);
    expect(names(['three', 'one', 'gone', 'two'])).toEqual(['three', 'new', 'one', 'two']);
});

describe('titles put on the watchlist again', () => {
    test('stay out of what is being watched until they are played on', () => {
        const stored = new Map();
        const before = globalThis.localStorage;
        globalThis.localStorage = { getItem: (name) => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, value), removeItem: (name) => stored.delete(name) };
        try {
            const { addToLibrary, getShelvedCheck } = load('home/shelved');
            const item = (id, removed, temp, timeOffset) => [id, { _id: id, name: id, type: 'movie', removed, temp, state: { timeOffset, duration: 6000 } }];
            stored.set('library', JSON.stringify({ uid: null, items: Object.fromEntries([item('left', true, false, 1500), item('watching', true, true, 1500), item('new', true, false, 0), item('kept', false, false, 900)]) }));
            const sent = [];
            const core = { transport: { dispatch: (action) => sent.push(action.args) } };
            ['left', 'watching', 'new', 'kept', 'unknown'].forEach((id) => addToLibrary(core, { id }));
            expect(sent.map(({ action, args }) => [action, args.id])).toEqual(['left', 'watching', 'new', 'kept', 'unknown'].map((id) => ['AddToLibrary', id]));
            const isShelved = getShelvedCheck();
            expect(isShelved({ _id: 'left', progress: 25 })).toBe(true);
            expect(isShelved({ _id: 'left', progress: 25.1 })).toBe(false);
            ['watching', 'new', 'kept', 'unknown'].forEach((id) => expect(isShelved({ _id: id, progress: 25 })).toBe(false));
        } finally {
            globalThis.localStorage = before;
        }
    });

    test('and the ones already stuck there are taken out once', () => {
        const stored = new Map();
        const before = globalThis.localStorage;
        globalThis.localStorage = { getItem: (name) => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, value), removeItem: (name) => stored.delete(name) };
        try {
            const { getShelvedCheck } = load('home/shelved');
            const { setPersonId } = load('home/library');
            const watched = '2026-12-20T20:00:00.000Z';
            const item = (id, changed, timeOffset, more = {}) => [id, { _id: id, name: id, type: 'movie', removed: false, temp: false, _mtime: changed, ...more, state: { timeOffset, duration: 6000000, lastWatched: watched } }];
            const keep = (uid, items) => stored.set('library', JSON.stringify({ uid, items: Object.fromEntries(items) }));
            const stuck = (ids) => {
                const isShelved = getShelvedCheck();
                const { items } = JSON.parse(stored.get('library'));
                return ids.filter((id) => isShelved({ _id: id, progress: items[id].state.timeOffset / 6000000 * 100 }));
            };
            const all = ['again', 'moment', 'watching', 'unkept', 'series'];
            const items = [
                item('again', '2026-12-31T18:00:00.000Z', 1500000),
                item('moment', '2026-12-20T20:00:00.100Z', 60000),
                item('watching', '2026-12-20T20:00:04.000Z', 1500000),
                item('unkept', '2026-12-31T18:00:00.000Z', 1500000, { removed: true, temp: true }),
                item('series', '2026-12-31T18:00:00.000Z', 1500000, { type: 'series' }),
            ];
            // Nothing there yet: that does not count as looked through.
            keep(null, []);
            getShelvedCheck();
            expect(stored.has('glass-shelved-swept')).toBe(false);
            keep(null, items);
            expect(stuck(all)).toEqual(['again', 'moment']);
            // Only once: a title that gets such dates later is left alone.
            keep(null, [...items, item('later', '2026-12-31T18:00:00.000Z', 1500000)]);
            expect(stuck([...all, 'later'])).toEqual(['again', 'moment']);
            // Somebody else has a library of their own.
            setPersonId('other');
            keep('other', [item('again', '2026-12-31T18:00:00.000Z', 1500000), item('watching', watched, 1500000)]);
            expect(stuck(['again', 'watching'])).toEqual(['again']);
            expect(JSON.parse(stored.get('glass-shelved-swept'))).toEqual(['guest', 'other']);
        } finally {
            globalThis.localStorage = before;
        }
    });
});
