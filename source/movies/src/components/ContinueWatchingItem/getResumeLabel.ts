const EPISODE = /:(\d+):(\d+)$/;

type Item = {
    type?: string,
    progress?: number,
    state?: { videoId?: string | null },
    deepLinks?: { player?: string | null },
};

// Core gives the progress in percent and the position (seconds) inside the player link; the length follows from both.
const getMinutesLeft = ({ progress, deepLinks }: Item) => {
    const position = Number(/[?&]position=(\d+)/.exec(deepLinks?.player ?? '')?.[1]);
    if (!(position > 0) || !(progress! > 0) || !(progress! < 100)) return null;
    return Math.max(1, Math.ceil(position * (100 / progress! - 1) / 60));
};

const getResumeLabel = (item: Item, timeLeft: (minutes: number) => string) => {
    const [, season, episode] = item.type === 'movie' ? [] : EPISODE.exec(item.state?.videoId ?? '') ?? [];
    const minutes = getMinutesLeft(item);
    return [
        episode ? `S${season} E${episode}` : null,
        minutes !== null ? timeLeft(minutes) : null,
    ].filter(Boolean).join(' · ');
};

export default getResumeLabel;
