import { COMPANION_URL } from 'stremio/glass/companion';

// Somebody pressed "Watch along" on a friend's page: the companion opens this window and hands the link over here.
// One question stays open at the companion until a link comes, so waiting costs nothing.

const AGAIN = 15000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForInvites = async () => {
    for (;;) {
        try {
            const response = await fetch(`${COMPANION_URL}/apps/movies/invite`, { cache: 'no-store' });
            if (response.status === 200) {
                const { link } = await response.json();
                const { invite } = await import('./link');
                invite(link);
            } else if (response.status !== 204) {
                // An older companion does not know this yet.
                await wait(AGAIN * 4);
            }
        } catch {
            await wait(AGAIN);
        }
    }
};

export default waitForInvites;
