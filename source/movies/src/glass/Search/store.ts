import { useSyncExternalStore } from 'react';

type State = { open: boolean, text: string, typed: boolean };

const CLOSED: State = { open: false, text: '', typed: false };
let state = CLOSED;
const listeners = new Set<() => void>();

const set = (next: State) => {
    state = next;
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getState = () => state;

export const openSearch = (text = '') => set({ open: true, text, typed: false });

// Letters typed before the field is there.
export const typeAhead = (letter: string) => {
    if (state.open) set({ open: true, text: state.typed ? state.text + letter : letter, typed: true });
};

export const isSearchOpen = () => state.open;

export const closeSearch = () => {
    if (state.open) set(CLOSED);
};

export const useSearchOverlay = () => useSyncExternalStore(subscribe, getState);
