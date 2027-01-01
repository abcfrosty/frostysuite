import { useEffect, useMemo, useState } from 'react';
import { useProfile } from 'stremio/common';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import useLibrary from '../home/useLibrary';
import { toDay } from '../home/library';
import useLetterboxd from '../letterboxd/store';
import collectYear, { getYears } from './collect';
import findFacts from './facts';
import { readLog, writeLog } from './log';
import type { WatchLog } from './log';
import summarize from './summary';
import type { Facts } from './summary';

const NO_FACTS = new Map<string, Facts>();

const useYear = (wanted: number | null) => {
    const person = useProfile().auth?.user?._id ?? null;
    const library = useLibrary(person, useRouteActive());
    const letterboxd = useLetterboxd();
    const [log, setLog] = useState<WatchLog | null | undefined>(undefined);
    const [found, setFound] = useState({ facts: NO_FACTS, left: 0 });
    const current = Number(toDay().slice(0, 4));
    const year = wanted ?? current;

    useEffect(() => {
        let gone = false;
        writeLog(library).then(readLog).then((log) => {
            if (!gone) setLog(log);
        });
        return () => {
            gone = true;
        };
    }, [library]);

    const ready = letterboxd.ready && log !== undefined;
    const data = useMemo(() => ready ? collectYear(library, log, letterboxd.films, year) : null, [ready, library, log, letterboxd.films, year]);
    const years = useMemo(() => getYears(library, letterboxd.films, current), [library, letterboxd.films, current]);

    useEffect(() => {
        if (data === null) return;
        const stop = new AbortController();
        findFacts(data.titles, (facts, left) => setFound({ facts, left }), stop.signal).catch(console.error);
        return () => stop.abort();
    }, [data]);

    const summary = useMemo(() => data ? summarize(data, found.facts) : null, [data, found.facts]);

    return { year, years, summary, data, left: found.left, since: log?.since ?? null, connected: letterboxd.films.length > 0 };
};

export default useYear;
