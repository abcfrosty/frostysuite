import createStore from './createStore';
import { post, run } from './service';

// Saving goes on when the menu is closed. One thing at a time.

type Job =
    | { step: 'idle' }
    | { step: 'saving', kind: 'clip' | 'picture', progress: number }
    | { step: 'saved', kind: 'clip' | 'picture', name: string }
    | { step: 'failed', message: string };

type Source = { url: string, title: string, audio: number };

const store = createStore<Job>({ step: 'idle' });
let abort: AbortController | null = null;

const save = async (kind: 'clip' | 'picture', work: (signal: AbortSignal) => Promise<{ name: string }>) => {
    abort?.abort();
    const mine = new AbortController();
    abort = mine;
    store.set({ step: 'saving', kind, progress: 0 });
    try {
        const { name } = await work(mine.signal);
        if (!mine.signal.aborted) store.set({ step: 'saved', kind, name });
    } catch (error) {
        if (!mine.signal.aborted) store.set({ step: 'failed', message: error instanceof TypeError ? 'The companion stopped answering' : (error as Error).message });
    }
};

const savePicture = (source: Source, timeMs: number) => save('picture', async (signal) => (
    (await post('/picture', { ...source, timeMs }, signal)).json()
));

const saveClip = (source: Source, startMs: number, endMs: number) => save('clip', (signal) => (
    run<{ progress: number }, { name: string }>('/clip', { ...source, startMs, endMs }, signal, ({ progress }) => {
        if (!signal.aborted) store.set({ step: 'saving', kind: 'clip', progress });
    })
));

const stopSaving = () => {
    abort?.abort();
    store.set({ step: 'idle' });
};

const showSaved = (name: string) => post('/show', { name }).catch((error: Error) => store.set({ step: 'failed', message: error.message }));

export { saveClip, savePicture, showSaved, stopSaving };
export default store.use;
