import { checkCompanion, companion } from '../companion';
import { mergeFilms } from './films';
import readFeed from './readFeed';
import { changeLetterboxd, getLetterboxd, readLetterboxd } from './store';

const NAME = /^[a-z0-9_]{2,40}$/i;
const EVERY = 6 * 3600 * 1000;

// Takes a name, @name or the address of a profile.
export const toUserName = (text: string): string | null => {
    const [, fromAddress] = /^(?:https?:\/\/)?(?:www\.)?letterboxd\.com\/([^/?#]+)/i.exec(text.trim()) ?? [];
    const name = (fromAddress ?? text.trim().replace(/^@/, '')).toLowerCase();
    return NAME.test(name) ? name : null;
};

const getFeed = async (user: string) => {
    const { feed } = await companion<{ feed: string }>(`/feeds/letterboxd/${user}`, undefined, AbortSignal.timeout(30000));
    return readFeed(feed);
};

export const connectFeed = async (text: string) => {
    const user = toUserName(text);
    if (user === null) throw new Error('A Letterboxd name has only letters, numbers and underscores.');
    if (!await checkCompanion()) throw new Error('The companion is not running. It reads the diary, a web page may not do that itself.');
    const feed = await getFeed(user);
    await changeLetterboxd({ user, feed, feedAt: Date.now() });
    return feed.length;
};

export const disconnectFeed = () => changeLetterboxd({ user: null, feed: [], feedAt: null });

export const refreshFeed = async (force = false) => {
    await readLetterboxd();
    const { user, feedAt } = getLetterboxd().data;
    if (user === null || (!force && feedAt !== null && Date.now() - feedAt < EVERY) || !await checkCompanion()) return;
    const feed = await getFeed(user);
    // Somebody may have changed the name meanwhile.
    const { data } = getLetterboxd();
    // The feed only goes back about fifty films, so what it said before is kept.
    if (data.user === user) await changeLetterboxd({ feed: mergeFilms(data.feed, feed), feedAt: Date.now() });
};
