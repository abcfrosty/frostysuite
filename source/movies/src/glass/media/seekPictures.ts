import createStore from './createStore';
import { fetchPicture } from './service';

// Pictures for the timeline. Only one is ever on its way, and when it arrives only the last place
// that was asked for counts, so fast movements never pile up work.

type Picture = { timeMs: number, exact: boolean, large: boolean, src: string };
type Place = { url: string, timeMs: number, large: boolean };

const SMALL_WIDTH = 384;
const LARGE_WIDTH = 960;
const MOST_PICTURES = 120;
// A picture this close is good enough to start with.
const CLOSE = 12000;
// The exact picture takes more work, so on the small one only when the pointer rests.
const REST = 300;
const TOO_SLOW = 4000;
const SLOW_BREAK = 120000;

const store = createStore<{ url: string | null, pictures: Picture[] }>({ url: null, pictures: [] });
let wanted: Place | null = null;
let current: AbortController | null = null;
let resting: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let offUntil = 0;
// The last place whose exact picture did not come. The close one stays there.
let missed: number | null = null;

// A quick picture can be from some seconds before its place, so an exact one nearby is better.
const distance = (picture: Picture, timeMs: number) => Math.abs(picture.timeMs - timeMs) + (picture.exact ? 0 : 3000);

const nearest = (pictures: Picture[], timeMs: number) => pictures.reduce<Picture | null>((best, picture) => (
    best === null || distance(picture, timeMs) <= distance(best, timeMs) ? picture : best
), null);

const isExact = (picture: Picture, { timeMs, large }: Place) => (
    picture.exact && picture.timeMs === timeMs && (picture.large || !large)
);

const load = async (place: Place, exact: boolean) => {
    const abort = new AbortController();
    current = abort;
    const timer = setTimeout(() => abort.abort(), TOO_SLOW);
    try {
        const src = await fetchPicture(place.url, place.timeMs, place.large ? LARGE_WIDTH : SMALL_WIDTH, exact, abort.signal);
        const { url, pictures } = store.get();
        if (url !== place.url) {
            URL.revokeObjectURL(src);
        } else {
            failures = 0;
            const kept = [...pictures, { timeMs: place.timeMs, exact, large: place.large, src }];
            kept.splice(0, kept.length - MOST_PICTURES).forEach((picture) => URL.revokeObjectURL(picture.src));
            store.set({ url, pictures: kept });
        }
    } catch {
        // Leaving the timeline is no failure. Two real ones in a row: this video is too slow for pictures.
        if (exact) missed = place.timeMs;
        else if (wanted !== null && ++failures >= 2) offUntil = Date.now() + SLOW_BREAK;
    } finally {
        clearTimeout(timer);
        if (current === abort) current = null;
    }
    next();
};

const next = () => {
    clearTimeout(resting);
    if (wanted === null || current !== null || Date.now() < offUntil) return;

    const place = wanted;
    const { pictures } = store.get();
    if (pictures.some((picture) => isExact(picture, place))) return;

    const known = nearest(pictures, place.timeMs);
    if (known === null || Math.abs(known.timeMs - place.timeMs) > CLOSE) load(place, false);
    else if (missed === place.timeMs) return;
    else if (place.large) load(place, true);
    else resting = setTimeout(() => current === null && load(place, true), REST);
};

const askPicture = (place: Place) => {
    if (store.get().url !== place.url) {
        store.get().pictures.forEach(({ src }) => URL.revokeObjectURL(src));
        store.set({ url: place.url, pictures: [] });
        failures = 0;
        offUntil = 0;
        missed = null;
    }
    const step = place.large ? 500 : 1000;
    wanted = { ...place, timeMs: Math.round(place.timeMs / step) * step };
    next();
};

const stopAsking = () => {
    wanted = null;
    clearTimeout(resting);
    current?.abort();
};

const usePictures = () => store.use();

export { askPicture, nearest, stopAsking, usePictures };
