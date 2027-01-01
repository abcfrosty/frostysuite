import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { toSearchParams, type Filters } from '../filters';
import { subscribeTmdbKey, useHasTmdb } from '../key';
import { createStream, type Stream } from '../streams';
import type { Title } from '../types';

// The list behind a set of filters. It outlives the screen for a while, so going back shows it at once.

export type List = {
    items: Title[],
    total: number | null,
    about: boolean,
    more: boolean,
    loading: boolean,
    failed: string | null,
    note: string | null,
};

type Entry = { list: List, stream: Stream, listeners: Set<() => void>, scroll: number };

const EMPTY: List = { items: [], total: null, about: false, more: true, loading: true, failed: null, note: null };
const KEPT = 10;
const entries = new Map<string, Entry>();

subscribeTmdbKey(() => entries.clear());

const change = (entry: Entry, changes: Partial<List>) => {
    entry.list = { ...entry.list, ...changes };
    entry.listeners.forEach((listener) => listener());
};

const load = async (entry: Entry) => {
    if (!entry.list.more) return;
    change(entry, { loading: true, failed: null });
    try {
        const { items, total, about, more, note } = await entry.stream();
        change(entry, { items: items.length > 0 ? [...entry.list.items, ...items] : entry.list.items, total, about, more, note, loading: false });
    } catch (error) {
        change(entry, { loading: false, failed: error instanceof Error ? error.message : 'That did not work.' });
    }
};

const open = (key: string, filters: Filters): Entry => {
    const known = entries.get(key);
    if (known) {
        entries.delete(key);
        entries.set(key, known);
        return known;
    }
    const entry: Entry = { list: EMPTY, stream: createStream(filters), listeners: new Set(), scroll: 0 };
    entries.set(key, entry);
    if (entries.size > KEPT) entries.delete(entries.keys().next().value!);
    return entry;
};

const useTitles = (filters: Filters) => {
    const key = `${toSearchParams(filters)}|${useHasTmdb()}`;
    const entryRef = useRef<{ key: string, entry: Entry } | null>(null);
    if (entryRef.current?.key !== key) entryRef.current = { key, entry: open(key, filters) };
    const { entry } = entryRef.current;

    const subscribe = useCallback((listener: () => void) => {
        entry.listeners.add(listener);
        return () => {
            entry.listeners.delete(listener);
        };
    }, [entry]);
    const list = useSyncExternalStore(subscribe, () => entry.list);

    useEffect(() => {
        if (entry.list === EMPTY) load(entry);
    }, [entry]);

    const loadMore = useCallback(() => {
        if (!entry.list.loading && entry.list.failed === null) load(entry);
    }, [entry]);
    const retry = useCallback(() => {
        load(entry);
    }, [entry]);

    // Until the first answer is there the titles from before stay, so changing a filter never blinks.
    const beforeRef = useRef<Title[]>([]);
    const waiting = list.items.length === 0 && list.loading;
    useEffect(() => {
        if (!waiting) beforeRef.current = list.items;
    }, [waiting, list.items]);
    const stale = waiting && beforeRef.current.length > 0;

    return { list, key, entry, stale, items: stale ? beforeRef.current : list.items, loadMore, retry };
};

export default useTitles;
