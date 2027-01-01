import { COMPANION_URL, companion } from 'stremio/glass/companion';
import { getPlayerSession } from 'stremio/glass/player/session';
import { getPlayerPath } from 'stremio/glass/mini/store';
import playAt from './player';

// The PC's half of "Movies on the phone": does what the phone asks for, and says what plays so the phone can take over.
// One question stays open at the companion until a phone wants something, so waiting costs nothing.

const AGAIN = 15000;
const REPORT = 4000;
// How often to ask whether it was switched on meanwhile.
const LOOK = 60000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Wish = { do: 'play', route: string, timeMs: number } | { do: 'pause' } | { do: 'remote' };

const remote = async () => {
    const { refresh } = await import('stremio/glass/link/link');
    await refresh();
};

const answer = async (wish: Wish) => {
    if (wish.do === 'pause') getPlayerSession()?.controls.setPaused(true);
    if (wish.do === 'play') playAt(wish.route, wish.timeMs);
    if (wish.do !== 'pause') await remote();
};

const waitForWishes = async () => {
    for (;;) {
        try {
            const response = await fetch(`${COMPANION_URL}/phone/wish`, { cache: 'no-store' });
            if (response.status === 200) await answer(await response.json());
            // An older companion does not know this yet.
            else if (response.status !== 204) await wait(AGAIN * 4);
        } catch {
            await wait(AGAIN);
        }
    }
};

let on = true;
let told = false;
let askedAt = 0;

const report = async () => {
    const session = getPlayerSession();
    const route = getPlayerPath();
    const playing = session !== null && route !== null;
    if (!playing && !told) return;
    if (!on && Date.now() - askedAt < LOOK) return;
    askedAt = Date.now();
    told = playing;
    try {
        const now = playing ? { route, title: [session.info.title, session.info.subtitle].filter(Boolean).join(', '), timeMs: session.controls.getTimeMs() || 0, paused: session.info.paused || session.info.buffering, skipMs: session.info.skipMs } : null;
        ({ on } = await companion<{ on: boolean }>('/phone/now', now));
    } catch {
        on = false;
    }
};

// Switched on just now, so the phone should not have to wait for the next look.
const phoneIsOn = () => {
    on = true;
};

const startPc = () => {
    waitForWishes();
    setInterval(report, REPORT);
};

export { phoneIsOn };
export default startPc;
