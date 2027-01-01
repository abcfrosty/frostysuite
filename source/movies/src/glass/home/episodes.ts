import { toDay } from './library';

const EPISODE = /:(\d+):(\d+)$/;

type Item = {
    _id: string,
    type: string,
    deepLinks: LibraryItemDeepLinks,
};

const DAY = 24 * 3600 * 1000;

// "Today", "Yesterday", and after that the date.
const getDayLabel = (released: string) => {
    const day = toDay(released);
    if (day === toDay()) return 'Today';
    if (day === toDay(Date.now() - DAY)) return 'Yesterday';
    const date = new Date(released);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

// A show with episodes that came out since it was last watched. A click plays the first of them.
const getEpisodeItem = <T extends Item>(item: T, news: NotificationItem[]) => {
    const [first] = [...news].sort((a, b) => a.videoReleased.localeCompare(b.videoReleased));
    const [, season, episode] = EPISODE.exec(first.videoId) ?? [];
    return {
        ...item,
        caption: [episode ? `S${season} E${episode}` : null, getDayLabel(first.videoReleased)].filter(Boolean).join(' · '),
        // The core still points at the episode before.
        playHref: null,
        sourcesHref: `#/metadetails/${encodeURIComponent(item.type)}/${encodeURIComponent(item._id)}/${encodeURIComponent(first.videoId)}`,
    };
};

export default getEpisodeItem;
