import React, { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toPath } from 'stremio-router';

type Target = {
    // The player with the source of last time, already at the right second.
    player?: string | null,
    // Without one, the page with the sources, which starts the best source by itself.
    sources?: string | null,
};

const isPlainClick = (event: React.MouseEvent) => event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

const usePlayOn = ({ player, sources }: Target) => {
    const location = useLocation();
    const navigate = useNavigate();

    return useCallback((event: React.MouseEvent) => {
        if (event.defaultPrevented || !isPlainClick(event)) return;
        if (typeof player === 'string') {
            event.preventDefault();
            navigate(toPath(player));
        } else if (typeof sources === 'string') {
            event.preventDefault();
            const originHistory = { documentTimeOrigin: performance.timeOrigin, index: window.history.state?.idx };
            navigate(toPath(sources), { state: { from: location, originHistory, playBest: true } });
        }
    }, [player, sources, location, navigate]);
};

export default usePlayOn;
