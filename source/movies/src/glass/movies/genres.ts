import type { Kind } from './types';

type Genre = {
    id: string,
    label: string,
    // TMDB's numbers. A genre it does not have for one of the two is found through a keyword instead.
    movie?: number,
    series?: number,
    keyword?: string,
    cinemeta?: string,
};

export const GENRES: Genre[] = [
    { id: 'action', label: 'Action', movie: 28, series: 10759, cinemeta: 'Action' },
    { id: 'adventure', label: 'Adventure', movie: 12, series: 10759, cinemeta: 'Adventure' },
    { id: 'animation', label: 'Animation', movie: 16, series: 16, cinemeta: 'Animation' },
    { id: 'biography', label: 'Biography', keyword: 'biography', cinemeta: 'Biography' },
    { id: 'comedy', label: 'Comedy', movie: 35, series: 35, cinemeta: 'Comedy' },
    { id: 'crime', label: 'Crime', movie: 80, series: 80, cinemeta: 'Crime' },
    { id: 'documentary', label: 'Documentary', movie: 99, series: 99, cinemeta: 'Documentary' },
    { id: 'drama', label: 'Drama', movie: 18, series: 18, cinemeta: 'Drama' },
    { id: 'family', label: 'Family', movie: 10751, series: 10751, cinemeta: 'Family' },
    { id: 'fantasy', label: 'Fantasy', movie: 14, series: 10765, cinemeta: 'Fantasy' },
    { id: 'history', label: 'History', movie: 36, keyword: 'history', cinemeta: 'History' },
    { id: 'horror', label: 'Horror', movie: 27, keyword: 'horror', cinemeta: 'Horror' },
    { id: 'music', label: 'Music', movie: 10402, keyword: 'musical' },
    { id: 'mystery', label: 'Mystery', movie: 9648, series: 9648, cinemeta: 'Mystery' },
    { id: 'romance', label: 'Romance', movie: 10749, keyword: 'romance', cinemeta: 'Romance' },
    { id: 'scifi', label: 'Science fiction', movie: 878, series: 10765, cinemeta: 'Sci-Fi' },
    { id: 'sport', label: 'Sport', keyword: 'sports', cinemeta: 'Sport' },
    { id: 'thriller', label: 'Thriller', movie: 53, keyword: 'thriller', cinemeta: 'Thriller' },
    { id: 'war', label: 'War', movie: 10752, series: 10768, cinemeta: 'War' },
    { id: 'western', label: 'Western', movie: 37, series: 37, cinemeta: 'Western' },
    { id: 'reality', label: 'Reality', series: 10764, cinemeta: 'Reality-TV' },
];

const byId = new Map(GENRES.map((genre) => [genre.id, genre]));

export const getGenre = (id: string) => byId.get(id);

export const genreLabel = (id: string) => byId.get(id)?.label ?? id;

export const fromTmdbGenres = (kind: Kind, ids: number[]) => (
    GENRES.filter((genre) => genre[kind] !== undefined && ids.includes(genre[kind])).map(({ id }) => id)
);

export const fromCinemetaGenres = (names: string[]) => names
    .map((name) => name === 'Musical' || name === 'Music' ? 'music' : GENRES.find(({ cinemeta }) => cinemeta === name)?.id)
    .filter((id): id is string => id !== undefined);
