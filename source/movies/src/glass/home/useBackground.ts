import { useEffect } from 'react';
import useLetterboxd from '../letterboxd/store';
import type { StoredItem } from './library';

const QUIET = 6000;

// Small chores that wait until Home has been on screen for a while: writing down what was watched
// for "Your year", and asking Letterboxd for new entries a few times a day.
const useBackground = (library: StoredItem[], person: string | null, online: boolean) => {
    const { ready, data } = useLetterboxd();
    const wantsFeed = ready && data.user !== null && online;

    useEffect(() => {
        const timeout = window.setTimeout(() => {
            import(/* webpackChunkName: "home-chores" */ 'stremio/glass/stats/log').then(({ writeLog }) => writeLog(library)).catch(console.error);
        }, QUIET);
        return () => window.clearTimeout(timeout);
    }, [library, person]);

    useEffect(() => {
        if (!wantsFeed) return;
        const timeout = window.setTimeout(() => {
            import(/* webpackChunkName: "home-chores" */ 'stremio/glass/letterboxd/feed').then(({ refreshFeed }) => refreshFeed()).catch(() => undefined);
        }, QUIET);
        return () => window.clearTimeout(timeout);
    }, [wantsFeed]);
};

export default useBackground;
