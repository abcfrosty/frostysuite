import { lazy } from 'react';

export const TmdbKeyField = lazy(() => import(/* webpackChunkName: "tmdb" */ 'stremio/glass/movies/TmdbKey'));
export const TmdbNotice = lazy(() => import(/* webpackChunkName: "tmdb" */ 'stremio/glass/movies/TmdbNotice'));
