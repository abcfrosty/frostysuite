import { mergeFilms, toDay, toRating, toYear } from './films';
import type { Film } from './films';

// The public feed of somebody's diary: about the last fifty films, with stars and the TMDB number.
const readFeed = (xml: string): Film[] => {
    const page = new DOMParser().parseFromString(xml, 'text/xml');
    if (page.querySelector('parsererror') || !page.querySelector('rss, channel')) {
        throw new Error('Letterboxd answered with something that is not a diary.');
    }
    const films = Array.from(page.getElementsByTagName('item')).flatMap((item): Film[] => {
        const read = (name: string) => item.getElementsByTagName(name)[0]?.textContent?.trim() || undefined;
        const name = read('letterboxd:filmTitle');
        // Lists are in the feed too, they have no film.
        if (!name) return [];
        const watchedOn = toDay(read('letterboxd:watchedDate'));
        return [{
            name,
            year: toYear(read('letterboxd:filmYear')),
            tmdb: Number(read('tmdb:movieId')) || undefined,
            rating: toRating(read('letterboxd:memberRating')),
            ratedOn: watchedOn,
            watched: true,
            watchedOn: watchedOn ? [watchedOn] : undefined,
            liked: read('letterboxd:memberLike') === 'Yes' || undefined,
        }];
    });
    // The newest entry comes first, and the last one merged wins.
    return mergeFilms(films.reverse());
};

export default readFeed;
