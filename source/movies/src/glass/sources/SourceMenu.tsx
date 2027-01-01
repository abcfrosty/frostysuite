import React, { useCallback, useEffect } from 'react';
import type { Point } from 'stremio/common/interfaceScale';
import Popup from 'stremio/components/Popup';
import useRouteFocused from 'stremio/common/useRouteFocused';
import useRowMenu from 'stremio/common/useRowMenu';
import useStreamingServer from 'stremio/common/useStreamingServer';
import StreamMenu from 'stremio/routes/Details/Streams/StreamMenu';
import useStreamPlay from 'stremio/routes/Details/Streams/useStreamPlay';
import type { Source } from './organize';
import type { PlayOptions } from './SourceRow';
import styles from './SourceMenu.less';

type Props = PlayOptions & {
    source: Source,
    anchor: HTMLElement,
    at: Point | null,
    onClose: () => void,
    onDownload?: () => void,
    onDownloadSeason?: () => void,
};

// One menu for the whole list. A menu in every row is what made long lists slow to build.
const SourceMenu = ({ source, anchor, at, playerType, videoId, videoReleased, canMarkWatched, onPlay, onClose, onDownload, onDownloadSeason }: Props) => {
    const routeFocused = useRouteFocused();
    const streamingServer = useStreamingServer();
    const { menuProps } = useRowMenu();
    const onStreamPlay = useCallback(() => onPlay?.(source), [onPlay, source]);
    const { href, target, download, play } = useStreamPlay(source.stream, playerType, { videoId, videoReleased, canMarkWatched, onPlay: onStreamPlay });

    useEffect(() => {
        if (!routeFocused) {
            onClose();
        }
    }, [routeFocused, onClose]);

    return (
        <Popup
            open={true}
            portal={true}
            at={at}
            menuClassName={styles['menu']}
            onCloseRequest={onClose}
            renderLabel={({ ref }) => {
                // The row is already on the page, the menu only has to know where it is.
                (ref as React.MutableRefObject<HTMLElement>).current = anchor;
                return null;
            }}
            renderMenu={() => (
                <StreamMenu
                    stream={source.stream}
                    streamingServer={streamingServer}
                    href={href}
                    target={target}
                    download={download}
                    menuProps={menuProps as React.HTMLAttributes<HTMLDivElement>}
                    onPlay={play}
                    onClose={onClose}
                    onDownload={onDownload}
                    onDownloadSeason={onDownloadSeason}
                />
            )}
        />
    );
};

export default SourceMenu;
