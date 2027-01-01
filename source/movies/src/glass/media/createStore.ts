import { useSyncExternalStore } from 'react';

// A value that lives outside the parts that show it, so work goes on when its menu is closed.
const createStore = <T>(initial: T) => {
    let value = initial;
    const listeners = new Set<() => void>();
    const get = () => value;
    const set = (next: T) => {
        value = next;
        listeners.forEach((listener) => listener());
    };
    const subscribe = (listener: () => void) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    };
    return { get, set, use: () => useSyncExternalStore(subscribe, get) };
};

export default createStore;
