import { useCallback, useSyncExternalStore } from 'react';
import useProfile from 'stremio/common/useProfile';
import { getSourceLabel } from './describe';
import type { Source } from './organize';
import { toLastSource } from './playOrder';
import type { LastSource } from './playOrder';

// The core remembers the exact stream, but not enough of it to find the same release after its link changed
// or for the next episode of an add-on that does not group its streams.
const STORAGE_KEY = 'glass-last-sources';
const LIMIT = 300;

type Entries = Record<string, LastSource>;

const listeners = new Set<() => void>();

const read = (): Entries => {
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        return stored && typeof stored === 'object' ? stored : {};
    } catch {
        return {};
    }
};

let entries = read();

const emit = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
        entries = read();
        emit();
    }
});

const useLastSource = (metaId: string | null | undefined) => {
    const profile = useProfile();
    // People who share this browser keep their own memory.
    const key = metaId ? `${profile.auth?.user?._id ?? 'guest'}/${metaId}` : null;
    const last = useSyncExternalStore(subscribe, () => key !== null ? entries[key] ?? null : null);

    const remember = useCallback((source: Source, videoId: string | null) => {
        if (key === null || videoId === null || source.parsed.kind !== 'video') {
            return;
        }
        // The newest last, so that the oldest titles are the ones to go.
        const others = Object.entries(entries).filter(([other]) => other !== key).slice(1 - LIMIT);
        entries = Object.fromEntries([...others, [key, toLastSource(source, videoId, getSourceLabel(source))]]);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
        } catch (error) {
            console.error('The last used source could not be saved', error);
        }
        emit();
    }, [key]);

    return { last, remember };
};

export default useLastSource;
