export type Kind = 'movie' | 'series';

// One movie or series, whichever service it came from. What a service does not say stays null or empty.
export type Title = {
    key: string,
    kind: Kind,
    name: string,
    originalName: string | null,
    year: number | null,
    date: string | null,
    imdb: string | null,
    tmdb: number | null,
    poster: string | null,
    backdrop: string | null,
    overview: string,
    genres: string[],
    rating: number | null,
    votes: number | null,
    popularity: number,
    runtime: number | null,
    language: string | null,
    countries: string[],
    directors: string[],
    cast: string[],
    // Why it is in this list, in a few words.
    note?: string,
};

export type Person = {
    id: number,
    name: string,
    photo: string | null,
    job: string | null,
    knownFor: string[],
    popularity: number,
};

export type Named = { id: number | null, name: string };

export type Page<T> = { items: T[], page: number, pages: number, total: number };

export type CastMember = Named & { character: string, photo: string | null };

export type TitleDetails = Title & {
    tagline: string,
    castMembers: CastMember[],
    directorRefs: Named[],
    studios: Named[],
    keywords: Named[],
    recommendations: Title[],
    // YouTube id of the trailer.
    trailer: string | null,
    collection: Named | null,
};

export type Credit = Title & { jobs: string[], character: string, cameo: boolean };

export type PersonDetails = Person & {
    biography: string,
    born: string | null,
    died: string | null,
    from: string | null,
    credits: Credit[],
};
