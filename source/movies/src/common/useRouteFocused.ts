// Copyright (C) 2017-2025 Smart code 203358507

import React from 'react';

const RouteFocusedContext = React.createContext(true);

export const useRouteActive = () => {
    return React.useContext(RouteFocusedContext);
};

// The small picture of a film goes on beside the active screen and still needs to hear of everything.
const RouteLiveContext = React.createContext(false);

export const useRouteLive = () => {
    const live = React.useContext(RouteLiveContext);
    return useRouteActive() || live;
};

export const RouteLiveProvider = RouteLiveContext.Provider;

const WindowFocusedContext = React.createContext(true);

export const WindowFocusedProvider = ({ children }: React.PropsWithChildren) => {
    const [isFocused, setIsFocused] = React.useState(document.hasFocus());

    React.useEffect(() => {
        const handleFocus = () => setIsFocused(true);
        const handleBlur = () => setIsFocused(false);

        window.addEventListener('focus', handleFocus);
        window.addEventListener('blur', handleBlur);

        // catch focus changes that happened before the listeners were attached
        setIsFocused(document.hasFocus());

        return () => {
            window.removeEventListener('focus', handleFocus);
            window.removeEventListener('blur', handleBlur);
        };
    }, []);

    return React.createElement(WindowFocusedContext.Provider, { value: isFocused }, children);
};

const useRouteFocused = () => {
    const routeActive = useRouteActive();
    const isFocused = React.useContext(WindowFocusedContext);
    return routeActive && isFocused;
};

export const RouteFocusedProvider = RouteFocusedContext.Provider;

export default useRouteFocused;
