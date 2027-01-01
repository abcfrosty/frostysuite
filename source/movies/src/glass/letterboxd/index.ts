import { lazy } from 'react';

export { default as OwnRating } from './OwnRating';
export { default as useLetterboxd, useOwnRating } from './store';
// For Settings. Needs a <React.Suspense> around it.
export const LetterboxdPanel = lazy(() => import(/* webpackChunkName: "letterboxd" */ 'stremio/glass/letterboxd/LetterboxdPanel'));
