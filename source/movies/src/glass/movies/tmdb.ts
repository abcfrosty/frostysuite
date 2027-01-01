import { fromTmdbGenres } from './genres';
import { askTmdb, KEEP, type Params, type Wanted } from './request';
import type { Credit, Kind, Named, Page, Person, PersonDetails, Title, TitleDetails } from './types';

// Typed calls to TMDB (version 3 of its API). They reject with a MovieDataError; without a key every one does.

const IMAGES = 'https://image.tmdb.org/t/p/';

export const imageUrl = (path: string | null | undefined, size: string) => path ? `${IMAGES}${size}${path}` : null;

const PATH: Record<Kind, string> = { movie: 'movie', series: 'tv' };

const yearOf = (date: string | null | undefined) => Number(date?.slice(0, 4)) || null;

export const toTitle = (raw: any, kind: Kind): Title => {
    const date = raw.release_date || raw.first_air_date || null;
    const name = raw.title ?? raw.name ?? '';
    const original = raw.original_title ?? raw.original_name ?? null;
    return {
        key: `${kind}:${raw.id}`,
        kind,
        name,
        originalName: original !== name ? original : null,
        year: yearOf(date),
        date,
        imdb: raw.imdb_id ?? raw.external_ids?.imdb_id ?? null,
        tmdb: raw.id,
        poster: imageUrl(raw.poster_path, 'w342'),
        backdrop: imageUrl(raw.backdrop_path, 'w1280'),
        overview: raw.overview ?? '',
        genres: fromTmdbGenres(kind, raw.genre_ids ?? raw.genres?.map(({ id }: { id: number }) => id) ?? []),
        rating: raw.vote_count > 0 ? raw.vote_average : null,
        votes: raw.vote_count ?? null,
        popularity: raw.popularity ?? 0,
        runtime: raw.runtime ?? raw.episode_run_time?.[0] ?? null,
        language: raw.original_language ?? null,
        countries: raw.origin_country ?? raw.production_countries?.map((country: any) => country.iso_3166_1) ?? [],
        directors: [],
        cast: [],
    };
};

const toPerson = (raw: any): Person => ({
    id: raw.id,
    name: raw.name ?? '',
    photo: imageUrl(raw.profile_path, 'w185'),
    job: raw.known_for_department ?? null,
    knownFor: (raw.known_for ?? []).map((title: any) => title.title ?? title.name).filter(Boolean),
    popularity: raw.popularity ?? 0,
});

const toNamed = ({ id, name }: any): Named => ({ id, name });

// TMDB answers no further than page 500.
const MAX_PAGES = 500;

const toPage = <T>(raw: any, read: (item: any) => T): Page<T> => ({
    items: (raw.results ?? []).map(read),
    page: raw.page ?? 1,
    pages: Math.min(raw.total_pages ?? 1, MAX_PAGES),
    total: raw.total_results ?? 0,
});

export const discover = async (kind: Kind, params: Params, page = 1): Promise<Page<Title>> => (
    toPage(await askTmdb(`discover/${PATH[kind]}`, { include_adult: false, ...params, page }, KEEP.day), (item) => toTitle(item, kind))
);

export const searchTitles = async (kind: Kind, query: string, options: { year?: number | null, page?: number, wanted?: Wanted } = {}): Promise<Page<Title>> => (
    toPage(await askTmdb(`search/${PATH[kind]}`, {
        query,
        include_adult: false,
        page: options.page ?? 1,
        [kind === 'movie' ? 'year' : 'first_air_date_year']: options.year,
    }, KEEP.day, options.wanted), (item) => toTitle(item, kind))
);

export const searchPeople = async (query: string): Promise<Person[]> => (
    toPage(await askTmdb('search/person', { query, include_adult: false, page: 1 }, KEEP.day), toPerson).items
);

export const searchKeywords = async (query: string): Promise<Named[]> => (
    toPage(await askTmdb('search/keyword', { query, page: 1 }, KEEP.longest), toNamed).items
);

export const searchStudios = async (query: string): Promise<Named[]> => (
    toPage(await askTmdb('search/company', { query, page: 1 }, KEEP.longest), toNamed).items
);

export const getTrending = async (kind: Kind, span: 'day' | 'week' = 'week', page = 1): Promise<Page<Title>> => (
    toPage(await askTmdb(`trending/${PATH[kind]}/${span}`, { page }, KEEP.short), (item) => toTitle(item, kind))
);

export const getRecommendations = async (kind: Kind, id: number, page = 1): Promise<Page<Title>> => (
    toPage(await askTmdb(`${PATH[kind]}/${id}/recommendations`, { page }, KEEP.long), (item) => toTitle(item, kind))
);

export const getSimilar = async (kind: Kind, id: number, page = 1): Promise<Page<Title>> => (
    toPage(await askTmdb(`${PATH[kind]}/${id}/similar`, { page }, KEEP.long), (item) => toTitle(item, kind))
);

export const getDetails = async (kind: Kind, id: number): Promise<TitleDetails> => {
    const raw = await askTmdb<any>(`${PATH[kind]}/${id}`, { append_to_response: 'credits,external_ids,keywords,recommendations,videos' }, KEEP.long);
    const cast = raw.credits?.cast ?? [];
    const directorRefs: Named[] = kind === 'movie' ?
        (raw.credits?.crew ?? []).filter(({ job }: any) => job === 'Director').map(toNamed)
        :
        (raw.created_by ?? []).map(toNamed);
    const videos = (raw.videos?.results ?? []).filter(({ site }: any) => site === 'YouTube');
    return {
        ...toTitle(raw, kind),
        tagline: raw.tagline ?? '',
        cast: cast.slice(0, 10).map(({ name }: any) => name),
        castMembers: cast.slice(0, 20).map((member: any) => ({
            id: member.id,
            name: member.name,
            character: member.character ?? '',
            photo: imageUrl(member.profile_path, 'w185'),
        })),
        directors: directorRefs.map(({ name }) => name),
        directorRefs,
        studios: (raw.production_companies ?? []).map(toNamed),
        keywords: (raw.keywords?.keywords ?? raw.keywords?.results ?? []).map(toNamed),
        recommendations: (raw.recommendations?.results ?? []).map((item: any) => toTitle(item, kind)),
        trailer: (videos.find(({ type }: any) => type === 'Trailer') ?? videos[0])?.key ?? null,
        collection: raw.belongs_to_collection ? toNamed(raw.belongs_to_collection) : null,
    };
};

const SELF = /^(self|himself|herself|themselves)\b/i;
const NEWS = 10763;
const TALK = 10767;

const toCredits = (raw: any): Credit[] => {
    const credits = new Map<string, Credit>();
    const add = (item: any, job: string, character: string) => {
        if (item.adult) return;
        const kind: Kind = item.media_type === 'tv' ? 'series' : 'movie';
        const known = credits.get(`${kind}:${item.id}`);
        if (known) {
            if (!known.jobs.includes(job)) known.jobs.push(job);
            return;
        }
        const show = (item.genre_ids ?? []).some((id: number) => id === NEWS || id === TALK);
        credits.set(`${kind}:${item.id}`, { ...toTitle(item, kind), jobs: [job], character, cameo: job === 'Actor' && (show || SELF.test(character)) });
    };
    (raw?.cast ?? []).forEach((item: any) => add(item, 'Actor', item.character ?? ''));
    (raw?.crew ?? []).forEach((item: any) => add(item, item.job ?? '', ''));
    return [...credits.values()];
};

export const getPerson = async (id: number): Promise<PersonDetails> => {
    const raw = await askTmdb<any>(`person/${id}`, { append_to_response: 'combined_credits' }, KEEP.long);
    return {
        ...toPerson(raw),
        photo: imageUrl(raw.profile_path, 'h632'),
        biography: raw.biography ?? '',
        born: raw.birthday ?? null,
        died: raw.deathday ?? null,
        from: raw.place_of_birth ?? null,
        credits: toCredits(raw.combined_credits),
    };
};

export const getImdbId = async (kind: Kind, id: number): Promise<string | null> => (
    (await askTmdb<any>(`${PATH[kind]}/${id}/external_ids`, {}, KEEP.longest)).imdb_id || null
);

export const findByImdb = async (imdb: string): Promise<Title | null> => {
    const raw = await askTmdb<any>(`find/${imdb}`, { external_source: 'imdb_id' }, KEEP.longest);
    const title = raw.movie_results?.[0] ? toTitle(raw.movie_results[0], 'movie') : raw.tv_results?.[0] ? toTitle(raw.tv_results[0], 'series') : null;
    return title && { ...title, imdb };
};
