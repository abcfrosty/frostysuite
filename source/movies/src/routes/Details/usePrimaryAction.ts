// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useModelState, useProfile } from 'stremio/common';
import { getPlayOrder, getSourceLabel, useLastSource, useSources } from 'stremio/glass/sources';
import { toWanted } from 'stremio/glass/sources/wanted';
import type { PrimaryAction } from './Actions';
import useStreamPlay from './Streams/useStreamPlay';
import useAutoPlay from './useAutoPlay';
import useEpisodeNavigation from './useEpisodeNavigation';
import { getEpisodeLabel, getMinutesLeft } from 'stremio/common/format';
import { getEpisodeCode } from 'stremio/routes/Downloads/format';

type ContinueWatchingPreview = {
    items: { _id: string, state: { videoId: string | null }, deepLinks: LibraryItemDeepLinks }[],
};

type Options = {
    metaId: string | undefined,
    metaItem: MetaItemMetaDetails | null,
    video: Video | null,
    videoId: string | null,
    libraryItem: LibraryItem | null,
    streams: MetaDetails['streams'],
    canMarkWatched: boolean,
    selectedSeason: number | null,
    local: DownloadsItem | null,
    contentRef: React.RefObject<HTMLElement>,
};

const compareEpisodes = (a: Video, b: Video) => (a.season! - b.season!) || (a.episode! - b.episode!);

// The episode to go on with: the one after the last watched, or the first one that was never seen.
const getNextEpisode = (metaItem: MetaItemMetaDetails, lastVideoId: string | null | undefined) => {
    const episodes = metaItem.videos
        .filter(({ season, episode, upcoming }) => typeof season === 'number' && season > 0 && typeof episode === 'number' && !upcoming)
        .sort(compareEpisodes);
    const lastIndex = episodes.findIndex(({ id }) => id === lastVideoId);
    if (lastIndex !== -1 && !episodes[lastIndex].watched) {
        return episodes[lastIndex];
    }
    return episodes.slice(lastIndex + 1).find(({ watched }) => !watched) ?? episodes.find(({ watched }) => !watched) ?? episodes[0] ?? null;
};

const usePrimaryAction = ({ metaId, metaItem, video, videoId, libraryItem, streams, canMarkWatched, selectedSeason, local, contentRef }: Options): PrimaryAction | null => {
    const { t } = useTranslation();
    const profile = useProfile();
    const continueWatching = useModelState({ model: 'continue_watching_preview', action: null }) as ContinueWatchingPreview;
    const resumeHref = useMemo(() => {
        return profile.settings.playerType === null ?
            continueWatching.items.find((item) => item._id === metaItem?.id && item.state.videoId === libraryItem?.state.video_id)?.deepLinks.player ?? null
            :
            null;
    }, [profile.settings.playerType, continueWatching.items, metaItem?.id, libraryItem?.state.video_id]);

    const { ranked, loadingCount } = useSources(streams, toWanted(metaItem, video));
    const minutesLeft = getMinutesLeft(libraryItem, videoId);
    const resuming = videoId !== null && minutesLeft !== null;
    const { last, remember } = useLastSource(metaId);
    const choice = useMemo(() => videoId !== null ? getPlayOrder(ranked, last, videoId)[0] ?? null : null, [ranked, last, videoId]);
    const source = choice?.source ?? null;
    const settled = choice !== null && (choice.reason === 'last' || (choice.reason === 'family' && last?.videoId !== videoId));
    const onPlay = useCallback(() => source !== null && remember(source, videoId), [source, videoId, remember]);
    const loading = loadingCount > 0;
    const { href, target, download, play } = useStreamPlay(source?.stream ?? null, profile.settings.playerType, { videoId: video?.id, videoReleased: video?.released, canMarkWatched, onPlay });
    const { openEpisode } = useEpisodeNavigation();
    const { starting, request, cancel } = useAutoPlay({ ready: videoId !== null && metaItem !== null && streams.length > 0, loading, settled, href, play, contentRef });

    const primary = useMemo((): PrimaryAction | null => {
        const current = metaItem?.videos.find((video) => video.id === libraryItem?.state.video_id) ?? null;
        const currentMinutes = current !== null ? getMinutesLeft(libraryItem, current.id) : null;
        const resumeAnotherEpisode = videoId === null && currentMinutes !== null && current?.id !== local?.videoId;
        if (local?.status === 'Finished' && local.deepLinks !== null && !resumeAnotherEpisode) {
            const label = t(local.playbackProgress > 0 ? 'LIBRARY_RESUME' : 'LIBRARY_PLAY');
            return {
                label: typeof local.video?.episode === 'number' ? `${label} ${getEpisodeCode(local.video)}` : label,
                sublabel: local.playbackTimeLeft > 0 ? t('CONTINUE_WATCHING_TIME_LEFT', { minutes: Math.ceil(local.playbackTimeLeft / 60000) }) : null,
                href: local.deepLinks.player,
            };
        }

        if (metaItem === null) {
            return null;
        }

        if (videoId !== null) {
            if (starting) {
                return { icon: null, label: 'Starting', sublabel: 'Cancel', note: source !== null ? getSourceLabel(source) : 'Looking for your source', onClick: cancel };
            }

            const label = t(resuming ? 'LIBRARY_RESUME' : 'LIBRARY_PLAY');
            const sublabel = resuming ? t('CONTINUE_WATCHING_TIME_LEFT', { minutes: minutesLeft }) : null;
            if (source === null) {
                return loading ? { label, sublabel, note: 'Finding sources', onClick: request } : null;
            }

            // The source of last time may still be on its way.
            if (!settled && loading && last !== null) {
                return { label, sublabel, note: last.videoId === videoId ? last.label : getSourceLabel(source), onClick: request };
            }

            return {
                label,
                sublabel,
                note: `${choice?.reason === 'last' ? 'Last used · ' : ''}${getSourceLabel(source)}`,
                href,
                target,
                download,
                onClick: play,
            };
        }

        const next = currentMinutes !== null ? current : getNextEpisode(metaItem, libraryItem?.state.video_id);
        if (next === null || typeof next.deepLinks.metaDetailsStreams !== 'string') {
            return null;
        }

        const label = t(currentMinutes !== null ? 'LIBRARY_RESUME' : 'LIBRARY_PLAY');
        const episode = getEpisodeLabel(next);
        const directHref = currentMinutes !== null ? resumeHref : null;
        return {
            label: episode !== null ? `${label} ${episode}` : label,
            sublabel: currentMinutes !== null ? t('CONTINUE_WATCHING_TIME_LEFT', { minutes: currentMinutes }) : null,
            note: directHref !== null && last?.videoId === next.id ? `Last used · ${last.label}` : null,
            href: directHref,
            onClick: directHref === null ? () => openEpisode(next.deepLinks.metaDetailsStreams, selectedSeason ?? (next.season || null), true) : undefined,
        };
    }, [local, metaItem, videoId, libraryItem, choice, source, settled, last, loading, starting, request, resuming, minutesLeft, href, target, download, play, resumeHref, openEpisode, selectedSeason, t]);

    return primary;
};

export default usePrimaryAction;
