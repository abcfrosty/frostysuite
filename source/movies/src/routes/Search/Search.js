// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { Navigate } = require('react-router');
const { useSearchParams } = require('react-router-dom');
const { default: Icon } = require('@stremio/stremio-icons/react');
const useProfile = require('stremio/common/useProfile');
const { withCoreSuspender } = require('stremio/common');
const { Button, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const { openSearch, useSearchOverlay } = require('stremio/glass/Search');
const { targetOf } = require('stremio/glass/Search/target');
const { default: Card } = require('stremio/glass/movies/browse/Card');
const { default: useOpenTitle } = require('stremio/glass/movies/browse/useOpenTitle');
const { createSeenCheck, loadSeen } = require('stremio/glass/movies/seen');
const { default: useAnswer } = require('stremio/glass/movies/useAnswer');
const useSearch = require('./useSearch');
const styles = require('./styles');

const NO_CATALOGS = [];

const captionOf = ({ year, kind, rating }) => [year, kind === 'movie' ? 'Movie' : 'Series', rating ? `★ ${rating.toFixed(1)}` : null].filter(Boolean).join('  ·  ');

const SearchField = ({ query }) => (
    <Button className={styles['search-field']} role={'button'} aria-haspopup={'dialog'} title={'Search ( / )'} onClick={() => openSearch(query ?? '')}>
        <Icon className={styles['icon']} name={'search'} />
        <div className={classnames(styles['label'], { [styles['empty']]: !query })}>{query || 'A title, a name, or what you are in the mood for'}</div>
    </Button>
);

SearchField.propTypes = {
    query: PropTypes.string,
};

const Search = () => {
    const [queryParams] = useSearchParams();
    const { open } = useSearchOverlay();
    const { addons } = useProfile();
    const query = (queryParams.get('search') || queryParams.get('query') || '').trim() || null;
    const { answer, loading } = useAnswer(query ?? '');
    const { open: openTitle, opening } = useOpenTitle();
    const [isSeen, setIsSeen] = React.useState(createSeenCheck);
    const [liveSearch, loadSearchRows] = useSearch(queryParams, open);

    // The overlay searches in the same place in core, so keep showing our own last results under it.
    const ownSearchRef = React.useRef(liveSearch);
    if (!open) {
        ownSearchRef.current = liveSearch;
    }
    const search = ownSearchRef.current;

    // The add-ons that come with Stremio are left out: movies and series are found by the app itself,
    // and nobody asked for YouTube channels or public domain films.
    const own = React.useMemo(() => new Set((addons ?? []).filter(({ flags }) => !flags?.official && !flags?.protected).map(({ manifest }) => manifest.id)), [addons]);
    const answered = query !== null && search.selected?.extra.some(([name, value]) => name === 'search' && value === query);
    const catalogs = (answered && search.catalogs) || NO_CATALOGS;
    const wanted = catalogs.map(({ addon }, index) => own.has(addon.manifest.id) ? index : -1).filter((index) => index !== -1).join();
    React.useEffect(() => {
        if (wanted.length > 0 && !open) wanted.split(',').map(Number).forEach((index) => loadSearchRows({ start: index, end: index }));
    }, [wanted, query, open, loadSearchRows]);
    const rows = catalogs.filter(({ addon, content }) => own.has(addon.manifest.id) && content?.type === 'Ready' && content.content.length > 0);

    React.useEffect(() => {
        if (query === null) {
            openSearch();
        }
    }, [query]);
    React.useEffect(() => {
        let alive = true;
        loadSeen(0).then(() => alive && setIsSeen(createSeenCheck));
        return () => {
            alive = false;
        };
    }, []);

    if (query !== null && !loading && answer !== null) {
        // "Brad Pitt" on the page of a film leads to everything he made, a description to Discover.
        const target = targetOf(query, answer);
        if (!target.startsWith('/search')) return <Navigate to={target} replace={true} />;
    }

    const titles = answer?.titles ?? [];
    return (
        <MainNavBars className={styles['search-container']} route={'search'} query={query}>
            <div className={styles['search-page']}>
                <SearchField query={query} />
                <div className={styles['search-content']}>
                    {
                        query !== null && !loading && titles.length === 0 && rows.length === 0 ?
                            <div className={styles['message']}>{answer?.failed ? 'That did not load. Check the internet connection and try again.' : `Nothing found for "${query}".`}</div>
                            :
                            null
                    }
                    {
                        query !== null ?
                            <div className={classnames(styles['titles'], { [styles['stale']]: loading })}>
                                {titles.map((title) => (
                                    <Card key={title.key} title={title} caption={captionOf(title)} seen={isSeen(title)} opening={opening === title.key} onOpen={openTitle} />
                                ))}
                            </div>
                            :
                            null
                    }
                    {rows.map((catalog, index) => (
                        <MetaRow key={index} className={classnames(styles['search-row'], 'animation-fade-in')} catalog={catalog} itemComponent={MetaItem} scrollable={true} />
                    ))}
                </div>
            </div>
        </MainNavBars>
    );
};

const SearchFallback = () => {
    const [queryParams] = useSearchParams();
    return <MainNavBars className={styles['search-container']} route={'search'} query={queryParams.get('search') ?? queryParams.get('query')} />;
};

module.exports = withCoreSuspender(Search, SearchFallback);
