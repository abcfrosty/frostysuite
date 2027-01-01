// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { useGoBack } from 'stremio-router';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import { getEpisodeLabel } from 'stremio/common/format';
import type { DownloadActions } from 'stremio/common/useDownloads';
import { needsSetup, openSetup } from 'stremio/glass/setup';
import { SourceList, useLastSource, useSources } from 'stremio/glass/sources';
import SourceFilters, { ViewSwitch } from 'stremio/glass/sources/SourceFilters';
import type { Source } from 'stremio/glass/sources';
import type { Wanted } from 'stremio/glass/sources/wanted';
import useSourceView from 'stremio/glass/sources/useSourceView';
import Panel from '../Panel';
import useEpisodeNavigation from '../useEpisodeNavigation';
import Placeholder from '../Placeholder';
import Message from 'stremio/components/Message';
import EpisodePicker from '../EpisodePicker';
import DownloadStream from './DownloadStream';
import styles from './Streams.less';

type Props = {
    streams: MetaDetails['streams'],
    video: Video | null,
    type: string,
    canMarkWatched: boolean,
    metaId?: string,
    videoId?: string | null,
    title?: string,
    downloadItem?: DownloadsItem | null,
    wanted?: Wanted | null,
    onBack?: () => void,
    onEpisodeSearch?: (season: number, episode: number) => void,
    onDownload?: (stream: Stream, addon: Addon, season: boolean) => void,
    downloadActions?: DownloadActions,
};

const Streams = ({ streams, video, type, canMarkWatched, metaId, videoId = null, title, downloadItem = null, wanted = null, onBack, onEpisodeSearch, onDownload, downloadActions }: Props) => {
    const { t } = useTranslation();
    const profile = useProfile();
    const goBack = useGoBack();
    const { openVideos } = useEpisodeNavigation();
    const sources = useSources(streams, wanted);
    const view = useSourceView(sources, video?.id ?? '');
    const { loadingCount, total } = sources;
    const { last, remember } = useLastSource(metaId);
    const onPlay = useCallback((source: Source) => remember(source, videoId), [remember, videoId]);

    const showInstallAddons = !profile || profile.auth === null || (profile.auth?.user?.isNewUser === true && !video?.upcoming);

    const onVideos = useCallback(() => {
        if (video && typeof video.deepLinks.metaDetailsVideos === 'string') {
            openVideos(video);
        } else {
            goBack();
        }
    }, [video, openVideos, goBack]);

    const heading = video !== null || typeof title === 'string' ?
        [video !== null ? getEpisodeLabel(video) : null, title ?? video?.title].filter((part) => typeof part === 'string' && part.length > 0).join(' · ')
        :
        null;

    const installAddons = needsSetup(profile) ?
        <Button className={styles['install-button']} role={'button'} onClick={openSetup}>
            <Icon className={styles['install-icon']} name={'addons'} />
            <div className={styles['install-label']}>Set up sources</div>
        </Button>
        :
        showInstallAddons ?
            <Button className={styles['install-button']} title={t('ADDON_CATALOGUE_MORE')} href={'#/addons'}>
                <Icon className={styles['install-icon']} name={'addons'} />
                <div className={styles['install-label']}>{t('ADDON_CATALOGUE_MORE')}</div>
            </Button>
            :
            null;

    const episodePicker = type === 'series' && typeof onEpisodeSearch === 'function' ?
        <EpisodePicker seriesId={video?.id ?? ''} onSubmit={onEpisodeSearch} />
        :
        null;

    const header = (
        <div className={styles['header']}>
            <div className={classNames(styles['title-row'], { [styles['plain']]: heading === null })}>
                {
                    heading !== null ?
                        <Button className={styles['back-button']} aria-label={t('BACK')} onClick={onBack ?? onVideos}>
                            <Icon className={styles['back-icon']} name={'chevron-back'} />
                        </Button>
                        :
                        null
                }
                <div className={styles['title']} title={heading ?? undefined}>{heading ?? 'Sources'}</div>
                <div className={styles['loading-text']} role={'status'}>
                    {
                        // In the title line, so that it moves nothing in the list.
                        view.outdated ?
                            <Button className={styles['resort']} title={'A better source came in'} onClick={view.release}>Sort again</Button>
                            :
                            loadingCount > 0 ? `${loadingCount} ${t('MOBILE_ADDONS_LOADING')}` : null
                    }
                </div>
                {total > 0 ? <ViewSwitch view={view.view} onSelect={view.setView} /> : null}
            </div>
            {total > 0 || loadingCount > 0 ? <SourceFilters view={view} addons={sources.addons} /> : null}
        </div>
    );

    return (
        <Panel className={styles['streams']} ariaLabel={t('STREAMS')} header={header} resetKey={view.filterKey}>
            {
                downloadItem !== null && downloadActions ?
                    <section className={styles['downloads']} aria-label={t('DOWNLOADS')}>
                        <p className={styles['group-label']}>{t('DOWNLOADS')}</p>
                        <DownloadStream item={downloadItem} actions={downloadActions} />
                    </section>
                    :
                    null
            }
            {
                streams.length === 0 && !downloadItem ?
                    <div className={styles['message']}>
                        {episodePicker}
                        <Message label={profile.features.catalogWeights ? t('CONTENT_SETTINGS_NO_STREAMS_HINT') : t('ERR_NO_ADDONS_FOR_STREAMS')}>{needsSetup(profile) ? installAddons : null}</Message>
                    </div>
                    :
                    total === 0 && loadingCount === 0 && !downloadItem ?
                        <div className={styles['message']}>
                            {episodePicker}
                            {
                                video?.upcoming ?
                                    <div className={styles['upcoming']}>{t('UPCOMING')}...</div>
                                    :
                                    null
                            }
                            <Message label={t('NO_STREAM')}>
                                {installAddons}
                            </Message>
                        </div>
                        :
                        total === 0 ?
                            !downloadItem && <Placeholder variant={'streams'} />
                            :
                            <React.Fragment>
                                <SourceList
                                    key={video?.id}
                                    sources={sources}
                                    view={view}
                                    playerType={profile.settings.playerType}
                                    video={video}
                                    canMarkWatched={canMarkWatched}
                                    videoId={videoId}
                                    last={last}
                                    onPlay={onPlay}
                                    downloaded={downloadItem !== null}
                                    onDownload={onDownload}
                                />
                                {installAddons}
                            </React.Fragment>
            }
        </Panel>
    );
};

export default Streams;
