import { toDay } from './home/library';
import type { StoredItem } from './home/library';

// Everything that was watched to the end here, the newest first. Stremio counts that itself and keeps it
// for every title, also for one that was never on the watchlist or was taken off it.
// Its count alone decides: "Mark as not watched" sets that one back and leaves the other signs as they are.
export const getWatched = (library: StoredItem[]): StoredItem[] => library
    .filter(({ state }) => (state.timesWatched ?? 0) > 0)
    .sort((a, b) => (b.state.lastWatched ?? '').localeCompare(a.state.lastWatched ?? '') || a.name.localeCompare(b.name));

const DAY = 24 * 60 * 60 * 1000;

// A day without a year is the last one of that name, and that is clear for about this long.
const CLEAR = 300 * DAY;

// "Today", "Yesterday", "Dec 18", and with the year once it is long ago.
export const formatWatched = (date: string | null | undefined, now = new Date()): string => {
    const at = date ? new Date(date) : null;
    if (at === null || isNaN(at.getTime())) return '';
    const day = toDay(at);
    if (day === toDay(now)) return 'Today';
    // From noon, so the hour of a clock change can't skip a day.
    if (day === toDay(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime() - DAY)) return 'Yesterday';
    return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...now.getTime() - at.getTime() < CLEAR ? {} : { year: 'numeric' } });
};

export const hrefOf = ({ _id, type }: Pick<StoredItem, '_id' | 'type'>): string => {
    const id = encodeURIComponent(_id);
    return `#/metadetails/${encodeURIComponent(type)}/${id}${type === 'movie' ? `/${id}` : ''}`;
};
