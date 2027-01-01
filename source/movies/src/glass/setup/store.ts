import { useSyncExternalStore } from 'react';
import { companion } from '../companion';
import { getPlainComet, hasStreams, needsSetup } from './needed';

// The first setup for somebody new: what Movies needs to play something. It opens over any screen with openSetup(),
// and goes on while it is closed, because the person is on TorBox's page in the browser meanwhile.

type Started = { device: string, code: string, page: string, every: number, seconds: number };
type Waited = { state: 'waiting' | 'over' } | { state: 'connected', key: string, paid: boolean };

export type Step = 'start' | 'checking' | 'asking' | 'waiting' | 'free' | 'adding' | 'done';
type Setup = { open: boolean, later: boolean, step: Step, code: string, page: string, problem: string };

// The project's own server, and the one of ElfHosted for when it is down. Both are public and free.
const COMETS = [
    { url: 'https://comet.feels.legal', id: 'stremio.comet.fast' },
    { url: 'https://comet.elfhosted.com', id: 'comet.elfhosted.com' },
];
const OFFLINE = 'The companion does not answer. Close Movies and open it again.';

let setup: Setup = { open: false, later: false, step: 'start', code: '', page: '', problem: '' };
let run = 0;
// A key, or nothing for Comet without one. TorBox gives it only once, so it stays here until Comet has it. It is never written down by us.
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

const toSettings = () => btoa(JSON.stringify(key !== '' ? { debridServices: [{ service: 'torbox', apiKey: key }] } : { debridServices: [], enableTorrent: true }));

const fetchComet = async () => {
    const settings = toSettings();
    // The one of ElfHosted finds nothing without a key.
    for (const { url, id } of key !== '' ? COMETS : COMETS.slice(0, 1)) {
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

const getProfile = async () => ((await window.core!.getState('ctx')) as { profile: Profile }).profile;

const addComet = async () => {
    set({ step: 'adding', problem: '' });
    try {
        const addon = await fetchComet();
        await window.core!.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: { ...addon, flags: { official: false, protected: false } } } });
        const profile = await getProfile();
        if (!profile.addons.some(({ transportUrl }) => transportUrl === addon.transportUrl)) throw new Error('Comet could not be added. Try again.');
        // With a key now: the one without would only bring everything twice.
        const plain = key !== '' ? getPlainComet({ ...profile, addons: profile.addons.filter(({ transportUrl }) => transportUrl !== addon.transportUrl) } as Profile) : null;
        if (plain !== null) await window.core!.dispatch({ action: 'Ctx', args: { action: 'UninstallAddon', args: plain } });
        key = '';
        set({ step: 'done' });
    } catch (error) {
        set({ problem: (error as Error).message });
    }
};

// With a key somebody typed in, or with none at all.
export const addWith = async (typed: string) => {
    const mine = ++run;
    key = typed.trim();
    if (key === '') return addComet();
    set({ step: 'checking', problem: '' });
    try {
        const { paid } = await companion<{ paid: boolean }>('/torbox/plan', { key });
        if (mine !== run) return;
        if (paid) await addComet();
        else set({ step: 'free' });
    } catch (error) {
        if (mine === run) set({ step: 'start', problem: words(error) });
    }
};

// Back to the field, also from waiting for TorBox's page.
export const startOver = () => {
    run++;
    key = '';
    set({ step: 'start', problem: '' });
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
        set({ step: 'start', problem: 'The code ran out. Log in once more for a new one.' });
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

export const openSetup = () => set({ open: true, ...(setup.step === 'done' ? { step: 'start' as Step } : {}) });
// For places outside the app's own React tree, where its hooks don't work.
export const openIfNeeded = async () => {
    if (needsSetup(await getProfile())) openSetup();
};
export const closeSetup = () => set({ open: false });
// One question at a time: while a friend's link asks for an answer, this waits behind it.
export const setupLater = (later: boolean) => set({ later });
export const useSetup = () => useSyncExternalStore(subscribe, () => setup);
