import React from 'react';

const YearPage = React.lazy(() => import(/* webpackChunkName: "year" */ 'stremio/glass/stats/YearPage'));

// For the router: the page itself is only loaded when somebody opens it.
const YearRoute = () => (
    <React.Suspense fallback={null}>
        <YearPage />
    </React.Suspense>
);

export default YearRoute;
