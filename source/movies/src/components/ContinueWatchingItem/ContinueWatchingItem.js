// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const { useTranslation } = require('react-i18next');
const { useCore } = require('stremio/core');
const LibItem = require('stremio/components/LibItem');
const { getWidePoster } = require('./artwork');
const { default: getResumeLabel } = require('./getResumeLabel');
const { default: usePlayOn } = require('./usePlayOn');

// `playHref` starts something else than the core would, like a downloaded file. `sourcesHref` is the
// page to start from when there is no source to go on with.
const ContinueWatchingItem = ({ _id, notifications, poster, caption: ownCaption, playHref, sourcesHref, ...props }) => {
    const core = useCore();
    const { t } = useTranslation();
    const artwork = React.useMemo(() => ({
        ...(getWidePoster(poster) ?? { src: poster }),
        fallbackSrc: poster,
        shape: 'landscape',
    }), [poster]);
    const onClick = usePlayOn({
        player: playHref !== undefined ? playHref : props.deepLinks?.player,
        sources: sourcesHref ?? props.deepLinks?.metaDetailsStreams,
    });
    const caption = ownCaption ?? getResumeLabel(props, (minutes) => t('CONTINUE_WATCHING_TIME_LEFT', { minutes }));

    const onDismissClick = React.useCallback((event) => {
        event.preventDefault();
        if (typeof _id === 'string') {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'RewindLibraryItem',
                    args: _id
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'DismissNotificationItem',
                    args: _id
                }
            });
        }
    }, [_id]);

    return (
        <LibItem
            {...props}
            _id={_id}
            poster={artwork}
            caption={caption.length > 0 ? caption : undefined}
            notifications={notifications}
            onClick={onClick}
            onDismissClick={onDismissClick}
        />
    );
};

ContinueWatchingItem.propTypes = {
    _id: PropTypes.string,
    poster: PropTypes.string,
    caption: PropTypes.string,
    playHref: PropTypes.string,
    sourcesHref: PropTypes.string,
    notifications: PropTypes.object,
    deepLinks: PropTypes.shape({
        metaDetailsVideos: PropTypes.string,
        metaDetailsStreams: PropTypes.string,
        player: PropTypes.string
    }),
};

module.exports = React.memo(ContinueWatchingItem);
