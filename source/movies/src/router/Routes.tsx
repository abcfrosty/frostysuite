// Copyright (C) 2017-2025 Smart code 203358507

import React from 'react';
import { Routes as RRoutes, Route as RRoute, useLocation, useNavigate, matchPath, NavigationType, UNSAFE_LocationContext as LocationContext } from 'react-router';
import type { Location } from 'react-router';
import { deepEqual } from 'fast-equals';
import { useProfile } from 'stremio/common';
import { RouteFocusedProvider } from 'stremio/common/useRouteFocused';
import routerPaths from './routerPaths';
import Route from './Route';

type RouterPath = typeof routerPaths[number];
type CachedView = {
    key: string,
    location: Location,
    route: RouterPath,
};

const VIEW_COUNT = Math.max(...routerPaths.map((route) => route.view)) + 1;

const getRouteForLocation = (location: Location) => {
    return routerPaths.find((route) => matchPath({ path: route.path, end: true }, location.pathname));
};

const isSamePlace = (a: Location, b: Location) => (
    a.pathname === b.pathname && a.search === b.search && a.hash === b.hash && deepEqual(a.state, b.state)
);

const getNextViews = (currentViews: (CachedView | null)[], location: Location) => {
    const route = getRouteForLocation(location);
    if (!route) {
        return currentViews;
    }

    return Array.from({ length: VIEW_COUNT }, (_, index) => {
        if (index < route.view) {
            return currentViews[index] || null;
        }

        if (index === route.view) {
            const key = `${route.view}:${route.path}`;
            const current = currentViews[index];
            if (current?.key === key && isSamePlace(current.location, location)) return current;
            return {
                key,
                location,
                route,
            };
        }

        return null;
    });
};

// Every link and card reads the location. Each screen gets its own, which only changes when that
// screen is opened somewhere else, so a switch no longer re-renders the screens underneath.
const View = React.memo(({ view }: { view: CachedView }) => {
    const context = React.useMemo(() => ({ location: view.location, navigationType: NavigationType.Pop }), [view]);
    return (
        <LocationContext.Provider value={context}>
            <RRoutes location={view.location}>
                <RRoute path={view.route.path} element={<Route component={view.route.element} />} />
            </RRoutes>
        </LocationContext.Provider>
    );
});

View.displayName = 'View';

const Routes = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const profile = useProfile();
    const previousAuthRef = React.useRef(profile.auth);
    const [views, setViews] = React.useState<(CachedView | null)[]>(() => getNextViews([], location));

    /**
     * Replaced onRouteChange with following useEffect:
     */
    React.useEffect(() => {
        // Handle redirect if user logs out
        if (previousAuthRef.current !== null && profile.auth === null) {
            previousAuthRef.current = profile.auth;
            navigate('/intro', { replace: true });
        }

        // Handle redirect if user is logged in on intro screen
        if (profile.auth !== null && location.pathname === '/intro') {
            navigate('/', { replace: true });
        }

        if (profile.auth === null && location.pathname === '/user-profiles') {
            navigate('/intro', { replace: true });
        }

        previousAuthRef.current = profile.auth;
    }, [location.pathname, profile.auth]);

    // Screens fade in with CSS (Route). The browser's own view transitions hold the page still
    // until both pictures are taken, which made every click wait.
    React.useLayoutEffect(() => {
        setViews((currentViews) => getNextViews(currentViews, location));
    }, [location]);

    const visibleViews = views.filter((view): view is CachedView => view !== null);

    return (
        <div className={'routes-container'}>
            {
                visibleViews.map((view, index) => (
                    <RouteFocusedProvider key={view.key} value={index === visibleViews.length - 1}>
                        <View view={view} />
                    </RouteFocusedProvider>
                ))
            }
        </div>
    );
};

export default Routes;
