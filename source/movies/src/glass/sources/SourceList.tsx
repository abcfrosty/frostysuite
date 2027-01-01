import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import useSeasonDownload from 'stremio/routes/Details/Streams/useSeasonDownload';
import type { Source } from './organize';
import type { Point } from 'stremio/common/interfaceScale';
import SourceMenu from './SourceMenu';
import SourceRow, { BestSource } from './SourceRow';
import type { PlayOptions } from './SourceRow';
import useGrowingList from './useGrowingList';
import getPlayOrder from './playOrder';
import type { LastSource, PlayReason } from './playOrder';
import type { Sources } from './useSources';
import type { SourceView } from './useSourceView';
import styles from './SourceList.less';

type Props = {
    sources: Sources,
    view: SourceView,
    playerType: Settings['playerType'],
    video: Video | null,
    canMarkWatched: boolean,
    videoId: string | null,
    last: LastSource | null,
    downloaded: boolean,
    onPlay?: (source: Source) => void,
    onDownload?: (stream: Stream, addon: Addon, season: boolean) => void,
};

const LEADS: Record<PlayReason, string> = {
    last: 'Last used',
    family: 'Same release as last time',
    best: 'Best match',
};

type FoldProps = {
    label: string,
    open: boolean,
    onToggle: () => void,
    children: React.ReactNode,
};

const Fold = ({ label, open, onToggle, children }: FoldProps) => (
    <div className={styles['fold']}>
        <Button className={styles['fold-button']} role={'button'} activateOnSpace aria-expanded={open} onClick={onToggle}>
            {label}
            <Icon className={classNames(styles['fold-icon'], { [styles['open']]: open })} name={'chevron-down'} />
        </Button>
        {open ? children : null}
    </div>
);

type Line = { key: string, heading: string } | { key: string, source: Source, copies: Source[] };

const SourceList = ({ sources, view, playerType, video, canMarkWatched, videoId, last, downloaded, onPlay, onDownload }: Props) => {
    const [expanded, setExpanded] = useState<string | null>(null);
    const [menu, setMenu] = useState<{ source: Source, anchor: HTMLElement, at: Point | null } | null>(null);
    const [hiddenOpen, setHiddenOpen] = useState<boolean | null>(null);
    const [actionsOpen, setActionsOpen] = useState<boolean | null>(null);
    const seasonDownload = useSeasonDownload();
    const listRef = useRef<HTMLDivElement>(null);

    const ranked = view.view === 'ranked' ? view.ranked : null;
    const best = useMemo(() => {
        return ranked !== null ? getPlayOrder(ranked, last, videoId)[0] ?? null : null;
    }, [ranked, last, videoId]);
    const lastUsedId = useMemo(() => {
        return getPlayOrder(sources.ranked, last, videoId).find(({ reason }) => reason === 'last')?.source.id ?? null;
    }, [sources.ranked, last, videoId]);

    const lines = useMemo(() => view.sections.flatMap(({ key, name, sources }): Line[] => [
        ...(name !== null && sources.some((source) => source !== best?.source) ? [{ key, heading: name }] : []),
        ...sources.filter((source) => source !== best?.source).map((source) => ({ key: source.id, source, copies: source.alternatives })),
    ]), [view.sections, best]);
    const { count, endRef } = useGrowingList(lines.length, view.filterKey);

    // Everything the add-ons sent was filtered away: better to show it than an empty list.
    const nothingListed = sources.ranked.length === 0;
    const showHidden = hiddenOpen ?? (nothingListed && sources.loadingCount === 0);
    const showActions = actionsOpen ?? (nothingListed && sources.hidden.length === 0 && sources.loadingCount === 0);

    const groupedByAddon = view.view === 'addon';
    useEffect(() => {
        if (groupedByAddon) {
            listRef.current?.querySelector('[data-last-used]')?.scrollIntoView({ block: 'center' });
        }
    }, [groupedByAddon]);

    const onMenu = useCallback((source: Source, anchor: HTMLElement, at: Point | null) => setMenu({ source, anchor, at }), []);
    const onMenuClose = useCallback(() => setMenu(null), []);
    const onToggleCopies = useCallback((id: string) => setExpanded((current) => current === id ? null : id), []);

    const options: PlayOptions & { onMenu: typeof onMenu } = { playerType, videoId: video?.id, videoReleased: video?.released, canMarkWatched, onPlay, onMenu };
    const showAddon = view.view === 'ranked' && sources.addons.filter(({ count, loading }) => loading || count > 0).length > 1;

    const renderCopies = (source: Source) => expanded === source.id ?
        source.alternatives.map((copy) => <SourceRow key={copy.id} {...options} source={copy} lastUsed={copy.id === lastUsedId} nested={true} />)
        :
        null;

    return (
        <div ref={listRef} className={styles['list']} {...view.listProps}>
            {
                best !== null ?
                    <React.Fragment>
                        <BestSource {...options} source={best.source} lead={LEADS[best.reason]} lastUsed={best.reason === 'last'} expanded={expanded === best.source.id} onToggleCopies={onToggleCopies} />
                        {renderCopies(best.source)}
                    </React.Fragment>
                    :
                    null
            }
            {
                lines.slice(0, count).map((line) => 'heading' in line ?
                    <p key={line.key} className={styles['heading']}>{line.heading}</p>
                    :
                    <React.Fragment key={line.key}>
                        <SourceRow {...options} source={line.source} lastUsed={line.source.id === lastUsedId} showAddon={showAddon} expanded={expanded === line.source.id} onToggleCopies={onToggleCopies} />
                        {renderCopies(line.source)}
                    </React.Fragment>
                )
            }
            {endRef !== null ? <div key={count} ref={endRef} className={styles['end']} /> : null}
            {
                sources.hidden.length > 0 ?
                    <Fold label={showHidden ? `Hide ${sources.hidden.length} hidden` : `Show ${sources.hidden.length} hidden`} open={showHidden} onToggle={() => setHiddenOpen(!showHidden)}>
                        {sources.hidden.map((source) => <SourceRow key={source.id} {...options} source={source} showAddon={showAddon} />)}
                    </Fold>
                    :
                    null
            }
            {
                sources.actions.length > 0 ?
                    <Fold label={`Add-on actions (${sources.actions.length})`} open={showActions} onToggle={() => setActionsOpen(!showActions)}>
                        {sources.actions.map((source) => <SourceRow key={source.id} {...options} source={source} />)}
                    </Fold>
                    :
                    null
            }
            {
                menu !== null ?
                    <SourceMenu
                        {...options}
                        source={menu.source}
                        anchor={menu.anchor}
                        at={menu.at}
                        onClose={onMenuClose}
                        onDownload={onDownload && !downloaded ? () => onDownload(menu.source.stream, menu.source.addon, false) : undefined}
                        onDownloadSeason={
                            onDownload && menu.source.stream.behaviorHints?.bingeGroup && typeof video?.season === 'number' && !seasonDownload.pending ?
                                () => {
                                    seasonDownload.start();
                                    onDownload(menu.source.stream, menu.source.addon, true);
                                }
                                :
                                undefined
                        }
                    />
                    :
                    null
            }
        </div>
    );
};

export default SourceList;
