import { useSyncExternalStore } from 'react';

// The person's own TMDB key. Kept in this browser and apart from the other preferences, so nothing
// that copies or shares preferences can take it along. It is only ever sent to TMDB itself.

const STORAGE_KEY = 'glass-tmdb-key';
const listeners = new Set<() => void>();

const read = () => {
    try {
        return (localStorage.getItem(STORAGE_KEY) ?? '').trim();
    } catch {
        return '';
    }
};

let key: string | null = null;
let refused = false;

const emit = () => listeners.forEach((listener) => listener());

export const getTmdbKey = () => key ??= read();

// True while there is a key that TMDB has not turned down.
export const hasTmdb = () => getTmdbKey().length > 0 && !refused;

export const isTmdbKeyRefused = () => refused;

export const markTmdbKeyRefused = () => {
    if (refused) return;
    refused = true;
    emit();
};

export const setTmdbKey = (value: string) => {
    key = value.trim();
    refused = false;
    try {
        if (key.length > 0) {
            localStorage.setItem(STORAGE_KEY, key);
        } else {
            localStorage.removeItem(STORAGE_KEY);
        }
    } catch (error) {
        console.error('The TMDB key could not be saved', error);
    }
    emit();
};

export const subscribeTmdbKey = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
        if (event.key !== STORAGE_KEY) return;
        key = read();
        refused = false;
        emit();
    });
}

export const useHasTmdb = () => useSyncExternalStore(subscribeTmdbKey, hasTmdb);
export const useTmdbKeyRefused = () => useSyncExternalStore(subscribeTmdbKey, isTmdbKeyRefused);
