import React, { memo, useCallback, useRef } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { getInterfacePoint, type Point } from 'stremio/common/interfaceScale';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import ProgressBar from 'stremio/components/ProgressBar';
import StreamBadge from 'stremio/routes/Details/Streams/StreamBadge';
import useStreamPlay from 'stremio/routes/Details/Streams/useStreamPlay';
import { formatResolution, formatSize, getChips, getDetailLabel, getFallbackLabel } from './describe';
import type { Source } from './organize';
import styles from './SourceRow.less';

type PlayOptions = {
    playerType: Settings['playerType'],
    videoId?: string,
    videoReleased?: string | null,
    canMarkWatched: boolean,
    onPlay?: (source: Source) => void,
};

type Props = PlayOptions & {
    source: Source,
    lead?: string,
    lastUsed?: boolean,
    showAddon?: boolean,
    nested?: boolean,
    expanded?: boolean,
    onToggleCopies?: (id: string) => void,
    onMenu: (source: Source, anchor: HTMLElement, at: Point | null) => void,
};

const renderNothing = () => null;

const useSource = ({ source, onMenu, playerType, videoId, videoReleased, canMarkWatched, onPlay }: Props) => {
    const ref = useRef<HTMLDivElement>(null);
    const onStreamPlay = useCallback(() => onPlay?.(source), [onPlay, source]);
    const { play, external, ...link } = useStreamPlay(source.stream, playerType, { videoId, videoReleased, canMarkWatched, onPlay: onStreamPlay });
    const openMenu = useCallback((event?: React.MouseEvent) => {
        // Next to the button that was pressed, at the mouse for a right click, or at the row for a long press.
        const anchor = (event?.type === 'click' ? event.currentTarget : ref.current) as HTMLElement | null;
        if (anchor) {
            onMenu(source, anchor, event?.type === 'mouseup' ? getInterfacePoint(event) : null);
        }
    }, [onMenu, source]);

    return {
        external,
        openMenu,
        rowProps: {
            ref,
            onMouseUp: (event: React.MouseEvent) => {
                if (event.button === 2 || event.ctrlKey) {
                    event.preventDefault();
                    openMenu(event);
                }
            },
            onContextMenu: (event: React.MouseEvent) => {
                if (!event.ctrlKey && !event.shiftKey) {
                    event.preventDefault();
                }
            },
        },
        buttonProps: {
            href: link.href ?? undefined,
            target: link.target,
            download: link.download,
            title: [source.stream.name, source.stream.description].filter(Boolean).join('\n') || source.addonName,
            onClick: play,
            onLongPress: ((event: React.PointerEvent) => {
                if (event.nativeEvent.pointerType !== 'mouse') {
                    openMenu();
                }
            }) as () => void,
        },
    };
};

const MoreButton = ({ onClick }: { onClick: (event: React.MouseEvent) => void }) => (
    <Button className={styles['more']} role={'button'} title={'More options'} aria-label={'More options'} aria-haspopup={'menu'} onClick={onClick}>
        <Icon className={styles['more-icon']} name={'more-horizontal'} />
    </Button>
);

const SourceRow = memo((props: Props) => {
    const { source, lastUsed = false, showAddon = true, nested = false, expanded = false, onToggleCopies } = props;
    const { stream, parsed, alternatives, addonName, hiddenBecause } = source;
    const { external, openMenu, rowProps, buttonProps } = useSource(props);
    const resolution = formatResolution(parsed.resolution);
    const copies = alternatives.length;

    return (
        <div {...rowProps} className={classNames(styles['row'], { [styles['nested']]: nested, [styles['with-addon']]: showAddon })}>
            <Button {...buttonProps} className={styles['main']} data-last-used={lastUsed ? '' : undefined}>
                <div className={styles['quality']}>
                    {
                        stream.thumbnail ?
                            <Image className={styles['thumbnail']} src={stream.thumbnail} alt={''} renderFallback={renderNothing} />
                            :
                            resolution !== null ?
                                resolution
                                :
                                <Icon className={styles['quality-icon']} name={parsed.kind === 'action' ? 'settings' : external ? 'open-in-browser' : 'play'} />
                    }
                </div>
                <div className={styles['details']}>
                    <span className={styles['text']}>{nested ? getFallbackLabel(source) || addonName : getDetailLabel(source)}</span>
                    {stream.badges?.map((badge, index) => <StreamBadge key={index} {...badge} />)}
                    {lastUsed ? <span className={styles['tag']}>Last used</span> : null}
                    {hiddenBecause !== null ? <span className={styles['tag']}>{hiddenBecause}</span> : null}
                </div>
                <div className={styles['facts']}>
                    <span className={classNames(styles['cached'], { [styles['on']]: parsed.cached })} title={parsed.cached ? 'Instant: already cached' : undefined}>
                        {parsed.cached ? <Bolt /> : null}
                    </span>
                    <span className={styles['size']}>{formatSize(parsed.size)}</span>
                    <span className={styles['seeders']} title={parsed.seeders !== null ? `${parsed.seeders} seeders` : undefined}>
                        {parsed.seeders ? <React.Fragment><Icon className={styles['seeders-icon']} name={'person'} />{parsed.seeders}</React.Fragment> : null}
                    </span>
                    {showAddon ? <span className={styles['addon']}>{nested && parsed.tracker !== null ? parsed.tracker : addonName}</span> : null}
                </div>
                {typeof stream.progress === 'number' && stream.progress > 0 ? <ProgressBar className={styles['progress']} value={stream.progress} /> : null}
            </Button>
            {
                copies > 0 && onToggleCopies ?
                    <Button className={classNames(styles['copies'], { [styles['open']]: expanded })} role={'button'} aria-expanded={expanded} title={`Same release from ${copies} more ${copies === 1 ? 'place' : 'places'}`} onClick={() => onToggleCopies(source.id)}>
                        +{copies}
                    </Button>
                    :
                    <span className={styles['copies']} />
            }
            <MoreButton onClick={openMenu} />
        </div>
    );
});

SourceRow.displayName = 'SourceRow';

const Bolt = () => (
    <svg className={styles['bolt']} viewBox={'0 0 24 24'} aria-hidden={'true'}>
        <path d={'M13.5 2 5 13.5h5.5L9.5 22 19 10h-6z'} fill={'currentColor'} />
    </svg>
);

const BestSource = memo((props: Props) => {
    const { source, lead = 'Best match', lastUsed = false, expanded = false, onToggleCopies } = props;
    const { stream, alternatives, addonName } = source;
    const { openMenu, rowProps, buttonProps } = useSource(props);
    const chips = getChips(source);
    const copies = alternatives.length;

    return (
        <div {...rowProps} className={styles['best']}>
            <Button {...buttonProps} className={styles['best-main']} data-last-used={lastUsed ? '' : undefined}>
                <div className={styles['best-play']}>
                    <Icon className={styles['best-icon']} name={'play'} />
                </div>
                <div className={styles['best-info']}>
                    <div className={styles['best-lead']}>{lead}</div>
                    <div className={styles['best-chips']}>
                        {chips.length > 0 ? chips.map((chip) => <span key={chip} className={styles['best-chip']}>{chip}</span>) : <span className={styles['best-name']}>{getFallbackLabel(source) || addonName}</span>}
                        {stream.badges?.map((badge, index) => <StreamBadge key={index} {...badge} />)}
                    </div>
                    <div className={styles['best-release']}>{[addonName, chips.length > 0 ? getFallbackLabel(source) : null].filter(Boolean).join(' · ')}</div>
                </div>
                {typeof stream.progress === 'number' && stream.progress > 0 ? <ProgressBar className={styles['progress']} value={stream.progress} /> : null}
            </Button>
            {
                copies > 0 && onToggleCopies ?
                    <Button className={classNames(styles['copies'], { [styles['open']]: expanded })} role={'button'} aria-expanded={expanded} title={`Same release from ${copies} more ${copies === 1 ? 'place' : 'places'}`} onClick={() => onToggleCopies(source.id)}>
                        +{copies}
                    </Button>
                    :
                    null
            }
            <MoreButton onClick={openMenu} />
        </div>
    );
});

BestSource.displayName = 'BestSource';

export type { PlayOptions };
export { BestSource };
export default SourceRow;
