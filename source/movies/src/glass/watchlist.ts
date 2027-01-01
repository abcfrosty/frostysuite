import { useCallback, useSyncExternalStore } from 'react';
import useToast from 'stremio/common/Toast/useToast';
import { useCore } from 'stremio/core';
import { readLibrary } from './home/library';
import { addToLibrary } from './home/shelved';
import type { StoredItem } from './home/library';

// Middle click on any poster keeps it in the library, another one takes it out again.
// What is in there is read once for all posters, and again only when it changes.

type Core = ReturnType<typeof useCore>;
export type Title = { type: string, name: string, href?: string | null, poster?: string | null, posterShape?: string };

const CHANGES = ['LibraryItemsPushedToStorage', 'LibraryItemsPulledFromAPI', 'LibraryPushedToStorage'];
const SETTLE = 250;

let kept = new Map<string, StoredItem>();
const listeners = new Set<() => void>();
let watched: Core | null = null;
let timeout = 0;

const read = () => {
    kept = new Map(readLibrary().filter(({ removed, temp }) => !removed && !temp).map((item) => [item._id, item]));
    listeners.forEach((listener) => listener());
};

const onEvent = (name: string) => {
    if (!CHANGES.includes(name)) return;
    window.clearTimeout(timeout);
    timeout = window.setTimeout(read, SETTLE);
};

const watch = (core: Core) => {
    if (watched === core) return;
    watched?.off('event', onEvent);
    watched = core;
    core.on('event', onEvent);
    // After the posters are on screen, never before.
    const later = window.requestIdleCallback ?? ((job: () => void) => window.setTimeout(job, 200));
    later(read);
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Every poster links to its title, but not every list tells the poster its id.
export const getIdFromHref = (href?: string | null): string | null => {
    const id = href?.match(/^#\/(?:meta)?details?\/[^/?]+\/([^/?]+)/)?.[1];
    return id ? decodeURIComponent(id) : null;
};

const useWatchlist = ({ type, name, href, poster, posterShape }: Title) => {
    const core = useCore();
    const toast = useToast();
    const id = getIdFromHref(href);
    watch(core);
    const saved = useSyncExternalStore(subscribe, () => id !== null && kept.has(id));

    const toggle = useCallback(() => {
        if (id === null) return;
        // Read fresh: a second click may come before the list was read again.
        read();
        const item = kept.get(id);
        const say = (title: string) => toast.show({ type: 'success', title, timeout: 2500 });
        if (item && (item.state.timeOffset ?? 0) > 0) {
            // One wrong click must not take away the place where they stopped.
            say(`You are watching ${name}, so it stays in your library`);
            return;
        }
        if (item) core.transport.dispatch({ action: 'Ctx', args: { action: 'RemoveFromLibrary', args: id } });
        else addToLibrary(core, { id, type, name, poster: poster ?? null, posterShape: posterShape ?? 'poster' });
        say(item ? `${name} is off your watchlist` : `${name} is on your watchlist`);
    }, [core, toast, id, type, name, poster, posterShape]);

    return { saved, toggle: id === null ? null : toggle };
};

export default useWatchlist;
