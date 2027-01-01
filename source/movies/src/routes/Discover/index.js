// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { Navigate, useParams } = require('react-router');
const { useSearchParams } = require('react-router-dom');
const { default: MainNavBars } = require('stremio/components/MainNavBars');
const { toBrowseHref } = require('stremio/glass/movies/filters');
const { fromCinemetaGenres } = require('stremio/glass/movies/genres');

const Browse = React.lazy(() => import(/* webpackChunkName: "browse" */ 'stremio/glass/movies/browse/Browse'));
const Catalog = React.lazy(() => import(/* webpackChunkName: "catalog" */ './Discover'));

const CINEMETA = /^https?:\/\/[a-z0-9-]*cinemeta[a-z0-9-]*\.strem\.io\//;

// Links to a genre, a year or the best rated ones, as they stand on the page of a title, mean the same thing here.
const fromCinemeta = (type, catalogId, genre) => {
    const year = /^\d{4}/.test(genre ?? '') ? Number(genre.slice(0, 4)) : null;
    return toBrowseHref({
        kind: type === 'movie' || type === 'series' ? type : 'all',
        genres: genre && year === null ? fromCinemetaGenres([genre]) : [],
        from: year,
        to: year,
        sort: catalogId === 'imdbRating' ? 'rating' : 'popular',
    }).slice(1);
};

const Discover = () => {
    const { transportUrl, type, catalogId } = useParams();
    const [searchParams] = useSearchParams();
    if (transportUrl && CINEMETA.test(transportUrl)) {
        return <Navigate to={fromCinemeta(type, catalogId, searchParams.get('genre'))} replace={true} />;
    }
    const Page = transportUrl ? Catalog : Browse;
    return (
        <React.Suspense fallback={<MainNavBars route={'discover'} />}>
            <Page />
        </React.Suspense>
    );
};

module.exports = Discover;
