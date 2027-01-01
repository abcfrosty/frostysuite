// Movie and series data for every screen: import { getTrending, ... } from 'stremio/glass/movies'.
//
// With the person's own TMDB key everything comes from TMDB, without one from Stremio's Cinemeta.
// The functions in `ask.ts` choose by themselves; the ones under `tmdb` need the key.

import * as tmdb from './tmdb';
import * as cinemeta from './cinemeta';

export { tmdb, cinemeta };
export { hasTmdb, useHasTmdb, setTmdbKey, subscribeTmdbKey } from './key';
export { MovieDataError } from './request';
export { GENRES, genreLabel } from './genres';
export { trending, recommendations, titleFromImdb, imdbIdOf, detailsHref } from './ask';
export type * from './types';
export { toBrowseHref, NO_FILTERS } from './filters';
// Opens "Pick something for me" over the current screen.
export { openPick } from './pick/store';
// For Settings, each needs a <React.Suspense> around it: the field for the key, and the notice TMDB asks for.
export { TmdbKeyField, TmdbNotice } from './panels';
