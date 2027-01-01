import { detailsHref, genreLabel } from '../movies';
import type { HomeTitle } from './kept';

const IMAGES = 'https://images.metahub.space';

const getLinks = ({ id, rating }: HomeTitle): Link[] => (
    rating ? [{ category: 'imdb', name: rating.toFixed(1), url: `https://imdb.com/title/${id}` }] : []
);

const getDeepLinks = ({ id, type }: HomeTitle): MetaItemDeepLinks => {
    const href = detailsHref(type, id);
    return { metaDetailsVideos: type === 'series' ? href : null, metaDetailsStreams: type === 'movie' ? href : null, player: null };
};

type Detail = 'type' | 'genre' | 'length';

export const toCard = (title: HomeTitle, detail: Detail) => ({
    id: title.id,
    type: title.type,
    name: title.name,
    poster: title.poster,
    posterShape: 'poster' as const,
    releaseInfo: title.year ? String(title.year) : null,
    caption: detail === 'type' ? undefined : [
        title.year,
        detail === 'length' && title.runtime ? `${title.runtime} min` : title.genres[0] ? genreLabel(title.genres[0]) : null,
    ].filter(Boolean).join(' · '),
    links: getLinks(title),
    deepLinks: getDeepLinks(title),
});

// The Spotlight shows and saves titles the way the core describes them.
export const toSpotlight = (title: HomeTitle, inLibrary: boolean): MetaItemPreviewCatalogsWithExtra => ({
    id: title.id,
    type: title.type,
    name: title.name,
    description: title.overview ?? null,
    logo: `${IMAGES}/logo/medium/${title.id}/img`,
    background: title.background ?? `${IMAGES}/background/medium/${title.id}/img`,
    poster: title.poster,
    posterShape: 'poster',
    releaseInfo: title.year ? String(title.year) : null,
    runtime: title.runtime ? `${title.runtime} min` : null,
    released: null,
    trailerStreams: [],
    links: [
        ...getLinks(title),
        ...title.genres.map((genre) => ({
            category: 'Genres',
            name: genreLabel(genre),
            url: 'stremio:///discover',
        })),
    ],
    behaviorHints: { defaultVideoId: title.type === 'movie' ? title.id : null, featuredVideoId: null, hasScheduledVideos: false },
    inLibrary,
    watched: false,
    deepLinks: getDeepLinks(title),
});
