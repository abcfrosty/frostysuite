import { useSyncExternalStore } from 'react';
import { COMPANION_URL, companion } from 'stremio/glass/companion';
import createPosition from 'stremio/glass/link/position';
import openSocket, { LinkSocket } from 'stremio/glass/link/socket';
import { getPlayerSession, subscribePlayerSession } from 'stremio/glass/player/session';
import { seekTo, skipBy } from 'stremio/glass/player/skip';
import type { PlayerInfo } from 'stremio/glass/player/session';

// Watch on another device: the companion shows the film that plays here to browsers in the home network.
// Lives outside React, because the menu that shows it comes and goes. Nothing runs before it is switched on.

export type Quality = 'best' | 'medium' | 'small';
export type LiveLink = { kind: 'home' | 'private', address: string, url: string, qr: { size: number, path: string } | null };
export type LiveDoor = { code: string, links: LiveLink[] };
export type LiveState = {
    door: LiveDoor | null,
    // False when the companion found no ffmpeg, null when it was not asked yet.
    ready: boolean | null,
    quality: Quality,
    viewers: number,
    // How the picture gets there while somebody watches: as it is, or converted.
    way: 'copy' | 'card' | 'processor' | null,
    // The captions inside this film are pictures, which another device can't show.
    pictures: boolean,
    problem: 'ffmpeg' | 'address' | 'unreadable' | 'lost' | null,
    // Why it ended by itself.
    notice: string,
};
type Status = { app: boolean, ready?: boolean, door: LiveDoor | null, quality: Quality | null };

const TICK = 100;
const REPORT = 2000;
const CLOSED: Record<string, string> = {
    gone: 'It ended because the app was away.',
    idle: 'It ended because nothing played for a long time.',
    guessing: 'Somebody tried to guess the code, so it was switched off. Start again for a new link.',
};

let state: LiveState = { door: null, ready: null, quality: 'best', viewers: 0, way: null, pictures: false, problem: null, notice: '' };
const listeners = new Set<() => void>();

const set = (changes: Partial<LiveState>) => {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const useLive = () => useSyncExternalStore(subscribe, () => state);

let stopReporting: (() => void) | null = null;

// Tells the companion what plays and where it is. It stays on this PC: guests never get the address.
const report = () => {
    if (stopReporting !== null) return;
    const position = createPosition();
    let sentAt = 0;
    let sentKey = '';
    let sentCues: PlayerInfo['cues'] | undefined;
    const socket: LinkSocket = openSocket(`${COMPANION_URL.replace('http', 'ws')}/live/app`, {
        onOpen: () => {
            sentKey = '';
            sentCues = undefined;
            tell();
            // The companion may have been closed and opened again in between.
            companion<Status>('/live/status').then(apply, () => undefined);
        },
        onMessage: (message) => {
            if (message.t === 'watching') {
                set({ viewers: message.viewers, way: message.way, pictures: message.pictures === true, problem: message.problem });
            } else if (message.t === 'do') {
                // Somebody skipped on the other device. The film here leads, so it goes there first.
                const session = getPlayerSession();
                if (session === null) return;
                if (message.do === 'skip') skipBy(session, message.n * session.info.skipMs);
                else seekTo(session, message.ms);
            } else if (message.t === 'closed' && state.door !== null) {
                end(CLOSED[message.why] ?? '');
            } else if (message.t === 'replaced') {
                end('Another window of the app took over.');
            }
        },
    });

    const tell = () => {
        const session = getPlayerSession();
        const read = position.read();
        const now = performance.now();
        if (session === null || read === null) {
            if (sentKey === 'nothing') return;
            sentKey = 'nothing';
            socket.send({ t: 'nothing' });
            return;
        }
        const { videoUrl, audioTrack, title, subtitle, durationMs, paused, buffering, speed, skipMs, cues, insideCaptions } = session.info;
        if (cues !== sentCues) {
            sentCues = cues;
            // The session may only know when captions show, not what they say. Then there are none to send.
            const lines = (cues ?? []).filter(({ text }) => text);
            socket.send({ t: 'captions', cues: lines.map(({ start, end, text }) => [start, end, text]) });
        }
        const facts = { url: videoUrl, audio: audioTrack, words: insideCaptions, title, subtitle, durationMs, paused, buffering, speed, skipMs };
        const key = JSON.stringify(facts);
        if (key === sentKey && !read.jumped && now - sentAt < REPORT) return;
        sentKey = key;
        sentAt = now;
        socket.send({ t: 'state', ...facts, timeMs: Math.max(0, read.ms) });
    };

    const unsubscribe = subscribePlayerSession(tell);
    const timer = setInterval(tell, TICK);
    stopReporting = () => {
        clearInterval(timer);
        unsubscribe();
        socket.close();
        stopReporting = null;
    };
};

const end = (notice = '') => {
    stopReporting?.();
    set({ door: null, viewers: 0, way: null, problem: null, notice });
};

const apply = ({ door, ready, quality }: Status) => {
    if (ready !== undefined) set({ ready });
    if (door === null) {
        if (state.door !== null) end();
        return;
    }
    set({ door, quality: quality ?? state.quality, notice: '' });
    report();
};

const start = async () => apply(await companion<Status>('/live/start', { quality: state.quality }));

const stop = async () => {
    end();
    try {
        await companion('/live/stop', {});
    } catch {
        // The companion is not running, so nothing is open either.
    }
};

const setQuality = async (quality: Quality) => {
    set({ quality });
    if (state.door !== null) await companion('/live/quality', { quality });
};

// After a reload the companion may still have it open. A window that already holds it keeps it.
const refresh = async () => {
    if (stopReporting !== null) return;
    const status = await companion<Status>('/live/status');
    apply(status.app ? { ...status, door: null } : status);
};

export { refresh, setQuality, start, stop };
export default useLive;
