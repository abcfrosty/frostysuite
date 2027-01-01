// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const { useLocation, useParams, useNavigate } = require('react-router');
const { useSearchParams } = require('react-router-dom');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const NotFound = require('stremio/routes/NotFound');
const { useProfile, useNotifications, useOnScrollToBottom, withCoreSuspender } = require('stremio/common');
const { default: toPath } = require('stremio-router/toPath');
const { Button, DelayedRenderer, Chips, MainNavBars, LibItem, MultiselectMenu } = require('stremio/components');
const { default: useGradualCount } = require('stremio/components/MetaItem/useGradualCount');
const { default: Placeholder } = require('./Placeholder');
const { getShelvedCheck } = require('stremio/glass/home/shelved');
const useLibrary = require('./useLibrary');
const useSelectableInputs = require('./useSelectableInputs');
const { default: Empty } = require('stremio/glass/Empty');
const { default: Tabs } = require('./Tabs');
const { default: Watched } = require('./Watched');
const styles = require('./styles');

const SCROLL_TO_BOTTOM_TRESHOLD = 400;

function withModel(Library) {
    const LibraryWithModel = () => {
        const location = useLocation();
        const [queryParams] = useSearchParams();
        const model = React.useMemo(() => {
            return typeof location.pathname === 'string' ?
                location.pathname.match('/library') ?
                    'library'
                    :
                    location.pathname.match('/continuewatching') ?
                        'continue_watching'
                        :
                        null
                :
                null;
        }, [location?.pathname]);

        if (model === null) return <NotFound />;
        if (model === 'library' && queryParams.get('show') === 'watched') return <Watched />;

        return <Library model={model} />;
    };
    LibraryWithModel.displayName = 'LibraryWithModel';
    return LibraryWithModel;
}

const Library = ({ model }) => {
    const { type } = useParams();
    const urlParams = React.useMemo(() => ({
        type
    }), [type]);
    const [queryParams] = useSearchParams();
    const navigate = useNavigate();
    const { t } = useTranslation();
    const profile = useProfile();
    const notifications = useNotifications();
    const [allOfLibrary, loadNextPage] = useLibrary(model, urlParams, queryParams);
    const library = React.useMemo(() => {
        if (model !== 'continue_watching') return allOfLibrary;
        const isShelved = getShelvedCheck();
        return { ...allOfLibrary, catalog: allOfLibrary.catalog.filter((item) => !isShelved(item)) };
    }, [model, allOfLibrary]);
    const [typeChips, sortSelect, hasNextPage] = useSelectableInputs(library);
    const shownCount = useGradualCount(library.catalog.length, library.selected?.type);
    const scrollContainerRef = React.useRef(null);
    const onScrollToBottom = React.useCallback(() => {
        if (hasNextPage) {
            loadNextPage();
        }
    }, [hasNextPage, loadNextPage]);
    const onScroll = useOnScrollToBottom(onScrollToBottom, SCROLL_TO_BOTTOM_TRESHOLD);
    React.useLayoutEffect(() => {
        if (scrollContainerRef.current !== null && library.selected && library.selected.request.page === 1 && library.catalog.length !== 0) {
            scrollContainerRef.current.scrollTop = 0;
        }
    }, [profile.auth, library.selected]);
    React.useEffect(() => {
        if (!library.selected?.type && typeChips.selected.length > 0) {
            navigate(toPath(typeChips.selected[0]));
        }
    }, [typeChips.selected, library.selected]);
    return (
        <MainNavBars className={styles['library-container']} route={model}>
            {
                profile.auth !== null || library.catalog.length > 0 ?
                    <div className={styles['library-content']}>
                        <div className={styles['selectable-inputs-container']}>
                            {model === 'library' ? <Tabs selected={'watchlist'} type={type} /> : null}
                            <div className={styles['type-chips']}>
                                <Chips type={'chip'} {...typeChips} />
                            </div>
                            <MultiselectMenu {...sortSelect} className={styles['sort-select']} />
                        </div>
                        {
                            profile.auth === null ?
                                <div className={styles['guest-note']}>
                                    Kept on this PC only. <Button className={styles['guest-log-in']} href={'#/intro?form=login'}>Log in</Button>
                                </div>
                                :
                                null
                        }
                        {
                            library.selected === null ?
                                <DelayedRenderer delay={500}>
                                    <Empty icon={'library'} title={model === 'library' ? t('LIBRARY_NOT_LOADED') : t('BOARD_CONTINUE_WATCHING_NOT_LOADED')} />
                                </DelayedRenderer>
                                :
                                library.catalog.length === 0 ?
                                    <Empty icon={'library'} title={model === 'library' ? 'Nothing on your watchlist yet' : 'Nothing to continue'} text={model === 'library' ? 'Middle click any poster to put it here.' : 'Anything you stop halfway waits here.'} />
                                    :
                                    <div ref={scrollContainerRef} className={classnames(styles['meta-items-container'], 'animation-fade-in')} onScroll={onScroll}>
                                        {
                                            library.catalog.slice(0, shownCount).map((libItem) => (
                                                <LibItem
                                                    {...libItem}
                                                    key={libItem._id}
                                                    className={styles['meta-item']}
                                                    notifications={notifications}
                                                    removable={model === 'library'}
                                                    detailsVideosFirst={model === 'library'}
                                                />
                                            ))
                                        }
                                    </div>
                        }
                    </div>
                    :
                    <div className={styles['library-content']}>
                        {
                            model === 'library' ?
                                <div className={styles['selectable-inputs-container']}>
                                    <Tabs selected={'watchlist'} />
                                </div>
                                :
                                null
                        }
                        <Placeholder model={model} />
                    </div>
            }
        </MainNavBars>
    );
};

Library.propTypes = {
    model: PropTypes.oneOf(['library', 'continue_watching']),
};

const LibraryFallback = ({ model }) => (
    <MainNavBars className={styles['library-container']} route={model} />
);

LibraryFallback.propTypes = Library.propTypes;

module.exports = withModel(withCoreSuspender(Library, LibraryFallback));
