import { getTmdbKey, markTmdbKeyRefused } from './key';

// Everything asked over the network goes through here: the same question asked twice at once is sent
// once, only a few run at a time, and TMDB's answers are kept for a while.

type Problem = 'key' | 'offline' | 'busy' | 'missing' | 'other';

export class MovieDataError extends Error {
    problem: Problem;

    constructor(problem: Problem, message: string) {
        super(message);
        this.name = 'MovieDataError';
        this.problem = problem;
    }
}

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
// TMDB allows keeping its data for six months at most. Nothing here gets near that.
export const KEEP = { short: 3 * HOUR, day: DAY, long: 14 * DAY, longest: 30 * DAY };

const STORE = 'glass-tmdb';
const STORE_MAX = 3000;
const MEMORY_MAX = 400;
const RETRIES = 3;

type Entry = { saved: number, value: unknown };

const memory = new Map<string, Entry>();
const running = new Map<string, Promise<unknown>>();

const remember = (address: string, entry: Entry) => {
    memory.delete(address);
    memory.set(address, entry);
    if (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value!);
};

// Says whether somebody still waits for the answer.
export type Wanted = () => boolean;

const ALWAYS: Wanted = () => true;

// The newest question goes first: while somebody types, the older ones hardly matter any more.
// `perSecond` keeps a big search from being turned away, which costs more time than waiting here.
const createLane = ({ parallel, perSecond, giveUp }: { parallel: number, perSecond: number, giveUp: number }) => {
    let busy = 0;
    let started: number[] = [];
    let pause: ReturnType<typeof setTimeout> | null = null;
    const queue: { go: () => void, wanted: Wanted, drop: (error: Error) => void }[] = [];
    const next = () => {
        while (queue.length > 0 && busy < parallel) {
            // A question of a search that was typed over would only take the place of a newer one.
            const { wanted, drop } = queue[queue.length - 1];
            if (!wanted()) {
                queue.pop();
                drop(new MovieDataError('other', 'Nobody waits for it any more.'));
                continue;
            }
            const now = Date.now();
            started = started.filter((at) => now - at < 1000);
            if (started.length >= perSecond) {
                pause ??= setTimeout(() => {
                    pause = null;
                    next();
                }, 1000 - (now - started[0]));
                return;
            }
            started.push(now);
            busy++;
            queue.pop()!.go();
        }
    };
    const run = <T>(task: () => Promise<T>, wanted = ALWAYS) => new Promise<T>((resolve, reject) => {
        queue.push({
            go: () => task().then(resolve, reject).finally(() => {
                busy--;
                next();
            }),
            wanted,
            drop: reject,
        });
        next();
    });
    // How long an answer takes here most of the time.
    return { run, giveUp, usual: 300 };
};

type Lane = ReturnType<typeof createLane>;

// TMDB lets about 40 questions a second through.
const tmdbLane = createLane({ parallel: 32, perSecond: 40, giveUp: 10000 });
// Its page of a long series is a few megabytes.
const cinemetaLane = createLane({ parallel: 12, perSecond: Infinity, giveUp: 25000 });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const AGAIN = { least: 700, most: 4000 };

type Reply = { status: number, retryAfter: number, text: string };

// Now and then one answer takes seconds or never comes, while the same question asked again is answered
// at once. So after three times the usual wait it is asked a second time and the first answer counts.
const send = (url: string, headers: Record<string, string> | undefined, lane: Lane) => new Promise<Reply>((resolve, reject) => {
    const stop = new AbortController();
    let open = 0;
    const end = (settle: () => void) => {
        clearTimeout(again);
        clearTimeout(limit);
        settle();
        stop.abort();
    };
    const go = async (cache: RequestCache) => {
        const started = Date.now();
        open++;
        try {
            const response = await fetch(url, { headers, credentials: 'omit', referrerPolicy: 'no-referrer', cache, signal: stop.signal });
            clearTimeout(again);
            const text = response.ok ? await response.text() : '';
            if (stop.signal.aborted) return;
            lane.usual += (Date.now() - started - lane.usual) * 0.1;
            end(() => resolve({ status: response.status, retryAfter: Number(response.headers.get('retry-after')), text }));
        } catch (error) {
            if (--open === 0) end(() => reject(error));
        }
    };
    // Without 'no-store' the browser holds the second one back until the first is done.
    const again = setTimeout(() => go('no-store'), Math.min(Math.max(lane.usual * 3, AGAIN.least), AGAIN.most));
    const limit = setTimeout(() => end(() => reject(new Error('No answer in time'))), lane.giveUp);
    go('default');
});

const ask = async (url: string, headers: Record<string, string> | undefined, lane: Lane): Promise<string> => {
    for (let attempt = 0; ; attempt++) {
        let reply: Reply;
        try {
            reply = await send(url, headers, lane);
        } catch {
            throw new MovieDataError('offline', 'No answer. Check the internet connection.');
        }
        const { status, retryAfter, text } = reply;
        if (status >= 200 && status < 300) return text;
        if (status === 401) throw new MovieDataError('key', 'TMDB does not accept this key.');
        if (status === 404) throw new MovieDataError('missing', 'Nothing there.');
        if ((status === 429 || status >= 500) && attempt < RETRIES) {
            await wait(retryAfter > 0 && retryAfter <= 20 ? retryAfter * 1000 : 500 * 2 ** attempt);
            continue;
        }
        throw new MovieDataError(status === 429 ? 'busy' : 'other', `The answer was ${status}.`);
    }
};

const store = async () => {
    try {
        return typeof caches === 'undefined' ? null : await caches.open(STORE);
    } catch {
        return null;
    }
};

const SAVED = 'x-saved';
let tidied = false;

const tidy = async (box: Cache) => {
    if (tidied) return;
    tidied = true;
    await wait(10000);
    const requests = await box.keys();
    const tooMany = requests.length - STORE_MAX;
    for (let index = 0; index < requests.length; index++) {
        const saved = Number((await box.match(requests[index]))?.headers.get(SAVED));
        if (index < tooMany || !(Date.now() - saved < KEEP.longest)) await box.delete(requests[index]);
    }
};

// Changes when the kept answers are thrown away, so one that is still on its way is not kept after that.
let round = 0;

// TMDB asks for everything to be deleted when its use ends, so this runs when the key is removed.
export const forgetTmdb = async () => {
    round++;
    [...memory.keys()].filter((address) => address.startsWith(ADDRESS)).forEach((address) => memory.delete(address));
    try {
        if (typeof caches !== 'undefined') await caches.delete(STORE);
    } catch (error) {
        console.error('The kept TMDB answers could not be deleted', error);
    }
};

// The address a kept answer is filed under. The key is never part of it.
const ADDRESS = 'https://tmdb.local/';

// A stand-in for TMDB while building: localStorage 'glass-tmdb-base'.
const tmdbBase = () => (process.env.DEBUG && typeof localStorage !== 'undefined' && localStorage.getItem('glass-tmdb-base')) || 'https://api.themoviedb.org/3';

export type Params = Record<string, string | number | boolean | null | undefined>;

const toSearch = (params: Params) => {
    const search = new URLSearchParams();
    Object.keys(params).sort().forEach((name) => {
        const value = params[name];
        if (value !== null && value !== undefined && value !== '') search.set(name, String(value));
    });
    return search;
};

// Everybody who waits for the same question. It is only left out when none of them wants it any more.
const waiting = new Map<string, Wanted[]>();

const share = <T>(name: string, task: (wanted: Wanted) => Promise<T>, wanted = ALWAYS): Promise<T> => {
    const current = running.get(name);
    if (current) {
        waiting.get(name)?.push(wanted);
        return current as Promise<T>;
    }
    const all = [wanted];
    waiting.set(name, all);
    const request = task(() => all.some((wanted) => wanted())).finally(() => {
        running.delete(name);
        waiting.delete(name);
    });
    running.set(name, request);
    return request;
};

// The long kind of key TMDB hands out (a token) goes in a header, the short one only works in the address.
const withKey = (path: string, search: URLSearchParams, key: string): [string, Record<string, string> | undefined] => {
    const token = key.length > 40;
    if (!token) search.set('api_key', key);
    const text = search.toString();
    return [`${tmdbBase()}/${path}${text.length > 0 ? `?${text}` : ''}`, token ? { Authorization: `Bearer ${key}` } : undefined];
};

export const askTmdb = <T>(path: string, params: Params = {}, keep = KEEP.day, wanted?: Wanted): Promise<T> => {
    const key = getTmdbKey();
    if (key.length === 0) return Promise.reject(new MovieDataError('key', 'There is no TMDB key yet.'));
    const address = `${ADDRESS}${path}?${toSearch(params)}`;
    const fresh = (saved: number) => Date.now() - saved < keep;
    const known = memory.get(address);
    if (known && fresh(known.saved)) {
        remember(address, known);
        return Promise.resolve(known.value as T);
    }

    return share(address, async (wanted) => {
        const startedIn = round;
        const box = await store();
        const kept = await box?.match(address);
        const saved = Number(kept?.headers.get(SAVED));
        if (kept && fresh(saved)) {
            const value = await kept.json();
            remember(address, { saved, value });
            return value;
        }

        const [url, headers] = withKey(path, toSearch(params), key);
        let text: string;
        try {
            text = await tmdbLane.run(() => ask(url, headers, tmdbLane), wanted);
        } catch (error) {
            if (error instanceof MovieDataError && error.problem === 'key' && getTmdbKey() === key) markTmdbKeyRefused();
            throw error;
        }
        const entry = { saved: Date.now(), value: JSON.parse(text) };
        if (startedIn === round) {
            remember(address, entry);
            if (box) {
                box.put(address, new Response(text, { headers: { 'content-type': 'application/json', [SAVED]: String(entry.saved) } }))
                    .then(() => tidy(box))
                    .catch(() => undefined);
            }
        }
        return entry.value;
    }, wanted);
};

// Asks TMDB whether it accepts a key, without keeping anything.
export const tryTmdbKey = async (key: string): Promise<void> => {
    const [url, headers] = withKey('authentication', new URLSearchParams(), key.trim());
    await ask(url, headers, tmdbLane);
};

// Cinemeta's lists. The browser keeps those itself, `read` picks what the app needs out of the big answers.
export const askCinemeta = <T>(path: string, read: (answer: any) => T): Promise<T> => {
    const address = `https://v3-cinemeta.strem.io/${path}.json`;
    const known = memory.get(address);
    if (known && Date.now() - known.saved < 4 * HOUR) return Promise.resolve(known.value as T);
    return share(address, async () => {
        const value = read(JSON.parse(await cinemetaLane.run(() => ask(address, undefined, cinemetaLane))));
        remember(address, { saved: Date.now(), value });
        return value;
    });
};
