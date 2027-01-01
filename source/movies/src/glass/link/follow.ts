import { getPlayerSession } from 'stremio/glass/player/session';
import createPosition from './position';

// Keeps this video in step with the host's. Small differences are made up by playing a little faster
// or slower, which nobody hears. Only a big one jumps.

export type Shared = {
    at: number,
    title: string,
    subtitle: string | null,
    type: string | null,
    metaId: string | null,
    videoId: string | null,
    durationMs: number | null,
    timeMs: number,
    paused: boolean,
    buffering: boolean,
    speed: number,
};

export type FollowStatus = 'nothing' | 'elsewhere' | 'catching' | 'together';

const CLOSE_ENOUGH = 40;
const START_NUDGE = 100;
const JUMP = 2000;
const MAX_NUDGE = 0.08;
// After something was asked here, the host's answer needs a moment.
const MINE = 1500;

const createFollower = (ask: (message: object) => void, onStatus: (status: FollowStatus) => void) => {
    const position = createPosition();
    let shared: Shared | null = null;
    let clock = { trip: Infinity, offset: 0 };
    let hostBusySince = 0;
    // What we last told our own player, to tell it apart from what the person does.
    const told = { paused: true, speed: 1 };
    // What the player said last time. It takes a moment to follow, so only a change counts.
    let seen = { paused: true, speed: 1 };
    // In step at least once: from then on a change here is meant for everybody.
    let settled: string | null = null;
    let mineUntil = 0;
    let ownSeek = 0;
    let retryAt = 0;
    let lead = 300;
    // The host went somewhere else, so the distance says nothing about how long a jump takes here.
    let hostMoved = false;
    let nudging = false;
    let busy = false;
    let busySince = 0;

    const samePlace = () => {
        const session = getPlayerSession();
        if (session === null || shared === null) return false;
        return shared.videoId !== null ? session.info.videoId === shared.videoId : shared.metaId !== null && session.info.metaId === shared.metaId;
    };

    const target = (now: number) => {
        if (shared === null) return 0;
        const still = shared.paused || shared.buffering;
        const ms = shared.timeMs + (still ? 0 : Math.max(0, now + clock.offset - shared.at) * shared.speed);
        return Math.min(ms, shared.durationMs ?? Infinity);
    };

    const tick = () => {
        const session = getPlayerSession();
        const read = position.read();
        if (shared === null) return onStatus('nothing');
        if (session === null || read === null || !samePlace() || clock.trip === Infinity) {
            settled = null;
            return onStatus('elsewhere');
        }
        const { info, controls } = session;
        const now = performance.now();

        if (info.buffering !== busy) {
            busySince ||= now;
            if (now - busySince > 500) {
                busy = info.buffering;
                busySince = 0;
                ask({ do: 'busy', on: busy });
            }
        } else {
            busySince = 0;
        }

        const key = `${info.metaId} ${info.videoId}`;
        const atEnd = info.durationMs !== null && read.ms > info.durationMs - 3000;
        const mine = (message: object) => {
            mineUntil = now + MINE;
            ask(message);
        };
        if (settled === key && !atEnd) {
            if (info.paused !== seen.paused && info.paused !== told.paused) {
                told.paused = info.paused;
                mine({ do: info.paused ? 'pause' : 'play' });
            }
            if (info.speed !== seen.speed && Math.abs(info.speed - told.speed) > 0.011) {
                told.speed = info.speed;
                mine({ do: 'speed', x: Math.min(4, Math.max(0.1, info.speed)) });
            }
            if (read.jumped && now - ownSeek > MINE) mine({ do: 'seek', ms: Math.max(0, Math.round(read.ms)) });
        }
        seen = { paused: info.paused, speed: info.speed };
        if (now < mineUntil) return;

        // A short hiccup of the host is not worth stopping for.
        const hostStuck = shared.buffering && now - hostBusySince > 700;
        const wantPaused = shared.paused || hostStuck;
        if (info.paused !== wantPaused && now > retryAt) {
            told.paused = wantPaused;
            retryAt = now + 1000;
            controls.setPaused(wantPaused);
        }
        const setSpeed = (speed: number) => {
            const rounded = Math.min(4, Math.max(0.1, Math.round(speed * 100) / 100));
            told.speed = rounded;
            if (Math.abs(rounded - info.speed) > 0.005) controls.setSpeed(rounded, shared?.speed);
        };
        // While something loads the position says nothing.
        if (info.buffering || shared.buffering && !hostStuck) return;

        const drift = read.ms - target(now);
        const far = Math.abs(drift);
        if (far > (wantPaused ? 120 : JUMP)) {
            onStatus('catching');
            if (!hostMoved && now - ownSeek < (wantPaused ? 1500 : 5000)) return;
            // The jump itself takes time. How much is learned from the one before.
            if (!wantPaused) {
                if (!hostMoved && settled !== null && drift < 0 && now - ownSeek < 15000) lead = Math.min(6000, lead + far * 0.8);
                setSpeed(shared.speed);
            }
            hostMoved = false;
            ownSeek = now;
            controls.seek(Math.max(0, Math.round(target(now) + (wantPaused ? 0 : lead * shared.speed))));
            return;
        }
        hostMoved = false;
        if (info.paused === wantPaused) {
            told.paused = wantPaused;
            settled = key;
        }
        nudging = !wantPaused && far > (nudging ? CLOSE_ENOUGH : START_NUDGE);
        setSpeed(nudging ? shared.speed * (1 - Math.sign(drift) * Math.min(MAX_NUDGE, Math.max(0.02, far / 4000))) : shared.speed);
        onStatus(far > 500 ? 'catching' : 'together');
    };

    return {
        tick,
        samePlace,
        state: (value: Shared | null) => {
            const now = performance.now();
            if (value?.buffering && !shared?.buffering) hostBusySince = now;
            const expected = shared === null ? null : target(now);
            shared = value;
            if (expected !== null && Math.abs(target(now) - expected) > 1500) hostMoved = true;
        },
        pong: ({ c, s }: { c: number, s: number }) => {
            const trip = performance.now() - c;
            // The two clocks drift apart slowly, so an old answer counts less and less.
            clock.trip += 0.5;
            if (trip <= clock.trip) clock = { trip, offset: s + trip / 2 - performance.now() };
        },
        // A new connection may be a companion that was started again, with a new clock.
        reset: () => {
            clock = { trip: Infinity, offset: 0 };
            busy = false;
            busySince = 0;
        },
        stop: () => {
            const session = getPlayerSession();
            if (session !== null && shared !== null && samePlace()) session.controls.setSpeed(shared.speed);
        },
    };
};

export default createFollower;
