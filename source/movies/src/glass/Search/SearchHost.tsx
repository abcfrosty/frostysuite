import React, { useCallback, useEffect } from 'react';
import { useLocation } from 'react-router';
import usePlayUrl from 'stremio/common/usePlayUrl';
import { withCoreSuspender } from 'stremio/common/CoreSuspender';
import { closePick, usePickOpen } from '../movies/pick/store';
import { closeSetup, useSetup } from '../setup/store';
import { closeSearch, isSearchOpen, openSearch, typeAhead, useSearchOverlay } from './store';

// Both load when they are first opened. What is typed until then is kept.
const SearchOverlay = React.lazy(() => import(/* webpackChunkName: "search" */ 'stremio/glass/Search/SearchOverlay'));
const PickPanel = React.lazy(() => import(/* webpackChunkName: "pick" */ 'stremio/glass/movies/pick/PickPanel'));
const SetupPanel = React.lazy(() => import(/* webpackChunkName: "setup" */ 'stremio/glass/setup/SetupPanel'));

const isTyping = () => {
    const element = document.activeElement;
    return element instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) || element.isContentEditable);
};

const isModalOpen = () => Array.from(document.querySelectorAll('.modals-container')).some(({ childElementCount }) => childElementCount > 0);

// Stays mounted while the overlay is closed: a pasted magnet opens the player some seconds after the paste.
const SearchHost = () => {
    const { open, text, typed } = useSearchOverlay();
    const pickOpen = usePickOpen();
    const setup = useSetup();
    const setupOpen = setup.open && !setup.later;
    const location = useLocation();
    const { handlePlayUrl } = usePlayUrl();

    useEffect(() => () => {
        closeSearch();
        closePick();
        closeSetup();
    }, []);
    useEffect(() => {
        closePick();
        // The empty search page opens the overlay itself.
        const { pathname, search } = location;
        if (pathname !== '/search' || search.length > 0) closeSearch();
    }, [location]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented) return;
            if (isTyping()) return;
            if (isSearchOpen() && event.key.length === 1 && !document.querySelector('[aria-controls="glass-search-results"]')) {
                event.preventDefault();
                typeAhead(event.key);
                return;
            }
            if (event.key !== '/' || isModalOpen()) return;
            event.preventDefault();
            openSearch();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);

    const onPlayUrl = useCallback(async (url: string) => {
        if (await handlePlayUrl(url)) closeSearch();
    }, [handlePlayUrl]);

    return (
        <React.Suspense fallback={null}>
            {open ? <SearchOverlay initialText={text} typed={typed} onPlayUrl={onPlayUrl} onClose={closeSearch} /> : null}
            {pickOpen ? <PickPanel onClose={closePick} /> : null}
            {setupOpen ? <SetupPanel onClose={closeSetup} /> : null}
        </React.Suspense>
    );
};

export default withCoreSuspender(SearchHost);
