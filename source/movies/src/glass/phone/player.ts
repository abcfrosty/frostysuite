import { getPlayerSession, subscribePlayerSession } from 'stremio/glass/player/session';

const LONGEST = 60000;

// Opens a film and goes to a moment of it, as soon as the player knows how long the film is.
const playAt = (route: string, ms: number) => {
    const path = `#${route}`;
    if (location.hash !== path) location.hash = path;
    const began = Date.now();
    const look = () => {
        if (Date.now() - began > LONGEST || location.hash !== path) return stop();
        const session = getPlayerSession();
        if (session === null || session.info.durationMs === null) return;
        stop();
        // The player has its own place from the library and goes there first.
        setTimeout(() => {
            const now = getPlayerSession();
            if (now !== null && location.hash === path && Math.abs(now.controls.getTimeMs() - ms) > 1500) now.controls.seek(ms);
            // The same film may have been open here already, and paused.
            if (now !== null && location.hash === path) now.controls.setPaused(false);
        }, 300);
    };
    const unsubscribe = subscribePlayerSession(look);
    const timer = setInterval(look, 500);
    const stop = () => {
        clearInterval(timer);
        unsubscribe();
    };
    look();
};

export default playAt;
