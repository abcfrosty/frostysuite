// Finds out why a video does not play, so the person reads what happened instead of an error code.

type TroubleKind =
    'offline' | 'server-down' | 'server-refuses' | 'dead' | 'refused' | 'silent' | 'addon-silent' |
    'format' | 'no-play' | 'damaged' | 'no-sharers' | 'stopped' | 'too-short' | 'elsewhere' | 'youtube' | 'cast';

// What the player noticed: an error of the video itself, or something that goes on without one.
type Cause = { code: number } | { sign: 'stuck' | 'no-stream' | 'too-short' };

type Evidence = {
    cause: Cause,
    url: string | null,
    torrent: boolean,
    externalUrl: boolean,
    serverUrl: string | null,
    addonUrl: string | null,
    // Did the video already play before this?
    started: boolean,
    peers: number,
};

type Answer = { status: number, type: string } | 'hidden' | 'none';

const ANSWER_MS = 5000;
const REFUSED = [401, 402, 403, 407, 429, 451];

const getHost = (address: string | null) => {
    try {
        return address !== null ? new URL(address).host : null;
    } catch {
        return null;
    }
};

const isThisPc = (host: string | null) => host !== null && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);

const request = async (address: string, init: RequestInit) => {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), ANSWER_MS);
    try {
        return await fetch(address, { ...init, cache: 'no-store', signal: abort.signal });
    } finally {
        // Only the first bytes matter: stops the rest of the video from coming along.
        clearTimeout(timeout);
        abort.abort();
    }
};

// 'hidden' means somebody is there, but this page is not allowed to read what they say.
const ask = async (address: string, headers?: Record<string, string>): Promise<Answer> => {
    try {
        const response = await request(address, { headers });
        return { status: response.status, type: response.headers.get('content-type') ?? '' };
    } catch {
        try {
            await request(address, { mode: 'no-cors' });
            return 'hidden';
        } catch {
            return 'none';
        }
    }
};

const isServerUrl = (url: string, serverUrl: string | null) => serverUrl !== null && getHost(url) === getHost(serverUrl);

const checkServer = async (serverUrl: string | null): Promise<TroubleKind | null> => {
    if (serverUrl === null) return 'server-down';
    const answer = await ask(new URL('/settings', serverUrl).href);
    return answer === 'none' ? 'server-down' : answer === 'hidden' ? 'server-refuses' : null;
};

const diagnose = async ({ cause, url, torrent, externalUrl, serverUrl, addonUrl, started, peers }: Evidence): Promise<TroubleKind> => {
    const code = 'code' in cause ? cause.code : null;
    if (code === 100 || code === 101) return 'cast';
    if (code !== null && code >= 90 && code <= 94) return 'youtube';
    if (externalUrl) return 'elsewhere';
    if ('sign' in cause && cause.sign === 'too-short') return 'too-short';

    const needsServer = torrent || (url !== null && isServerUrl(url, serverUrl));
    if (needsServer) {
        const server = await checkServer(serverUrl);
        if (server !== null) return server;
        if (!navigator.onLine) return 'offline';
        if (torrent && peers === 0) return 'no-sharers';
        return code === 82 && started ? 'damaged' : started ? 'stopped' : 'dead';
    }

    if (url === null || !/^https?:/.test(url)) return 'no-play';
    if (!navigator.onLine && !isThisPc(getHost(url))) return 'offline';

    const answer = await ask(url, { Range: 'bytes=0-1' });
    if (answer === 'none') {
        return !navigator.onLine ? 'offline' : addonUrl !== null && getHost(url) === getHost(addonUrl) ? 'addon-silent' : 'silent';
    }
    if (answer === 'hidden') return started ? 'stopped' : 'no-play';
    if (REFUSED.includes(answer.status)) return 'refused';
    // A page instead of a video: usually a message that the file is gone.
    if (answer.status >= 400 || /^(?:text\/html|application\/json)/.test(answer.type)) return 'dead';
    if (code === 82 && started) return 'damaged';
    return started || code === 81 || 'sign' in cause ? 'stopped' : 'format';
};

export type { Cause, Evidence, TroubleKind };
export { getHost, isServerUrl };
export default diagnose;
