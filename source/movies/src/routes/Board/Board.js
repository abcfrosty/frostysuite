// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { useNotifications, withCoreSuspender, useProfile } = require('stremio/common');
const { default: useDownloads } = require('stremio/common/useDownloads');
const { default: useOnline } = require('stremio/common/useOnline');
const { default: useServerMissing } = require('stremio/glass/server');
const { useRouteActive } = require('stremio/common/useRouteFocused');
const { Button, ContinueWatchingItem, LiveTvContinueWatchingItem, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const { default: useGlassPrefs } = require('stremio/glass/prefs');
const { getShelvedCheck } = require('stremio/glass/home/shelved');
const { default: useLibrary } = require('stremio/glass/home/useLibrary');
const { default: useHomeRows } = require('stremio/glass/home/useHomeRows');
const { default: useAddonRows } = require('stremio/glass/home/useAddonRows');
const { default: useBackground } = require('stremio/glass/home/useBackground');
const { default: getEpisodeItem } = require('stremio/glass/home/episodes');
const { openPick } = require('stremio/glass/movies/pick/store');
const { default: SetupCard } = require('stremio/glass/setup');
const { default: HomeEnd } = require('stremio/glass/home/HomeEnd');
const useBoard = require('./useBoard');
const useContinueWatchingPreview = require('./useContinueWatchingPreview');
const { default: useLiveTvContinueWatching } = require('./useLiveTvContinueWatching');
const { default: Spotlight, Placeholder: SpotlightPlaceholder } = require('./Spotlight');
const { default: useScrolledPast } = require('./Spotlight/useScrolledPast');
const styles = require('./styles');
const { default: StreamingServerWarning } = require('./StreamingServerWarning');

const EditHome = React.lazy(() => import(/* webpackChunkName: "home-edit" */ 'stremio/glass/home/EditHome'));

const ITEM_COMPONENTS = {
    continue: ContinueWatchingItem,
    episodes: ContinueWatchingItem,
    live: LiveTvContinueWatchingItem,
};
const WIDE_ROWS = ['continue', 'episodes'];
const SEE_ALL = {
    downloads: '#/downloads',
    week: '#/discover',
};

const Board = () => {
    const continueWatchingPreview = useContinueWatchingPreview();
    const liveTvContinueWatching = useLiveTvContinueWatching();
    const [board, loadBoardRows, loadNextPage] = useBoard();
    const notifications = useNotifications();
    const profile = useProfile();
    const online = useOnline();
    const active = useRouteActive();
    const [prefs, setPrefs] = useGlassPrefs();
    const [editing, setEditing] = React.useState(false);
    const downloads = useDownloads(false);
    const person = profile.auth?.user?._id ?? null;
    const library = useLibrary(person, active);
    const downloadedTitles = React.useMemo(() => {
        return downloads.titles.filter(({ meta, items }) => meta !== null && items.some(({ status }) => status === 'Finished'));
    }, [downloads.titles]);
    // Another player only opens with a click of its own, so those start on the page with the sources.
    const otherPlayer = profile.settings.playerType !== null;
    const own = React.useMemo(() => {
        const items = continueWatchingPreview.items.map((item) => {
            const download = item.state.videoId !== null ? downloads.itemsByVideoId.get(item.state.videoId) : undefined;
            const downloaded = item.state.videoId !== null ?
                download?.status === 'Finished'
                :
                downloadedTitles.some(({ meta }) => meta.id === item._id);
            return {
                ...item,
                posterShape: 'landscape',
                downloaded,
                playHref: downloaded && download?.deepLinks?.player ? download.deepLinks.player : otherPlayer ? null : undefined,
                dimmed: !online && downloads.canAdd && !downloaded,
            };
        });
        const isShelved = getShelvedCheck();
        const isNew = (item) => (!(item.progress > 0) || isShelved(item)) && notifications.items?.[item._id]?.length > 0;
        return {
            continue: items.filter((item) => !isNew(item) && !isShelved(item)),
            episodes: items.filter(isNew).map((item) => getEpisodeItem(item, notifications.items[item._id])),
            downloads: online ? [] : downloadedTitles.map(({ meta, images, deepLinks }) => ({
                id: meta.id,
                type: meta.type,
                name: meta.name,
                poster: images.poster,
                posterShape: 'poster',
                deepLinks,
            })),
            live: (Array.isArray(liveTvContinueWatching.items) ? liveTvContinueWatching.items : [])
                .map((item) => ({ ...item, posterShape: 'landscape' })),
        };
    }, [continueWatchingPreview.items, notifications, downloadedTitles, downloads.itemsByVideoId, downloads.canAdd, online, otherPlayer, liveTvContinueWatching.items]);
    const addonRows = useAddonRows({ catalogs: board.catalogs, addons: profile.addons, shown: prefs.home.shown, active, loadRange: loadBoardRows });
    // Catalogs picked for the Spotlight in Settings go before the picks of Home.
    const chosen = prefs.spotlight && profile.settings.boardSpotlight?.catalogs?.length > 0 ? board.spotlight : null;
    const chosenItems = chosen?.type === 'Ready' ? chosen.content : null;
    const { rows, entries, spotlightItems, spotlightPending } = useHomeRows({
        person,
        library,
        active,
        online,
        prefs: prefs.home,
        spotlight: prefs.spotlight && !(chosenItems?.length > 0),
        own,
        addonRows,
    });
    const spotlight = chosenItems?.length > 0 ? chosenItems : spotlightItems;
    const spotlightVisible = spotlight.length > 0 || spotlightPending;
    const serverMissing = useServerMissing();
    const showStreamingServerWarning = React.useMemo(() => {
        return serverMissing && (
            isNaN(profile.settings.streamingServerWarningDismissed.getTime()) ||
            profile.settings.streamingServerWarningDismissed.getTime() < Date.now());
    }, [profile.settings, serverMissing]);
    const scrollContainerRef = React.useRef(null);
    const spotlightSentinelRef = React.useRef(null);
    const scrolledPastSpotlight = useScrolledPast(spotlightSentinelRef, scrollContainerRef, spotlight.length > 0);
    useBackground(library, person, online);

    const startEditing = React.useCallback(() => setEditing(true), []);
    const stopEditing = React.useCallback(() => setEditing(false), []);
    React.useEffect(() => {
        if (!active) setEditing(false);
    }, [active]);

    const editButton = React.useMemo(() => (
        <Button className={styles['edit-button']} title={'Edit Home'} role={'button'} onClick={startEditing}>
            <Icon className={styles['icon']} name={'edit'} />
        </Button>
    ), [startEditing]);

    const renderRow = ({ key, id, title, items, pending, index }, position) => {
        const action = position === 0 ? editButton : null;
        const catalog = index !== undefined ? board.catalogs[index] : null;
        if (catalog?.content?.type === 'Err') {
            return catalog.content.content !== 'EmptyContent' ?
                <MetaRow key={key} className={styles['board-row']} title={title} catalog={catalog} message={typeof catalog.content.content === 'string' ? catalog.content.content : catalog.content.content?.message} action={action} />
                :
                null;
        }
        if (pending || (catalog !== null && catalog.content?.type !== 'Ready')) {
            return <MetaRow.Placeholder key={key} className={classnames(styles['board-row'], styles['board-row-poster'])} title={title} />;
        }
        if (catalog !== null) {
            return (
                <MetaRow
                    key={key}
                    className={classnames(styles['board-row'], styles[`board-row-${catalog.content.content[0]?.posterShape}`])}
                    title={title}
                    catalog={catalog}
                    itemComponent={MetaItem}
                    scrollable={true}
                    catalogIndex={index}
                    onLoadNextPage={loadNextPage}
                    hasMore={Boolean(catalog.nextPage)}
                    loadingMore={Boolean(catalog.loadingNextPage)}
                    action={action}
                />
            );
        }
        return (
            <HomeRow
                key={key}
                id={id}
                title={title}
                items={items}
                position={position}
                notifications={notifications}
                deepLinks={id === 'continue' ? continueWatchingPreview.deepLinks : undefined}
                action={action}
            />
        );
    };

    return (
        <div className={styles['board-container']}>
            <MainNavBars className={classnames(styles['board-content-container'], { [styles['with-spotlight']]: spotlightVisible, [styles['scrolled']]: scrolledPastSpotlight })} route={'board'}>
                <div ref={scrollContainerRef} className={styles['board-content']}>
                    {
                        spotlight.length > 0 ?
                            <Spotlight
                                key={spotlight[0].id}
                                className={styles['board-spotlight']}
                                items={spotlight}
                                sentinelRef={spotlightSentinelRef}
                            />
                            :
                            spotlightVisible ?
                                <SpotlightPlaceholder className={styles['board-spotlight']} />
                                :
                                null
                    }
                    {
                        editing ? null :
                            <div className={classnames(styles['board-row'], styles['pick-row'])}>
                                <SetupCard active={active} />
                                <Button className={styles['pick']} title={'Pick something for me'} role={'button'} onClick={openPick}>
                                    <Icon className={styles['icon']} name={'glasses'} />
                                    <span className={styles['question']}>Not sure what to watch?</span>
                                    <span className={styles['answer']}>Pick for me</span>
                                </Button>
                            </div>
                    }
                    {
                        editing ?
                            <React.Suspense fallback={null}>
                                <EditHome className={styles['board-row']} entries={entries} rows={rows} prefs={prefs} onChange={setPrefs} onDone={stopEditing} />
                            </React.Suspense>
                            :
                            rows.map(renderRow)
                    }
                    {!editing ? <HomeEnd empty={rows.length === 0} online={online} onEdit={startEditing} /> : null}
                </div>
            </MainNavBars>
            {
                showStreamingServerWarning ?
                    <StreamingServerWarning className={styles['board-warning-container']} />
                    :
                    null
            }
        </div>
    );
};

const HomeRow = React.memo(({ id, title, items, position, notifications, deepLinks, action }) => {
    const catalog = React.useMemo(() => ({
        items,
        deepLinks: deepLinks ?? (SEE_ALL[id] ? { discover: SEE_ALL[id] } : undefined),
    }), [id, items, deepLinks]);
    const itemComponent = ITEM_COMPONENTS[id] ?? MetaItem;

    return (
        <MetaRow
            className={classnames(styles['board-row'], WIDE_ROWS.includes(id) ? styles['continue-watching-row'] : id === 'live' ? styles['board-row-landscape'] : styles['board-row-poster'])}
            title={title}
            catalog={catalog}
            itemComponent={itemComponent}
            scrollable={true}
            catalogIndex={position}
            notifications={notifications}
            action={action}
        />
    );
});

HomeRow.displayName = 'HomeRow';

HomeRow.propTypes = {
    id: PropTypes.string,
    title: PropTypes.string,
    items: PropTypes.array,
    position: PropTypes.number,
    notifications: PropTypes.object,
    deepLinks: PropTypes.object,
    action: PropTypes.node,
};

const BoardFallback = () => (
    <div className={styles['board-container']}>
        <MainNavBars className={styles['board-content-container']} route={'board'} />
    </div>
);

module.exports = withCoreSuspender(Board, BoardFallback);
