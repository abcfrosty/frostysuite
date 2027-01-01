import { useSyncExternalStore } from 'react';

// "Pick something for me" opens over any screen: import { openPick } from 'stremio/glass/movies'.
let open = false;
const listeners = new Set<() => void>();

const set = (next: boolean) => {
    if (open === next) return;
    open = next;
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const openPick = () => set(true);
export const closePick = () => set(false);
export const usePickOpen = () => useSyncExternalStore(subscribe, () => open);
