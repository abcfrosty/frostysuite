import { useEffect, useMemo, useRef, useState } from 'react';
import { useHasTmdb } from '../movies/key';
import useLetterboxd from '../letterboxd/store';
import { getRecentlyWatched, getStarted, toDay } from './library';
import type { StoredItem } from './library';
import { readKept, writeKept } from './kept';
import type { Kept, Lists } from './kept';

type Picks = {
    lists: Partial<Lists>,
    // Lists that are being looked for and have nothing to show meanwhile.
    pending: Set<keyof Lists>,
};

const DAILY: (keyof Lists)[] = ['week', 'rated', 'short', 'because'];

const LEFT = 1000;

const whenIdle = (task: () => void) => {
    if (typeof window.requestIdleCallback !== 'function') {
        const timeout = window.setTimeout(task, 1500);
        return () => window.clearTimeout(timeout);
    }
    const request = window.requestIdleCallback(task, { timeout: 4000 });
    return () => window.cancelIdleCallback(request);
};

// The picks of the last visit are there at once. New ones are looked for once a day and put in place
// while Home is out of sight, so nothing changes under the mouse.
const usePicks = (person: string | null, library: StoredItem[], active: boolean, online: boolean): Picks => {
    const letterboxd = useLetterboxd();
    const withKey = useHasTmdb();
    const [shown, setShown] = useState<Kept>(readKept);
    const latest = useRef(shown);
    const running = useRef('');
    const [done, setDone] = useState<Set<string>>(() => new Set());

    const recent = useMemo(() => getRecentlyWatched(library), [library]);
    const seenFilms = useMemo(() => letterboxd.films.filter(({ watched }) => watched).length, [letterboxd.films]);
    const made = `${toDay()}|${withKey}|${recent[0]?._id ?? ''}|${seenFilms}`;
    const { exportAt, feedAt } = letterboxd.data;
    const listed = `${exportAt ?? ''}|${feedAt ?? ''}|${withKey}`;
    const hasFilms = letterboxd.films.length > 0;

    const input = useRef({ library, recent, films: letterboxd.films });
    input.current = { library, recent, films: letterboxd.films };

    useEffect(() => {
        latest.current = readKept();
        setShown(latest.current);
        setDone(new Set());
        running.current = '';
    }, [person]);

    useEffect(() => {
        if (active) return;
        // Not in the moment of the click that leaves Home, the next screen has enough to do then.
        const timeout = window.setTimeout(() => setShown(latest.current), LEFT);
        return () => window.clearTimeout(timeout);
    }, [active]);

    useEffect(() => {
        if (!active || !online || !letterboxd.ready) return;
        const daily = latest.current.made !== made;
        const watchlist = hasFilms && latest.current.listed !== listed;
        if (!hasFilms && latest.current.watchlist) {
            latest.current = { ...latest.current, watchlist: undefined, listed: undefined };
            writeKept(latest.current);
            setShown((shown) => ({ ...shown, watchlist: undefined }));
        }
        const job = `${daily ? made : ''}/${watchlist ? listed : ''}`;
        if (running.current === job || (!daily && !watchlist)) return;

        const add = (lists: Partial<Lists>) => {
            if (running.current !== job) return;
            latest.current = { ...latest.current, ...lists };
            setShown((shown) => {
                const missing = Object.entries(lists).filter(([name]) => {
                    const list = shown[name as keyof Lists];
                    // The watchlist changes when somebody has just handed one over and waits for it.
                    return name === 'watchlist' || !list || list.length === 0;
                });
                return missing.length > 0 ? { ...shown, ...Object.fromEntries(missing) } : shown;
            });
        };
        const finish = (...names: string[]) => setDone((done) => new Set([...done, ...names]));

        const start = async () => {
            running.current = job;
            const { findPicks, findWatchlist, getSeeds } = await import(/* webpackChunkName: "home-picks" */ 'stremio/glass/home/picks');
            const { library, recent, films } = input.current;
            const started = getStarted(library);
            await Promise.all([
                daily ? findPicks(started, getSeeds(recent), films, add).then((complete) => {
                    if (running.current === job && complete) latest.current = { ...latest.current, made };
                    finish(...DAILY);
                }) : null,
                watchlist ? findWatchlist(films, started).then((found) => {
                    add({ watchlist: found });
                    if (running.current === job) latest.current = { ...latest.current, listed };
                }).catch(() => undefined).finally(() => finish('watchlist')) : null,
            ]);
            if (running.current !== job) return;
            writeKept(latest.current);
            // Something was missing, like the internet: the next visit tries again.
            if ((daily && latest.current.made !== made) || (watchlist && latest.current.listed !== listed)) running.current = '';
        };
        const run = () => {
            start().catch((error) => {
                console.error('Home could not look for new picks', error);
                running.current = '';
                finish(...DAILY, 'watchlist');
            });
        };
        // With nothing to show yet there is nothing to wait for.
        if (!latest.current.week) {
            run();
            return;
        }
        return whenIdle(run);
    }, [person, active, online, letterboxd.ready, made, listed, hasFilms]);

    return useMemo(() => {
        const wanted: (keyof Lists)[] = [
            ...DAILY.filter((name) => name !== 'because' || recent.length > 0),
            ...(hasFilms ? ['watchlist' as const] : []),
        ];
        return {
            lists: shown,
            pending: new Set(online ? wanted.filter((name) => shown[name] === undefined && !done.has(name)) : []),
        };
    }, [shown, done, hasFilms, recent.length, online]);
};

export default usePicks;
