// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { default: MainNavBars } = require('stremio/components/MainNavBars');

const Search = React.lazy(() => import(/* webpackChunkName: "search-page" */ './Search'));

const SearchRoute = () => (
    <React.Suspense fallback={<MainNavBars route={'search'} />}>
        <Search />
    </React.Suspense>
);

module.exports = SearchRoute;
