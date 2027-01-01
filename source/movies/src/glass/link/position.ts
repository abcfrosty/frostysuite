import { getPlayerSession } from 'stremio/glass/player/session';

// Where the video really is. The player reports its time only about four times a second, so the last
// report is up to a quarter second old. The freshest report of the last second gives the true position.

const WINDOW = 1000;
const SEEK = 700;

type Report = { at: number, base: number };

const createPosition = () => {
    let reports: Report[] = [];
    let state = '';
    let last: { at: number, raw: number } | null = null;

    // Returns the position, and whether somebody jumped since the last call. Call it a few times a second.
    const read = (): { ms: number, jumped: boolean } | null => {
        const session = getPlayerSession();
        if (session === null) {
            last = null;
            return null;
        }
        const { paused, buffering, speed, videoId } = session.info;
        const at = performance.now();
        const raw = session.controls.getTimeMs();
        const running = !paused && !buffering;
        const now = `${videoId} ${running} ${speed}`;
        if (now !== state) {
            // A speed change alone keeps the known position.
            const known = reports.length > 0 && running ? Math.max(...reports.map(({ base }) => base)) : null;
            const [, , before] = state.split(' ');
            reports = known !== null && state.startsWith(`${videoId} true`) ? [{ at, base: known + at * (Number(before) - speed) }] : [];
            state = now;
        }

        const moved = last === null ? 0 : raw - last.raw;
        const possible = last === null ? 0 : (at - last.at) * (running ? speed : 0);
        const jumped = last !== null && (moved < -300 || moved > possible + SEEK * Math.max(1, speed));
        last = { at, raw };
        if (!running) return { ms: raw, jumped };

        if (jumped) reports = [];
        reports = reports.filter((report) => at - report.at < WINDOW);
        reports.push({ at, base: raw - at * speed });
        return { ms: Math.max(...reports.map(({ base }) => base)) + at * speed, jumped };
    };

    return { read };
};

export default createPosition;
