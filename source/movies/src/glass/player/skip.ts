import type { PlayerSession } from './session';

// Skips that come from another device. Taps come faster than the player reports where it is, so they add up here.
let going: { ms: number, until: number } | null = null;

const seekTo = ({ controls, info }: PlayerSession, ms: number) => {
    const to = Math.min(Math.max(0, ms), info.durationMs ?? Infinity);
    going = { ms: to, until: performance.now() + 1000 };
    controls.seek(to);
};

const skipBy = (session: PlayerSession, ms: number) =>
    seekTo(session, (going !== null && performance.now() < going.until ? going.ms : session.controls.getTimeMs()) + ms);

export { seekTo, skipBy };
