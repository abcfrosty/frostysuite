// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useCore } = require('stremio/core');
const { useModelState, useCoreSuspender } = require('stremio/common');

const map = (player) => ({
    ...player,
    introOutro: player.introOutro ?? null,
    metaItem: player.metaItem !== null && player.metaItem.type === 'Ready' ?
        {
            ...player.metaItem,
            content: {
                ...player.metaItem.content,
                released: new Date(
                    typeof player.metaItem.content.released === 'string' ?
                        player.metaItem.content.released
                        :
                        NaN
                ),
                videos: player.metaItem.content.videos.map((video) => ({
                    ...video,
                    released: new Date(
                        typeof video.released === 'string' ?
                            video.released
                            :
                            NaN
                    ),
                }))
            }
        }
        :
        player.metaItem,
});

const usePlayer = (urlParams) => {
    const core = useCore();
    const { decodeStream } = useCoreSuspender();
    const stream = decodeStream(urlParams.stream);
    const action = React.useMemo(() => {
        if (stream !== null) {
            return {
                action: 'Load',
                args: {
                    model: 'Player',
                    args: {
                        stream,
                        streamRequest: typeof urlParams.streamTransportUrl === 'string' && typeof urlParams.type === 'string' && typeof urlParams.videoId === 'string' ?
                            {
                                base: urlParams.streamTransportUrl,
                                path: {
                                    resource: 'stream',
                                    type: urlParams.type,
                                    id: urlParams.videoId,
                                    extra: []
                                }
                            }
                            :
                            null,
                        metaRequest: typeof urlParams.metaTransportUrl === 'string' && typeof urlParams.type === 'string' && typeof urlParams.id === 'string' ?
                            {
                                base: urlParams.metaTransportUrl,
                                path: {
                                    resource: 'meta',
                                    type: urlParams.type,
                                    id: urlParams.id,
                                    extra: []
                                }
                            }
                            :
                            null,
                        subtitlesPath: typeof urlParams.type === 'string' && typeof urlParams.videoId === 'string' ?
                            {
                                resource: 'subtitles',
                                type: urlParams.type,
                                id: urlParams.videoId,
                                extra: []
                            }
                            :
                            null
                    }
                }
            };
        } else {
            return {
                action: 'Unload'
            };
        }
    }, [urlParams]);

    // The core writes down where somebody is now and then, when they pause and when the player closes, but not when
    // the next film or source takes its place. It also forgets the newest time whenever its library changes, as it
    // does while the next film is looked up. So when one goes, its time is said once more and then written down.
    // This has to stand before the model: then it is said before the next one is loaded.
    const played = React.useRef(false);
    const lastTime = React.useRef(null);
    const loaded = React.useRef(null);
    const goingToNext = React.useRef(false);
    const finish = React.useCallback((leave) => {
        if (!played.current) return;
        played.current = false;
        if (lastTime.current !== null) {
            core.transport.dispatch({ action: 'Player', args: { action: 'TimeChanged', args: lastTime.current } }, 'player');
            lastTime.current = null;
        }
        if (leave) core.transport.dispatch(leave, 'player');
    }, []);
    React.useEffect(() => {
        const before = loaded.current;
        loaded.current = action;
        goingToNext.current = false;
        if (before === null) return;
        const filmOf = ({ args }) => args?.args.metaRequest?.path.id;
        // Another film: the last one is closed, and starts over next time if only its credits were left.
        // Another source or episode of the same one: it goes on from here.
        finish(filmOf(before) === filmOf(action) ?
            { action: 'Player', args: { action: 'PausedChanged', args: { paused: true } } }
            :
            { action: 'Unload' });
    }, [action]);
    // The model unloads by itself when the player closes.
    React.useEffect(() => () => finish(), []);

    const model = useModelState({ model: 'player', action, map });

    // The core only keeps this state for titles in the library. For a direct link it stays null,
    // and choices such as the caption timing would not even show up where they were made.
    const [localStreamState, setLocalStreamState] = React.useState(null);
    React.useEffect(() => {
        setLocalStreamState(null);
    }, [urlParams]);
    const player = React.useMemo(() => (
        model.streamState || !localStreamState ? model : { ...model, streamState: localStreamState }
    ), [model, localStreamState]);

    const videoParamsChanged = React.useCallback((videoParams) => {
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'VideoParamsChanged',
                args: { videoParams }
            }
        }, 'player');
    }, []);
    const syncSubtitles = React.useCallback((args) => {
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'SupporterSubtitlesAutoSync',
                args,
            }
        }, 'player');
    }, []);
    const timeChanged = React.useCallback((time, duration, device) => {
        // live streams have no duration - report 0 instead of skipping the
        // action, otherwise the library item is never updated while watching
        if (typeof time === 'number' && typeof device === 'string') {
            const args = {
                time: Math.max(0, Math.round(time)),
                duration: typeof duration === 'number' ? Math.max(0, Math.round(duration)) : 0,
                device,
            };
            if (args.time > 0 && !goingToNext.current) {
                played.current = true;
                lastTime.current = args;
            }
            core.transport.dispatch({
                action: 'Player',
                args: {
                    action: 'TimeChanged',
                    args
                }
            }, 'player');
        }
    }, []);

    const seek = React.useCallback((time, duration, device) => {
        if (typeof time === 'number' && typeof duration === 'number' && typeof device === 'string') {
            const args = {
                time: Math.max(0, Math.round(time)),
                duration: Math.max(0, Math.round(duration)),
                device,
            };
            if (lastTime.current !== null) lastTime.current = args;
            core.transport.dispatch({
                action: 'Player',
                args: {
                    action: 'Seek',
                    args
                }
            }, 'player');
        }
    }, []);

    const ended = React.useCallback(() => {
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'Ended'
            }
        }, 'player');
    }, []);
    const pausedChanged = React.useCallback((paused) => {
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'PausedChanged',
                args: { paused }
            }
        }, 'player');
    }, []);
    const nextVideo = React.useCallback(() => {
        // The core writes this one down itself, and the next episode already counts from here on.
        goingToNext.current = true;
        played.current = false;
        lastTime.current = null;
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'NextVideo'
            }
        }, 'player');
    }, []);

    // The core answers a moment later. Two changes in that moment must not undo each other.
    const newestStreamState = React.useRef(player.streamState);
    React.useLayoutEffect(() => {
        newestStreamState.current = player.streamState;
    }, [player.streamState]);
    const streamStateChanged = React.useCallback((partialStreamState) => {
        newestStreamState.current = { ...newestStreamState.current, ...partialStreamState };
        setLocalStreamState((state) => ({ ...state, ...partialStreamState }));
        return core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'StreamStateChanged',
                args: {
                    state: newestStreamState.current,
                },
            },
        }, 'player');
    }, []);

    return [player, videoParamsChanged, streamStateChanged, timeChanged, seek, pausedChanged, ended, nextVideo, syncSubtitles];
};

module.exports = usePlayer;
