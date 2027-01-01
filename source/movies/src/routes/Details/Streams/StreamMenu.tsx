// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import useToast from 'stremio/common/Toast/useToast';
import ensureVideoDownloadUrl from 'stremio/common/ensureVideoDownloadUrl';
import styles from './Stream.less';

type Props = {
    stream: Stream,
    streamingServer: StreamingServer,
    href: string | null,
    target: '_blank' | undefined,
    download: string | undefined,
    menuProps: React.HTMLAttributes<HTMLDivElement>,
    onPlay: () => void,
    onClose: () => void,
    onDownload?: () => void,
    onDownloadSeason?: () => void,
};

type CopyKind = 'streaming' | 'magnet' | 'download';

const COPY_MESSAGES: Record<CopyKind, { success: string, error: string }> = {
    streaming: { success: 'PLAYER_COPY_STREAM_SUCCESS', error: 'PLAYER_COPY_STREAM_ERROR' },
    magnet: { success: 'PLAYER_COPY_MAGNET_LINK_SUCCESS', error: 'PLAYER_COPY_MAGNET_LINK_ERROR' },
    download: { success: 'PLAYER_COPY_DOWNLOAD_LINK_SUCCESS', error: 'PLAYER_COPY_DOWNLOAD_LINK_ERROR' },
};

const StreamMenu = ({ stream, streamingServer, href, target, download, menuProps, onPlay, onClose, onDownload, onDownloadSeason }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const externalPlayer = stream.deepLinks?.externalPlayer;
    const downloadLink = useMemo(() => {
        return ensureVideoDownloadUrl(externalPlayer?.download, [
            streamingServer.baseUrl,
            streamingServer.remoteUrl,
            streamingServer.selected?.transportUrl,
        ]);
    }, [externalPlayer?.download, streamingServer.baseUrl, streamingServer.remoteUrl, streamingServer.selected?.transportUrl]);

    const onPlayClick = useCallback(() => {
        onClose();
        onPlay();
    }, [onClose, onPlay]);

    const onCopy = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        onClose();
        const kind = event.currentTarget.dataset.link as CopyKind;
        const link = kind === 'download' ? downloadLink : externalPlayer?.[kind];
        if (!link) {
            return;
        }

        navigator.clipboard.writeText(link)
            .then(() => {
                toast.show({ type: 'success', title: t(COPY_MESSAGES[kind].success), timeout: 4000 });
            })
            .catch(() => {
                toast.show({ type: 'error', title: t(COPY_MESSAGES[kind].error), timeout: 4000 });
            });
    }, [externalPlayer, downloadLink, onClose, toast, t]);

    const onDownloadClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        onClose();
        onDownload?.();
    }, [onClose, onDownload]);

    const onDownloadSeasonClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        onClose();
        onDownloadSeason?.();
    }, [onClose, onDownloadSeason]);

    const renderOption = (icon: string, label: string, onClick: (event: React.MouseEvent<HTMLDivElement>) => void, link?: CopyKind) => (
        <Button className={styles['menu-option']} title={t(label)} data-link={link} onClick={onClick}>
            <Icon className={styles['menu-icon']} name={icon} />
            <div className={styles['menu-label']}>{t(label)}</div>
        </Button>
    );

    return (
        <div className={styles['menu']} {...menuProps}>
            {stream.description ? <div className={styles['menu-title']}>{stream.description}</div> : null}
            <Button className={styles['menu-option']} title={t('CTX_PLAY')} href={href ?? undefined} target={target} download={download} onClick={onPlayClick}>
                <Icon className={styles['menu-icon']} name={'play'} />
                <div className={styles['menu-label']}>{t('CTX_PLAY')}</div>
            </Button>
            {externalPlayer?.streaming ? renderOption('link', 'CTX_COPY_STREAM_LINK', onCopy, 'streaming') : null}
            {externalPlayer?.magnet ? renderOption('magnet-link', 'CTX_COPY_MAGNET_LINK', onCopy, 'magnet') : null}
            {onDownload && downloadLink ? renderOption('download', 'CTX_DOWNLOAD_VIDEO', onDownloadClick) : null}
            {onDownloadSeason && downloadLink ? renderOption('download', 'CTX_DOWNLOAD_SEASON', onDownloadSeasonClick) : null}
            {downloadLink ? renderOption('link', 'CTX_COPY_VIDEO_DOWNLOAD_LINK', onCopy, 'download') : null}
        </div>
    );
};

export default StreamMenu;
