// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const filterInvalidDOMProps = require('filter-invalid-dom-props').default;
const { useNavigateWithOrigin } = require('stremio-router');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { default: ActionMenu } = require('stremio/components/ActionMenu');
const { default: Button } = require('stremio/components/Button');
const { default: Image } = require('stremio/components/Image');
const { default: WatchedBadge } = require('stremio/components/WatchedBadge');
const { default: DownloadedBadge } = require('stremio/components/DownloadedBadge');
const { getInterfacePoint } = require('stremio/common/interfaceScale');
const useBinaryState = require('stremio/common/useBinaryState');
const { default: getMetaDetailsHref } = require('stremio/common/getMetaDetailsHref');
const { ICON_FOR_TYPE, IMDB_LINK_CATEGORY } = require('stremio/common/CONSTANTS');
const useTranslate = require('stremio/common/useTranslate');
const { useOwnRating } = require('stremio/glass/letterboxd/store');
const { default: useWatchlist } = require('stremio/glass/watchlist');
const styles = require('./styles');

const getRating = (links) => {
    const rating = Array.isArray(links) ? Number(links.find((link) => link?.category === IMDB_LINK_CATEGORY)?.name) : NaN;
    return rating > 0 ? rating.toFixed(1) : null;
};

const MetaItem = React.memo(({ className, type, name, caption: customCaption, releaseInfo, links, poster, posterShape, posterChangeCursor, progress, newVideos, options, deepLinks, href: customHref, dataset, optionOnSelect, onDismissClick, onPlayClick, watched, downloaded, dimmed, live, ...props }) => {
    const { t } = useTranslation();
    const { stringWithPrefix } = useTranslate();
    const rating = getRating(links);
    // Their own stars from Letterboxd, which only knows films and a few series.
    const ownRating = useOwnRating(name, Number.parseInt(releaseInfo, 10) || null, type === 'movie' || type === 'series');
    const caption = customCaption ?? [releaseInfo, typeof type === 'string' && type.length > 0 ? stringWithPrefix(type, 'TYPE_') : null].filter(Boolean).join(' · ');
    const artwork = poster && typeof poster === 'object' ? poster : { src: poster, shape: posterShape, changeCursor: posterChangeCursor };
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const [menuOpen, onMenuOpen, onMenuClose] = useBinaryState(false);
    // A right click opens the menu at the mouse, the three dots open it at themselves.
    const [menuAt, setMenuAt] = React.useState(null);
    const onDotsOpen = React.useCallback(() => {
        setMenuAt(null);
        onMenuOpen();
    }, [onMenuOpen]);
    const href = React.useMemo(() => {
        return typeof customHref === 'string' ? customHref : getMetaDetailsHref(deepLinks);
    }, [customHref, deepLinks]);
    const { saved, toggle: toggleSaved } = useWatchlist({ type, name, href, poster: typeof artwork.fallbackSrc === 'string' ? artwork.fallbackSrc : artwork.src, posterShape: artwork.shape });
    // The library and "Continue watching" only have saved titles, there the mark says nothing. Their
    // cards, LibItem, always say whether they can play, with a function or null.
    const showSaved = saved && onPlayClick === undefined;
    const onAuxClick = React.useCallback((event) => {
        if (event.button !== 1 || toggleSaved === null) return;
        event.preventDefault();
        toggleSaved();
    }, [toggleSaved]);
    const metaItemOnClick = React.useCallback((event) => {
        if (typeof props.onClick === 'function') {
            props.onClick(event);
        }

        if (
            !event.defaultPrevented &&
            event.button === 0 &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            (!event.currentTarget.target || event.currentTarget.target === '_self') &&
            typeof href === 'string'
        ) {
            event.preventDefault();
            navigateWithOrigin(href);
        }
    }, [href, navigateWithOrigin, props.onClick]);
    const dismissOnClick = React.useCallback((event) => {
        event.preventDefault();
        event.stopPropagation();
        onDismissClick(event);
    }, [onDismissClick]);
    const playOnClick = React.useCallback((event) => {
        event.preventDefault();
        event.stopPropagation();
        onPlayClick(event);
    }, [onPlayClick]);
    const menuOnSelect = React.useCallback((event) => {
        if (typeof optionOnSelect === 'function') {
            optionOnSelect({
                type: 'select-option',
                value: event.value,
                dataset: dataset,
                reactEvent: event.reactEvent,
                nativeEvent: event.nativeEvent
            });
        }
    }, [dataset, optionOnSelect]);
    const renderIcon = React.useCallback(() => (
        <Icon
            className={styles['placeholder-icon']}
            name={ICON_FOR_TYPE.has(type) ? ICON_FOR_TYPE.get(type) : ICON_FOR_TYPE.get('other')}
        />
    ), [type]);
    const renderPosterFallback = React.useCallback(() => (
        typeof artwork.fallbackSrc === 'string' ?
            <Image className={styles['poster-image']} src={artwork.fallbackSrc} alt={' '} decoding={'async'} renderFallback={renderIcon} />
            :
            renderIcon()
    ), [artwork.fallbackSrc, renderIcon]);
    const hasOptions = Array.isArray(options) && options.length > 0;
    const onContextMenu = React.useCallback((event) => {
        // The open menu is in here too, but not on the page in this place.
        if (!hasOptions || event.ctrlKey || event.shiftKey || !event.currentTarget.contains(event.target)) {
            return;
        }

        event.preventDefault();
        setMenuAt(getInterfacePoint(event));
        onMenuOpen();
    }, [hasOptions, onMenuOpen]);
    return (
        <div className={classnames(className, styles['meta-item-container'], styles[`poster-shape-${artwork.shape}`] || styles['poster-shape-poster'], { 'active': menuOpen, [styles['dimmed']]: dimmed, [styles['has-options']]: hasOptions })} onContextMenu={onContextMenu}>
            <Button title={name} href={href} {...filterInvalidDOMProps(props)} className={styles['meta-item-link']} onClick={metaItemOnClick} onAuxClick={onAuxClick}>
                <div className={classnames(styles['poster-container'], { 'poster-change-cursor': artwork.changeCursor })}>
                    <div className={styles['poster-image-layer']}>
                        <Image
                            className={styles['poster-image']}
                            src={artwork.src}
                            srcSet={artwork.srcSet}
                            alt={' '}
                            decoding={'async'}
                            renderFallback={renderPosterFallback}
                        />
                        {
                            live ?
                                <div className={styles['live-badge-layer']}>
                                    <div className={styles['live-badge-label']}>{t('PLAYER_LIVE', { defaultValue: 'Live' })}</div>
                                </div>
                                :
                                null
                        }
                    </div>
                    {artwork.overlay}
                    {
                        onDismissClick ?
                            <div title={t('LIBRARY_RESUME_DISMISS')} className={styles['dismiss-icon-layer']} onClick={dismissOnClick}>
                                <Icon className={styles['dismiss-icon']} name={'close'} />
                            </div>
                            :
                            null
                    }
                    {
                        onPlayClick ?
                            <div title={t('CONTINUE_WATCHING')} className={styles['play-icon-layer']} onClick={playOnClick}>
                                <Icon className={styles['play-icon']} name={'play'} />
                            </div>
                            :
                            null
                    }
                    {
                        rating !== null || ownRating !== null || showSaved ?
                            <div className={styles['ratings']}>
                                {
                                    ownRating !== null ?
                                        <div className={classnames(styles['rating'], styles['own'])} title={`You gave it ${ownRating} of 5 on Letterboxd`}>
                                            <Icon className={styles['rating-icon']} name={'star'} />
                                            {ownRating}
                                        </div>
                                        :
                                        null
                                }
                                {
                                    rating !== null ?
                                        <div className={styles['rating']}>
                                            <Icon className={styles['rating-icon']} name={'star'} />
                                            {rating}
                                        </div>
                                        :
                                        null
                                }
                                {
                                    showSaved ?
                                        <div className={classnames(styles['rating'], styles['saved'])} title={'On your watchlist'}>
                                            <Icon className={styles['rating-icon']} name={'library'} />
                                        </div>
                                        :
                                        null
                                }
                            </div>
                            :
                            null
                    }
                    {
                        progress > 0 ?
                            <div className={styles['progress-bar-layer']}>
                                <div className={styles['progress-bar']} style={{ width: `${progress}%` }} />
                            </div>
                            :
                            null
                    }
                    {
                        newVideos > 0 ?
                            <div className={styles['new-videos']}>
                                <div className={styles['layer']} />
                                <div className={styles['layer']} />
                                <div className={styles['layer']}>
                                    <Icon className={styles['icon']} name={'add'} />
                                    <div className={styles['label']}>
                                        {newVideos}
                                    </div>
                                </div>
                            </div>
                            :
                            null
                    }
                    {
                        watched ?
                            <WatchedBadge className={styles['watched-icon-layer']} />
                            :
                            null
                    }
                    {
                        downloaded ?
                            <DownloadedBadge className={classnames(styles['downloaded-icon-layer'], { [styles['below-new-videos']]: newVideos > 0 })} />
                            :
                            null
                    }
                </div>
                {
                    (typeof name === 'string' && name.length > 0) || hasOptions ?
                        <div className={classnames(styles['title-bar-container'], { [styles['has-caption']]: caption.length > 0 })}>
                            <div className={styles['title-label']}>
                                {typeof name === 'string' && name.length > 0 ? name : ''}
                            </div>
                            {
                                caption.length > 0 ?
                                    <div className={styles['caption-label']}>{caption}</div>
                                    :
                                    null
                            }
                        </div>
                        :
                        null
                }
            </Button>
            {
                hasOptions ?
                    <ActionMenu
                        className={styles['menu-label-container']}
                        title={name}
                        options={options}
                        open={menuOpen}
                        at={menuAt}
                        onOpen={onDotsOpen}
                        onClose={onMenuClose}
                        onSelect={menuOnSelect}
                        tabIndex={-1}
                    >
                        <Icon className={styles['icon']} name={'more-vertical'} />
                    </ActionMenu>
                    :
                    null
            }
        </div>
    );
});

MetaItem.displayName = 'MetaItem';

MetaItem.propTypes = {
    className: PropTypes.string,
    type: PropTypes.string,
    name: PropTypes.string,
    caption: PropTypes.string,
    releaseInfo: PropTypes.string,
    links: PropTypes.array,
    poster: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.shape({
            src: PropTypes.string,
            srcSet: PropTypes.string,
            fallbackSrc: PropTypes.string,
            shape: PropTypes.oneOf(['poster', 'landscape', 'square']),
            changeCursor: PropTypes.bool,
            overlay: PropTypes.node,
        }),
    ]),
    posterShape: PropTypes.oneOf(['poster', 'landscape', 'square']),
    posterChangeCursor: PropTypes.bool,
    progress: PropTypes.number,
    newVideos: PropTypes.number,
    options: PropTypes.array,
    href: PropTypes.string,
    deepLinks: PropTypes.shape({
        metaDetailsVideos: PropTypes.string,
        metaDetailsStreams: PropTypes.string,
        player: PropTypes.string
    }),
    dataset: PropTypes.object,
    optionOnSelect: PropTypes.func,
    onDismissClick: PropTypes.func,
    onPlayClick: PropTypes.func,
    downloaded: PropTypes.bool,
    dimmed: PropTypes.bool,
    onClick: PropTypes.func,
    watched: PropTypes.bool,
    live: PropTypes.bool
};

module.exports = MetaItem;
