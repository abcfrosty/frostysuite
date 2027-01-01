import { getPlayerSession, subscribePlayerSession } from '../player/session';
import type { PlayerInfo } from '../player/session';
import createStore from './createStore';
import { run } from './service';

// Moves the captions to where the talking is. The companion listens, this applies it and can undo it.

type Found = { shiftMs: number, ratio: number, confidence: number, sure: boolean };
type Progress = { round: number, done: number, of: number };

type Fix =
    | { step: 'idle' }
    | { step: 'listening', progress: Progress | null }
    // `movedMs`: how far they went at the moment it was done, positive is later.
    | { step: 'done', movedMs: number, drifting: boolean }
    | { step: 'unsure', found: Found | null }
    | { step: 'failed', message: string };

const FEWEST_CUES = 15;
// Below this nobody notices, so it is left alone.
const FITS = 100;
// Captions for another frame rate need a new delay all the time. Smaller differences can wait.
const DRIFT_STEP = 80;
const DRIFT_CHECK = 1000;
// Below this there is not even a guess worth offering.
const WORTH_A_TRY = 0.35;

const store = createStore<Fix>({ step: 'idle' });

// The captions the fix belongs to, and the delay they had before.
let target: { key: string, before: number } | null = null;
let abort: AbortController | null = null;
let follower: { found: Found, lastDelay: number, timer: ReturnType<typeof setInterval> } | null = null;
let unwatch: (() => void) | null = null;

const rawCues = ({ cues, captionDelayMs }: PlayerInfo) => cues?.map(({ start, end }) => [start - captionDelayMs, end - captionDelayMs]) ?? [];

// Stays the same when the captions only move.
const captionKey = (info: PlayerInfo) => {
    const { cues, captionDelayMs } = info;
    if (cues === null || cues.length === 0) return null;
    const first = Math.round(cues[0].start - captionDelayMs);
    const last = Math.round(cues[cues.length - 1].end - captionDelayMs);
    return `${info.videoUrl} ${cues.length} ${first} ${last}`;
};

const delayAt = ({ shiftMs, ratio }: Found, timeMs: number) => Math.round(timeMs - (timeMs - shiftMs) / ratio);

const stopFollowing = () => {
    if (follower !== null) clearInterval(follower.timer);
    follower = null;
};

const reset = () => {
    abort?.abort();
    abort = null;
    stopFollowing();
    unwatch?.();
    unwatch = null;
    target = null;
    store.set({ step: 'idle' });
};

// Other captions or another video: what was found does not count for them.
const watch = () => {
    unwatch ??= subscribePlayerSession(() => {
        const session = getPlayerSession();
        const key = session !== null ? captionKey(session.info) : null;
        // The captions are gone for a moment while the player changes its source.
        if (session !== null && key === null && session.info.buffering) return;
        if (target === null || key === target.key) return;
        const { before } = target;
        const wasFollowing = follower !== null;
        reset();
        if (wasFollowing) session?.controls.setCaptionDelay(before);
    });
};

const follow = () => {
    const session = getPlayerSession();
    if (follower === null || session === null || document.hidden) return;
    const { info, controls } = session;
    // Moved by hand in the meantime: keep that on top.
    const byHand = info.captionDelayMs - follower.lastDelay;
    if (byHand !== 0) follower.found = { ...follower.found, shiftMs: follower.found.shiftMs + byHand };
    const delay = delayAt(follower.found, controls.getTimeMs());
    const moves = Math.abs(delay - info.captionDelayMs) >= DRIFT_STEP;
    follower.lastDelay = moves ? delay : info.captionDelayMs;
    if (moves) controls.setCaptionDelay(delay);
};

const apply = (found: Found) => {
    const session = getPlayerSession();
    if (session === null || target === null) return;
    const { info, controls } = session;
    const drifting = found.ratio !== 1;
    const delay = delayAt(found, controls.getTimeMs());
    const movedMs = delay - info.captionDelayMs;
    target.before = info.captionDelayMs;
    if (drifting || Math.abs(movedMs) >= FITS) controls.setCaptionDelay(delay);
    if (drifting) follower = { found, lastDelay: delay, timer: setInterval(follow, DRIFT_CHECK) };
    store.set({ step: 'done', movedMs: !drifting && Math.abs(movedMs) < FITS ? 0 : movedMs, drifting });
};

const fixCaptions = async () => {
    reset();
    const info = getPlayerSession()?.info;
    const key = info ? captionKey(info) : null;
    if (!info || key === null) return;

    const mine = new AbortController();
    abort = mine;
    target = { key, before: info.captionDelayMs };
    watch();
    store.set({ step: 'listening', progress: null });
    try {
        const found = await run<Progress, Found>('/timing', { url: info.videoUrl, cues: rawCues(info), audio: info.audioTrack }, mine.signal, (progress) => {
            if (!mine.signal.aborted) store.set({ step: 'listening', progress });
        });
        if (mine.signal.aborted) return;
        if (found.sure) apply(found);
        else store.set({ step: 'unsure', found: found.confidence >= WORTH_A_TRY ? found : null });
    } catch (error) {
        if (!mine.signal.aborted) store.set({ step: 'failed', message: error instanceof TypeError ? 'The companion stopped answering' : (error as Error).message });
    }
};

const undoFix = () => {
    const before = target?.before;
    reset();
    if (before !== undefined) getPlayerSession()?.controls.setCaptionDelay(before);
};

const canFix = (info: PlayerInfo) => info.videoUrl !== null && (info.cues?.length ?? 0) >= FEWEST_CUES;

export { apply as applyAnyway, canFix, delayAt, fixCaptions, reset as stopFixing, undoFix };
export type { Found };
export default store.use;
