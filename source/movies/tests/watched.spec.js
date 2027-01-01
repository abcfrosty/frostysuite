/* global describe, test, expect */
const load = require('./movies.load')();
const { getWatched, formatWatched, hrefOf } = load('watched');

const item = (_id, state, rest = {}) => ({ _id, type: 'movie', name: _id, state: { timesWatched: 0, ...state }, ...rest });

describe('the watched tab', () => {
    test('has everything that was finished, also what is not on the watchlist, the newest first', () => {
        const library = [
            item('only kept', {}),
            item('stopped halfway', { timeOffset: 5000, overallTimeWatched: 5000 }),
            item('old', { timesWatched: 1, lastWatched: '2026-03-01T12:00:00Z' }),
            item('never kept', { timesWatched: 1, lastWatched: '2026-12-30T12:00:00Z' }, { removed: true, temp: true }),
            item('taken off', { timesWatched: 2, lastWatched: '2026-11-01T12:00:00Z' }, { removed: true }),
            item('show', { timesWatched: 3, lastWatched: '2026-12-31T12:00:00Z' }, { type: 'series' }),
            item('no day', { timesWatched: 1 }),
        ];
        expect(getWatched(library).map(({ _id }) => _id)).toEqual(['show', 'never kept', 'taken off', 'old', 'no day']);
    });

    test('lets go of what was marked as not watched', () => {
        // The count goes back to nothing, how long it ran stays.
        expect(getWatched([item('tt1', { flaggedWatched: 1, timeWatched: 90, duration: 100, lastWatched: '2026-12-30T12:00:00Z' })])).toEqual([]);
    });

    test('says the day in words', () => {
        const now = new Date(2027, 0, 1, 2, 30);
        expect(formatWatched(new Date(2027, 0, 1, 0, 10).toISOString(), now)).toBe('Today');
        expect(formatWatched(new Date(2026, 11, 31, 23, 50).toISOString(), now)).toBe('Yesterday');
        expect(formatWatched(new Date(2026, 11, 18, 12).toISOString(), now)).toBe('Dec 18');
        expect(formatWatched(new Date(2026, 1, 3, 12).toISOString(), now)).toBe('Feb 3, 2026');
        expect(formatWatched(new Date(2027, 2, 15, 12).toISOString(), new Date(2027, 2, 20))).toBe('Mar 15');
        expect(formatWatched(null, now)).toBe('');
        expect(formatWatched('nonsense', now)).toBe('');
    });

    test('opens the right page', () => {
        expect(hrefOf({ _id: 'tt1', type: 'movie' })).toBe('#/metadetails/movie/tt1/tt1');
        expect(hrefOf({ _id: 'kitsu:1', type: 'series' })).toBe('#/metadetails/series/kitsu%3A1');
    });
});
