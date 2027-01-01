// Copyright (C) 2017-2025 Smart code 203358507

import React from 'react';
import classnames from 'classnames';
import { Routes as RRoutes, Route as RRoute, useLocation, useNavigate, matchPath, parsePath, NavigationType, UNSAFE_LocationContext as LocationContext } from 'react-router';
import type { Location } from 'react-router';
import { deepEqual } from 'fast-equals';
import { useProfile, usePlatform } from 'stremio/common';
import { RouteFocusedProvider, RouteLiveProvider } from 'stremio/common/useRouteFocused';
import { setMini, setRoutes, staysOn } from 'stremio/glass/mini/store';
import routerPaths from './routerPaths';
import Route from './Route';

type RouterPath = typeof routerPaths[number];
type CachedView = {
    key: string,
    location: Location,
    route: RouterPath,
};

// Which view is on top, and everything that is kept beneath it.
type Screens = { views: (CachedView | null)[], top: number };

const VIEW_COUNT = Math.max(...routerPaths.map((route) => route.view)) + 1;
const PLAYER_VIEW = routerPaths.find(({ id }) => id === 'player')!.view;
// Whoever goes there is done with the film.
const WITHOUT_FILM = ['intro', 'profiles'];

const getRouteForLocation = (location: Location) => {
    return routerPaths.find((route) => matchPath({ path: route.path, end: true }, location.pathname));
};

const isSamePlace = (a: Location, b: Location) => (
    a.pathname === b.pathname && a.search === b.search && a.hash === b.hash && deepEqual(a.state, b.state)
);

const isMini = ({ views, top }: Screens) => top !== PLAYER_VIEW && !!views[PLAYER_VIEW];

const getNextScreens = (screens: Screens, location: Location): Screens => {
    const currentViews = screens.views;
    const route = getRouteForLocation(location);
    if (!route) {
        return screens;
    }

    const views = Array.from({ length: VIEW_COUNT }, (_, index) => {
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

        // A film that plays goes on in a small picture. Once it is there, only closing it ends it.
        if (index === PLAYER_VIEW && currentViews[index] && !WITHOUT_FILM.includes(route.id) && (isMini(screens) || staysOn())) {
            return currentViews[index];
        }

        return null;
    });
    return { views, top: route.view };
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
    const { shell } = usePlatform();
    const [screens, setScreens] = React.useState<Screens>(() => getNextScreens({ views: [], top: 0 }, location));
    const mini = isMini(screens);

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
        setScreens((current) => getNextScreens(current, location));
    }, [location]);

    React.useEffect(() => setMini(mini), [mini]);
    React.useEffect(() => {
        const change = (player: (view: CachedView) => CachedView | null) => setScreens((current) => isMini(current) ? {
            ...current,
            views: current.views.map((view, index) => index === PLAYER_VIEW && view ? player(view) : view),
        } : current);
        setRoutes({
            play: (path) => change((view) => ({ ...view, location: { ...view.location, search: '', hash: '', state: null, ...parsePath(path) } })),
            close: () => change(() => null),
        });
        return () => setRoutes(null);
    }, []);

    const player = screens.views[PLAYER_VIEW] ?? null;
    const others = screens.views.filter((view): view is CachedView => view !== null && view !== player);

    return (
        <div className={'routes-container'}>
            <div className={classnames('screens', { 'under': player !== null && !mini, 'cut': mini && shell.active })}>
                {
                    others.map((view, index) => (
                        <RouteFocusedProvider key={view.key} value={(player === null || mini) && index === others.length - 1}>
                            <View view={view} />
                        </RouteFocusedProvider>
                    ))
                }
            </div>
            {
                player !== null ?
                    <div key={player.key} className={classnames({ 'mini': mini })}>
                        <RouteFocusedProvider value={!mini}>
                            <RouteLiveProvider value={true}>
                                <View view={player} />
                            </RouteLiveProvider>
                        </RouteFocusedProvider>
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default Routes;
