import { useSyncExternalStore } from 'react';
import { companion } from '../companion';
import { hasStreams } from './needed';

// The first setup for somebody new: what Movies needs to play something. It opens over any screen with openSetup(),
// and goes on while it is closed, because the person is on TorBox's page in the browser meanwhile.

type Started = { device: string, code: string, page: string, every: number, seconds: number };
type Waited = { state: 'waiting' | 'over' } | { state: 'connected', key: string, paid: boolean };

export type Step = 'start' | 'asking' | 'waiting' | 'free' | 'adding' | 'done';
type Setup = { open: boolean, step: Step, code: string, page: string, problem: string };

// The project's own server, and the one of ElfHosted for when it is down. Both are public and free.
const COMETS = [
    { url: 'https://comet.feels.legal', id: 'stremio.comet.fast' },
    { url: 'https://comet.elfhosted.com', id: 'comet.elfhosted.com' },
];
const OFFLINE = 'The companion does not answer. Close Movies and open it again.';

let setup: Setup = { open: false, step: 'start', code: '', page: '', problem: '' };
let run = 0;
// TorBox gives the key only once, so it stays here until Comet has it. It is never written down by us.
let key = '';
const listeners = new Set<() => void>();

const set = (changes: Partial<Setup>) => {
    setup = { ...setup, ...changes };
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const words = (error: unknown) => error instanceof TypeError ? OFFLINE : (error as Error).message;

// Until the time is over, or sooner when the person comes back to this window.
const pause = (seconds: number) => new Promise<void>((resolve) => {
    const end = () => {
        clearTimeout(timer);
        window.removeEventListener('focus', end);
        resolve();
    };
    const timer = setTimeout(end, seconds * 1000);
    window.addEventListener('focus', end);
});

const fetchComet = async (settings: string) => {
    for (const { url, id } of COMETS) {
        const transportUrl = `${url}/${settings}/manifest.json`;
        try {
            const response = await fetch(transportUrl, { signal: AbortSignal.timeout(15000) });
            const manifest = await response.json();
            if (response.ok && manifest.id === id && hasStreams({ manifest } as Addon)) return { transportUrl, manifest };
        } catch {
            // The next one then.
        }
    }
    throw new Error('Comet does not answer right now. Try again in a few minutes.');
};

const addComet = async () => {
    set({ step: 'adding', problem: '' });
    try {
        const addon = await fetchComet(btoa(JSON.stringify({ debridServices: [{ service: 'torbox', apiKey: key }] })));
        await window.core!.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: { ...addon, flags: { official: false, protected: false } } } });
        const { profile } = (await window.core!.getState('ctx')) as { profile: Profile };
        if (!profile.addons.some(({ transportUrl }) => transportUrl === addon.transportUrl)) throw new Error('Comet could not be added. Try again.');
        key = '';
        set({ step: 'done' });
    } catch (error) {
        set({ problem: (error as Error).message });
    }
};

// Ends with the key, or with the words for what went wrong.
export const connectTorbox = async (show: (page: string) => void) => {
    const mine = ++run;
    set({ step: 'asking', problem: '' });
    try {
        const { device, code, page, every, seconds } = await companion<Started>('/torbox/start', {});
        if (mine !== run) return;
        set({ step: 'waiting', code, page });
        show(page);
        const end = Date.now() + seconds * 1000;
        while (Date.now() < end) {
            await pause(every);
            if (mine !== run) return;
            let answer: Waited;
            try {
                answer = await companion<Waited>('/torbox/wait', { device });
            } catch (error) {
                // A short break in the connection changes nothing about the code.
                if (mine === run) set({ problem: words(error) });
                continue;
            }
            if (mine !== run) return;
            if (setup.problem !== '') set({ problem: '' });
            if (answer.state === 'over') break;
            if (answer.state === 'connected') {
                key = answer.key;
                if (answer.paid) await addComet();
                else set({ step: 'free' });
                return;
            }
        }
        set({ step: 'start', problem: 'The code ran out. Press Connect for a new one.' });
    } catch (error) {
        if (mine === run) set({ step: 'start', problem: words(error) });
    }
};

// After a plan was taken, or when Comet did not answer.
export const goOn = async () => {
    if (setup.step === 'adding') return addComet();
    set({ problem: '' });
    try {
        const { paid } = await companion<{ paid: boolean }>('/torbox/plan', { key });
        if (paid) await addComet();
        else set({ problem: 'TorBox still says Free plan. It can take a minute.' });
    } catch (error) {
        set({ problem: words(error) });
    }
};

export const openSetup = () => set({ open: true });
export const closeSetup = () => set({ open: false });
export const useSetup = () => useSyncExternalStore(subscribe, () => setup);
