// A stand-in for TMDB with made-up numbers, for tests and for trying the app without a key:
//   node tests/tmdb.standin.js 8093
// then set localStorage 'glass-tmdb-base' to http://127.0.0.1:8093/3 and 'glass-tmdb-key' to "test".
// The shape of the answers follows TMDB's public documentation. It has never been compared with the real service.
const http = require('http');

const KEYWORDS = ['mars', 'survival', 'stranded', 'astronaut', 'alien', 'heist', 'thief', 'zombie', 'vampire', 'time loop', 'space', 'serial killer', 'horror', 'thriller', 'biography', 'christmas', 'love', 'mafia', 'war crimes', 'time travel'];
const keywordId = (name) => 9000 + KEYWORDS.indexOf(name);
const PEOPLE = [
    [287, 'Brad Pitt', 'Acting', 30], [819, 'Edward Norton', 'Acting', 20], [1892, 'Matt Damon', 'Acting', 25], [525, 'Christopher Nolan', 'Directing', 15],
    [138, 'Quentin Tarantino', 'Directing', 20], [70851, 'Jack Black', 'Acting', 22], [7467, 'David Fincher', 'Directing', 12], [9273, 'Amy Adams', 'Acting', 14],
    [137427, 'Denis Villeneuve', 'Directing', 13], [999001, 'Bradley Pittman', 'Acting', 0.6], [578, 'Ridley Scott', 'Directing', 11], [17419, 'Bryan Cranston', 'Acting', 12],
].map(([id, name, known_for_department, popularity]) => ({ id, name, known_for_department, popularity, profile_path: `/p${id}.jpg`, adult: false }));
const person = (id) => PEOPLE.find((entry) => entry.id === id);
const STUDIOS = [{ id: 41077, name: 'A24' }, { id: 174, name: 'Warner Bros. Pictures' }, { id: 25, name: '20th Century Fox' }];

const film = (id, title, release_date, runtime, genre_ids, vote_average, vote_count, popularity, more = {}) => ({
    kind: 'movie', id, title, original_title: title, release_date, runtime, genre_ids, vote_average, vote_count, popularity, overview: '', original_language: 'en', origin_country: ['US'],
    imdb_id: `tt${String(id).padStart(7, '0')}`, keywords: [], cast: [], directors: [], studios: [174], recommend: [], ...more,
});
const show = (...args) => ({ ...film(...args), kind: 'tv' });

const REAL = [
    film(807, 'Se7en', '1995-09-22', 127, [80, 9648, 53], 8.4, 21000, 60, { imdb_id: 'tt0114369', cast: [287], directors: [7467], keywords: ['serial killer'], recommend: [550] }),
    film(550, 'Fight Club', '1999-10-15', 139, [18, 53], 8.4, 29000, 70, { imdb_id: 'tt0137523', cast: [287, 819], directors: [7467], studios: [25] }),
    film(329865, 'Arrival', '2016-11-10', 116, [18, 878, 9648], 7.6, 18000, 40, { imdb_id: 'tt2543164', cast: [9273], directors: [137427], keywords: ['alien', 'space'], recommend: [286217, 157336, 335984] }),
    film(286217, 'The Martian', '2015-09-30', 141, [18, 12, 878], 7.7, 19000, 45, { imdb_id: 'tt3659388', cast: [1892], directors: [578], keywords: ['mars', 'survival', 'stranded', 'astronaut', 'space'], studios: [25], overview: 'During a manned mission to Mars, an astronaut is presumed dead and left behind.' }),
    film(157336, 'Interstellar', '2014-11-05', 169, [12, 18, 878], 8.4, 36000, 140, { imdb_id: 'tt0816692', cast: [1892], directors: [525], keywords: ['space', 'astronaut'] }),
    film(335984, 'Blade Runner 2049', '2017-10-04', 164, [878, 18], 7.6, 14000, 50, { imdb_id: 'tt1856101', directors: [137427] }),
    film(530915, '1917', '2019-12-25', 119, [10752, 18, 28], 8.0, 12000, 35, { imdb_id: 'tt8579674', origin_country: ['GB', 'US'] }),
    film(14161, '2012', '2009-10-10', 158, [28, 12, 878], 5.8, 11000, 42, { imdb_id: 'tt1190080' }),
    film(6957, 'The 40 Year Old Virgin', '2005-08-11', 116, [35, 10749], 6.4, 6500, 20, { imdb_id: 'tt0405422' }),
    film(1571, 'School of Rock', '2003-10-03', 110, [35, 10402], 7.0, 6000, 24, { imdb_id: 'tt0332379', cast: [70851] }),
    film(680, 'Pulp Fiction', '1994-09-10', 154, [53, 80], 8.5, 28000, 80, { imdb_id: 'tt0110912', directors: [138], keywords: ['mafia'] }),
    film(137, 'Groundhog Day', '1993-02-11', 101, [10749, 14, 18, 35], 7.6, 7800, 28, { imdb_id: 'tt0107048', keywords: ['time loop'] }),
    film(900001, 'Tiny Miracle', '2020-01-01', 95, [18], 10, 12, 0.7, { studios: [41077] }),
    film(900002, 'Stuck on Venus', '2019-01-01', 92, [35], 5.1, 300, 3, { keywords: ['stranded'] }),
    show(1396, 'Breaking Bad', '2008-01-20', 47, [18, 80], 8.9, 15000, 120, { imdb_id: 'tt0903747', cast: [17419], recommend: [60059] }),
    show(60059, 'Better Call Saul', '2015-02-08', 47, [80, 18], 8.7, 5500, 60, { imdb_id: 'tt3032476' }),
];

const GENRES = { movie: [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 53, 10752, 37], tv: [10759, 16, 35, 80, 99, 18, 10751, 9648, 10764, 10765, 10768, 37] };
// Always the same numbers, so a failing test fails again.
const random = (seed) => {
    const value = Math.sin(seed * 127.1) * 43758.5453;
    return value - Math.floor(value);
};
const made = (kind, count) => Array.from({ length: count }, (_, index) => {
    const at = (salt) => random(index * 13 + salt + (kind === 'tv' ? 5000 : 0));
    const genres = GENRES[kind];
    const id = (kind === 'tv' ? 2000000 : 1000000) + index;
    const votes = Math.floor(at(5) ** 6 * 20000);
    return (kind === 'tv' ? show : film)(id, `Made up ${kind === 'tv' ? 'series' : 'film'} ${index + 1}`, `${1950 + Math.floor(at(1) * 77)}-${String(1 + Math.floor(at(2) * 12)).padStart(2, '0')}-15`,
        kind === 'tv' ? 20 + Math.floor(at(3) * 50) : 61 + Math.floor(at(3) ** 2 * 170), [...new Set([genres[Math.floor(at(4) * genres.length)], genres[Math.floor(at(6) * genres.length)]])],
        Math.round((3 + at(7) * 6) * 10) / 10, votes, Math.round(at(8) ** 5 * 30 * 1000) / 1000 + index / 1e6,
        { keywords: at(9) < 0.1 ? [KEYWORDS[Math.floor(at(10) * KEYWORDS.length)]] : [], cast: at(11) < 0.02 ? [287] : [], original_language: at(12) < 0.1 ? 'ko' : 'en', origin_country: [at(12) < 0.1 ? 'KR' : 'US'] });
});

const ALL = [...REAL, ...made('movie', 6000), ...made('tv', 1500)];
const PAGE = 20;

const brief = (item) => {
    const { id, genre_ids, overview, original_language, popularity, vote_average, vote_count, kind } = item;
    const shared = { adult: false, backdrop_path: `/b${id}.jpg`, poster_path: `/f${id}.jpg`, id, genre_ids, overview, original_language, popularity, vote_average, vote_count };
    return kind === 'movie' ?
        { ...shared, title: item.title, original_title: item.original_title, release_date: item.release_date, video: false }
        :
        { ...shared, name: item.title, original_name: item.original_title, first_air_date: item.release_date, origin_country: item.origin_country };
};
const paged = (items, page, read = brief) => ({ page, results: items.slice((page - 1) * PAGE, page * PAGE).map(read), total_pages: Math.max(1, Math.ceil(items.length / PAGE)), total_results: items.length });
const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const KNOWN = new Set(['api_key', 'page', 'sort_by', 'include_adult', 'with_genres', 'without_genres', 'with_keywords', 'with_runtime.gte', 'with_runtime.lte', 'vote_average.gte', 'vote_count.gte', 'with_original_language', 'with_origin_country', 'with_companies', 'primary_release_date.gte', 'primary_release_date.lte', 'first_air_date.gte', 'first_air_date.lte']);

const discover = (kind, search) => {
    const unknown = [...search.keys()].filter((name) => !KNOWN.has(name));
    if (unknown.length > 0) throw new Error(`TMDB has no ${unknown.join(', ')}`);
    const number = (name) => search.has(name) ? Number(search.get(name)) : null;
    const text = (name) => search.get(name) ?? '';
    const date = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
    const other = kind === 'movie' ? 'first_air_date' : 'primary_release_date';
    if (search.has(`${other}.gte`) || search.has(`${other}.lte`)) throw new Error(`${other} is not for ${kind}`);
    const has = (wanted, own) => {
        if (wanted === '') return true;
        if (wanted.includes(',') && wanted.includes('|')) throw new Error('"," and "|" together');
        const ids = wanted.split(/[,|]/).map(Number);
        return wanted.includes('|') ? ids.some((id) => own.includes(id)) : ids.every((id) => own.includes(id));
    };
    const [field, direction] = (search.get('sort_by') ?? 'popularity.desc').split('.');
    const names = { popularity: 'popularity', vote_average: 'vote_average', vote_count: 'vote_count', primary_release_date: 'release_date', first_air_date: 'release_date' };
    if (!names[field]) throw new Error(`TMDB cannot sort by ${field}`);
    const items = ALL.filter((item) => item.kind === kind
        && has(text('with_genres'), item.genre_ids)
        && !(text('without_genres') !== '' && text('without_genres').split(',').some((id) => item.genre_ids.includes(Number(id))))
        && has(text('with_keywords'), item.keywords.map(keywordId))
        && has(text('with_companies'), item.studios)
        && (number('with_runtime.gte') === null || item.runtime >= number('with_runtime.gte'))
        && (number('with_runtime.lte') === null || item.runtime <= number('with_runtime.lte'))
        && (number('vote_average.gte') === null || item.vote_average >= number('vote_average.gte'))
        && (number('vote_count.gte') === null || item.vote_count >= number('vote_count.gte'))
        && (text(`${date}.gte`) === '' || item.release_date >= text(`${date}.gte`))
        && (text(`${date}.lte`) === '' || item.release_date <= text(`${date}.lte`))
        && (text('with_original_language') === '' || item.original_language === text('with_original_language'))
        && (text('with_origin_country') === '' || item.origin_country.includes(text('with_origin_country'))));
    const key = names[field];
    items.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (direction === 'desc' ? -1 : 1));
    return paged(items, Number(search.get('page') ?? 1));
};

const details = (item) => ({
    ...brief(item), genre_ids: undefined, genres: item.genre_ids.map((id) => ({ id, name: `Genre ${id}` })), tagline: '', origin_country: item.origin_country,
    production_companies: STUDIOS.filter(({ id }) => item.studios.includes(id)), production_countries: item.origin_country.map((code) => ({ iso_3166_1: code, name: code })),
    ...(item.kind === 'movie' ? { runtime: item.runtime, imdb_id: item.imdb_id, belongs_to_collection: null } : { episode_run_time: [item.runtime], created_by: item.directors.map(person) }),
    credits: { cast: item.cast.map((id) => ({ ...person(id), character: 'Somebody' })), crew: item.directors.map((id) => ({ ...person(id), job: 'Director', department: 'Directing' })) },
    external_ids: { imdb_id: item.imdb_id },
    keywords: { [item.kind === 'movie' ? 'keywords' : 'results']: item.keywords.map((name) => ({ id: keywordId(name), name })) },
    recommendations: paged(ALL.filter(({ id, kind }) => kind === item.kind && item.recommend.includes(id)), 1),
    videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'abcdefghijk' }] },
});

const answer = (path, search) => {
    const page = Number(search.get('page') ?? 1);
    const query = plain(search.get('query') ?? '');
    const words = query.split(' ');
    const starts = (name) => words.every((word) => plain(name).split(' ').some((part) => part.startsWith(word)));
    const popular = (a, b) => b.popularity - a.popularity;
    let match;
    if (path === 'authentication') return { success: true, status_code: 1, status_message: 'Success.' };
    if ((match = path.match(/^discover\/(movie|tv)$/))) return discover(match[1], search);
    if ((match = path.match(/^trending\/(movie|tv)\/(day|week)$/))) return paged(ALL.filter(({ kind }) => kind === match[1]).sort(popular), page);
    if ((match = path.match(/^search\/(movie|tv)$/))) {
        const year = search.get('year') ?? search.get('first_air_date_year');
        return paged(ALL.filter((item) => item.kind === match[1] && starts(item.title) && (!year || item.release_date.startsWith(year))).sort(popular), page);
    }
    if (path === 'search/person') return paged(PEOPLE.filter(({ name }) => starts(name)).sort(popular), page, (entry) => ({ ...entry, known_for: [] }));
    if (path === 'search/keyword') return paged(KEYWORDS.filter((name) => starts(name)), page, (name) => ({ id: keywordId(name), name }));
    if (path === 'search/company') return paged(STUDIOS.filter(({ name }) => starts(name)), page, (entry) => ({ ...entry, logo_path: null, origin_country: 'US' }));
    if ((match = path.match(/^person\/(\d+)$/)) && person(Number(match[1]))) {
        const id = Number(match[1]);
        return {
            ...person(id), biography: 'Made up for testing.', birthday: '1963-12-18', deathday: null, place_of_birth: 'Shawnee, Oklahoma, USA',
            combined_credits: {
                cast: [...ALL.filter(({ cast }) => cast.includes(id)).map((item) => ({ ...brief(item), media_type: item.kind, character: 'Somebody', credit_id: `${item.id}c` })),
                    { ...brief(show(3000001, 'Some Talk Show', '2001-01-01', 60, [10767], 6, 200, 90)), media_type: 'tv', character: 'Self' }],
                crew: ALL.filter(({ directors }) => directors.includes(id)).map((item) => ({ ...brief(item), media_type: item.kind, job: 'Director', department: 'Directing' })),
            },
        };
    }
    if ((match = path.match(/^find\/(tt\d+)$/))) {
        const found = ALL.filter(({ imdb_id }) => imdb_id === match[1]);
        return { movie_results: found.filter(({ kind }) => kind === 'movie').map(brief), tv_results: found.filter(({ kind }) => kind === 'tv').map(brief), person_results: [], tv_episode_results: [], tv_season_results: [] };
    }
    if ((match = path.match(/^(movie|tv)\/(\d+)(?:\/(external_ids|recommendations|similar))?$/))) {
        const item = ALL.find(({ kind, id }) => kind === match[1] && id === Number(match[2]));
        if (!item) return null;
        if (match[3] === 'external_ids') return { id: item.id, imdb_id: item.imdb_id };
        if (match[3] === 'recommendations') return paged(item.recommend.map((id) => ALL.find((other) => other.kind === item.kind && other.id === id)), page);
        if (match[3] === 'similar') return paged(ALL.filter((other) => other.kind === item.kind && other.id !== item.id && other.genre_ids.some((id) => item.genre_ids.includes(id))).sort(popular).slice(0, 40), page);
        return details(item);
    }
    return null;
};

const KEY = 'test';

const handle = (url, headers = {}) => {
    const { pathname, searchParams } = new URL(url);
    if (searchParams.get('api_key') !== KEY && headers.Authorization !== `Bearer ${KEY.repeat(12)}`) {
        return { status: 401, body: { status_code: 7, status_message: 'Invalid API key: You must be granted a valid key.', success: false } };
    }
    searchParams.delete('api_key');
    const body = answer(pathname.replace(/^\/3\//, ''), searchParams);
    return body ? { status: 200, body } : { status: 404, body: { status_code: 34, status_message: 'The resource you requested could not be found.', success: false } };
};

module.exports = { handle, ALL, REAL };

if (require.main === module) {
    const port = Number(process.argv[2] ?? 8093);
    http.createServer((request, response) => {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
        if (request.method === 'OPTIONS') return response.writeHead(204, headers).end();
        let result;
        try {
            result = handle(`http://127.0.0.1:${port}${request.url}`, { Authorization: request.headers.authorization });
        } catch (error) {
            result = { status: 422, body: { status_message: error.message } };
            console.error(request.url.replace(/api_key=[^&]*/, ''), error.message);
        }
        // About as long as the real one needs.
        setTimeout(() => response.writeHead(result.status, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(result.body)), 60);
    }).listen(port, '127.0.0.1', () => console.warn(`http://127.0.0.1:${port}/3`));
}
