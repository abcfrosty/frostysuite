/* global describe, test, expect */
const load = require('./movies.load')();
const { parse, withoutPart } = load('movies/parse');

const NOW = new Date(2026, 11, 31);
const read = (text) => parse(text, NOW);
// Only what a phrase gave, in one flat object that is easy to compare.
const flat = (text) => {
    const { filters, people, like, about, rest } = read(text);
    return Object.fromEntries(Object.entries({
        ...filters,
        ...Object.fromEntries(people.map(({ role }) => [role, people.filter((other) => other.role === role).map(({ name }) => name)])),
        like,
        about: about.length > 0 ? about : null,
        rest: rest || null,
    }).filter(([, value]) => value !== null && value !== undefined));
};

describe('titles that look like something else stay titles', () => {
    test.each([
        'The 40-Year-Old Virgin', 'Se7en', 'The Truman Show', 'Short Circuit', 'The Big Short', 'Good Will Hunting', 'Best in Show', 'Gone with the Wind',
        'Interview with the Vampire', 'Stand by Me', 'Escape from New York', 'From Dusk Till Dawn', 'Before Sunrise', 'Some Like It Hot', 'Like Water for Chocolate',
        'About Time', 'About a Boy', '127 Hours', '500 Days of Summer', '10 Things I Hate About You', '2001: A Space Odyssey', 'Blade Runner 2049', 'American Beauty',
        'The Italian Job', 'It', 'Her', 'Up', 'Us', '300', 'Old Boy', 'The New Mutants', 'Love Actually', 'war of the worlds', 'under the skin', 'family guy',
        'The French Dispatch', 'The Last Five Years', 'Mystery Men', '8 Mile', 'sleeping with the enemy', 'Everything Everywhere All at Once', 'the day after tomorrow',
        'no country for old men', 'brad pitt', 'Amélie', '千と千尋の神隠し',
    ])('%s', (title) => {
        expect(flat(title)).toEqual({ rest: title });
        expect(read(title).understood).toEqual([]);
    });
});

describe('what a phrase means', () => {
    test.each([
        ['90s thriller with brad pitt', { from: 1990, to: 1999, genres: ['thriller'], cast: ['brad pitt'] }],
        ['short comedies from 2010', { max: 90, genres: ['comedy'], from: 2010, to: 2010 }],
        ['that movie where he\'s stuck on mars', { kind: 'movie', about: ['stranded', 'mars'] }],
        ['movies like arrival', { kind: 'movie', like: 'arrival' }],
        // Years that are also films: the year is offered, the film of that name comes first anyway.
        ['1917', { from: 1917, to: 1917 }],
        ['2012', { from: 2012, to: 2012 }],
        ['Scary Movie', { genres: ['horror'], kind: 'movie' }],
        ['An American in Paris', { country: 'US', about: ['paris'] }],
        ['arrival 2016', { from: 2016, to: 2016, rest: 'arrival' }],
        ['dune 2021', { from: 2021, to: 2021, rest: 'dune' }],
        ['90s thirller', { from: 1990, to: 1999, genres: ['thriller'] }],
        ['commedy with jack black', { genres: ['comedy'], cast: ['jack black'] }],
        ['tarantino movies', { kind: 'movie', rest: 'tarantino' }],
        ['nolan\'s movies', { kind: 'movie', rest: 'nolan' }],
        ['brad pitt 90s', { from: 1990, to: 1999, rest: 'brad pitt' }],
        ['korean thrillers since 2015', { language: 'ko', genres: ['thriller'], from: 2015 }],
        ['french romance under 2 hours', { language: 'fr', genres: ['romance'], max: 120 }],
        ['movies directed by christopher nolan', { kind: 'movie', director: ['christopher nolan'] }],
        ['directed by greta gerwig', { director: ['greta gerwig'] }],
        ['starring tom hanks and meg ryan', { cast: ['tom hanks', 'meg ryan'] }],
        ['drama with cate blanchett directed by todd field', { genres: ['drama'], cast: ['cate blanchett'], director: ['todd field'] }],
        ['movie with jennifer love hewitt', { kind: 'movie', cast: ['jennifer love hewitt'] }],
        ['movies from christopher nolan', { kind: 'movie', any: ['christopher nolan'] }],
        ['sci-fi from the 80s', { genres: ['scifi'], from: 1980, to: 1989 }],
        ['80s', { from: 1980, to: 1989 }],
        ['2010s and 2020s movies', { kind: 'movie', from: 2010, to: 2029, decades: [] }],
        ['80s and 2010s', { decades: [1980, 2010] }],
        ['the \'70s', { from: 1970, to: 1979 }],
        ['early 2000s romcoms', { from: 2000, to: 2004, genres: ['romance', 'comedy'] }],
        ['nineties action movies', { from: 1990, to: 1999, genres: ['action'], kind: 'movie' }],
        ['best horror movies of the 1970s', { sort: 'rating', genres: ['horror'], kind: 'movie', from: 1970, to: 1979 }],
        ['movies between 1990 and 1995', { kind: 'movie', from: 1990, to: 1995 }],
        ['thrillers before 1960', { genres: ['thriller'], to: 1959 }],
        ['horror movies rated above 7', { genres: ['horror'], kind: 'movie', rating: 7 }],
        ['comedies but not romantic', { genres: ['comedy'], notGenres: ['romance'] }],
        ['anime movies', { language: 'ja', genres: ['animation'], kind: 'movie' }],
        ['funny movies for kids', { genres: ['comedy', 'family'], kind: 'movie' }],
        ['something like parasite but funny', { genres: ['comedy'], like: 'parasite' }],
        ['movies similar to the big lebowski', { kind: 'movie', like: 'the big lebowski' }],
        ['movies like 1917', { kind: 'movie', like: '1917' }],
        ['tv shows like breaking bad', { kind: 'series', like: 'breaking bad' }],
        ['heist movies', { kind: 'movie', about: ['heist'] }],
        ['a movie about time travel', { kind: 'movie', about: ['time travel'] }],
        ['zombie comedy', { genres: ['comedy'], about: ['zombie'] }],
        ['the one where they rob a bank', { about: ['heist'] }],
        ['movies with a twist', { kind: 'movie', about: ['plot twist'] }],
        ['movies set in japan', { kind: 'movie', about: ['japan'] }],
        ['90 minute comedies', { min: 78, max: 102, genres: ['comedy'] }],
        ['movies over 3 hours', { kind: 'movie', min: 180 }],
        ['longest westerns', { sort: 'longest', genres: ['western'] }],
        ['long war movies', { min: 150, genres: ['war'], kind: 'movie' }],
        ['old westerns', { to: 1979, genres: ['western'] }],
        ['new sci-fi shows', { from: 2024, genres: ['scifi'], kind: 'series' }],
        ['the last 5 years comedies', { from: 2021, genres: ['comedy'] }],
        ['spanish horror series i haven\'t seen', { language: 'es', genres: ['horror'], kind: 'series', seen: 'no' }],
        ['good movies', { sort: 'rating', kind: 'movie' }],
        ['  THRILLER  ', { genres: ['thriller'] }],
    ])('%s', (text, expected) => {
        expect(flat(text)).toEqual(expected);
    });
});

test('nothing, spaces and signs do no harm', () => {
    ['', '   ', '?!', ',', '~', '\'', 'with', 'like', 'movies like', 'directed by', 'about', '-', '1990-', '("'].forEach((text) => expect(() => read(text)).not.toThrow());
});

test('a removed part leaves a search that still makes sense', () => {
    const drop = (text, id) => withoutPart(text, read(text).understood.find((part) => part.id.startsWith(id)));
    expect(drop('90s thriller with brad pitt', 'person')).toBe('90s thriller');
    expect(drop('90s thriller with brad pitt', 'years')).toBe('thriller with brad pitt');
    expect(drop('90s thriller with brad pitt', 'genre')).toBe('90s with brad pitt');
    expect(flat('90s with brad pitt')).toEqual({ from: 1990, to: 1999, cast: ['brad pitt'] });
});

test('a long text is read quickly', () => {
    const text = 'movies about the time when '.repeat(40);
    const from = performance.now();
    read(text);
    expect(performance.now() - from).toBeLessThan(200);
});
