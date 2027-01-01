import { readBox, writeBox } from '../home/box';
import { getPersonId, toDay } from '../home/library';
import type { StoredItem } from '../home/library';

// Stremio only keeps how long a title was watched altogether, not on which days. So every time Home
// reads the library, what was added since the last time is written down under the day it happened.
export type WatchLog = {
    since: string,
    // Watched milliseconds and finished videos of each title when the log was last written.
    seen: Record<string, [number, number]>,
    // Day, title, what was added.
    days: Record<string, Record<string, [number, number]>>,
};

const keyOf = () => `watch-log:${getPersonId()}`;

export const readLog = () => readBox<WatchLog>(keyOf());

export const addToLog = (log: WatchLog | null, library: StoredItem[], today: string): WatchLog => {
    const next: WatchLog = log ? { since: log.since, seen: { ...log.seen }, days: { ...log.days } } : { since: today, seen: {}, days: {} };
    library.forEach(({ _id, _ctime, state }) => {
        const now: [number, number] = [state.overallTimeWatched ?? 0, state.timesWatched ?? 0];
        const before = next.seen[_id] ?? [0, 0];
        const [time, times] = [now[0] - before[0], now[1] - before[1]];
        next.seen[_id] = now;
        // The first look at a library says nothing about days, only titles that are new after it do.
        const known = log !== null && (_id in log.seen || (_ctime ? toDay(_ctime) >= log.since : false));
        if (!known || !state.lastWatched || (time <= 0 && times <= 0)) return;
        const day = toDay(state.lastWatched);
        const [sumTime, sumTimes] = next.days[day]?.[_id] ?? [0, 0];
        next.days[day] = { ...next.days[day], [_id]: [sumTime + Math.max(0, time), sumTimes + Math.max(0, times)] };
    });
    return next;
};

let writing: Promise<unknown> = Promise.resolve();

export const writeLog = (library: StoredItem[]) => {
    const person = getPersonId();
    writing = writing.then(async () => {
        const log = await readLog();
        if (person !== getPersonId() || library.length === 0) return;
        const next = addToLog(log, library, toDay());
        if (JSON.stringify(next) !== JSON.stringify(log)) await writeBox(keyOf(), next);
    });
    return writing;
};
