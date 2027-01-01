import { useSyncExternalStore } from 'react';
import onPhone from 'stremio/glass/phone/here';

// The small program beside the app (frostysuite/companion). Everything that needs it has to work
// without it too: hide the button or say in plain words what is missing.

// While building, localStorage 'glass-companion-port' points at a test copy.
const COMPANION_URL = `http://127.0.0.1:${process.env.DEBUG && localStorage.getItem('glass-companion-port') || 4795}`;
const RECHECK = 15000;
// While something on screen waits for it: it may be starting this moment.
const RETRY = 2000;

let running = false;
let checkedAt = 0;
let retry: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

const setRunning = (value: boolean) => {
    if (running === value) return;
    running = value;
    listeners.forEach((listener) => listener());
};

const checkCompanion = async () => {
    // The companion is on the PC, and what it does there is not for a phone.
    if (onPhone) return false;
    checkedAt = Date.now();
    try {
        const response = await fetch(`${COMPANION_URL}/hello`, { signal: AbortSignal.timeout(1500) });
        setRunning(response.ok && (await response.json()).name === 'frosty-companion');
    } catch {
        setRunning(false);
    }
    return running;
};

// Throws with a readable message when the companion answers with an error.
const companion = async <T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> => {
    const response = await fetch(`${COMPANION_URL}${path}`, body === undefined ? { signal } : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(text || `The companion answered ${response.status}`);
    return (text ? JSON.parse(text) : undefined) as T;
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (onPhone) return () => { listeners.delete(listener); };
    if (!running || Date.now() - checkedAt > RECHECK) checkCompanion();
    retry ??= setInterval(() => {
        if (!running && !document.hidden) checkCompanion();
    }, RETRY);
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
            clearInterval(retry);
            retry = undefined;
        }
    };
};

// Nothing is asked before a part that needs the companion is on screen, so it never slows the start.
const useCompanion = () => useSyncExternalStore(subscribe, () => running);

export { COMPANION_URL, checkCompanion, companion };
export default useCompanion;
