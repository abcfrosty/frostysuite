// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const debounce = require('lodash.debounce');
const { useTranslation } = require('react-i18next');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const { getInterfaceScale } = require('stremio/common/interfaceScale');
const { useClock } = require('stremio/glass/player/clock');
const { Button, Slider } = require('stremio/components');
const formatTime = require('./formatTime');
const { default: TimeLabel } = require('./TimeLabel');
const { default: SeekPop } = require('./SeekPop');
const { default: lazyPart } = require('stremio/glass/player/lazyPart');
const styles = require('./styles');

const SeekPreview = lazyPart(() => import('stremio/glass/media/SeekPreview'));

// Dragging this far above the timeline starts picking in fine steps, coming back this close ends it.
const FINE_FROM = 60;
const FINE_UNTIL = 30;
const FINE_SPEED = 0.1;

const formatLiveDelay = (delay) => `−${formatTime(Math.max(0, delay))}`;

const SeekBar = ({ className, clock, requestedTime, duration, onSeekRequested, onPlayRequested, introOutro, playbackSpeed, live, seekable, paused, buffering, previews }) => {
    const { t } = useTranslation();
    const clockTime = useClock(clock, ({ time }) => time);
    const buffered = useClock(clock, ({ buffered }) => buffered);
    const liveTiming = useClock(clock, ({ live }) => live);
    const time = requestedTime ?? clockTime;
    const minimum = live && seekable ? liveTiming?.start ?? 0 : 0;
    const maximum = live ? seekable ? liveTiming?.end ?? 100 : 100 : duration;
    const disabled = !seekable || !Number.isFinite(time) || !Number.isFinite(maximum) || maximum <= minimum;
    const routeFocused = useRouteFocused();
    const sliderRef = React.useRef(null);
    const [seekTime, setSeekTime] = React.useState(null);
    const [hover, setHover] = React.useState(null);
    const [drag, setDrag] = React.useState(null);
    const [fine, setFine] = React.useState(false);
    const anchor = React.useRef(null);
    const dragged = React.useRef(null);
    const displayedTime = seekTime !== null ? seekTime : time;
    const behindLive = live && seekable && Number.isFinite(displayedTime) && maximum - displayedTime > (liveTiming?.tolerance ?? 0);
    const currentTime = live && !behindLive ? maximum : displayedTime;

    const resetTimeDebounced = React.useCallback(debounce(() => {
        setSeekTime(null);
    }, 1500), []);
    const getPlace = (time) => {
        const { x, y, width } = sliderRef.current.getBoundingClientRect();
        const scale = getInterfaceScale();
        return { x: (x + (time - minimum) / (maximum - minimum) * width) / scale, y: y / scale };
    };
    const endDrag = React.useCallback(() => {
        anchor.current = null;
        dragged.current = null;
        setFine(false);
        setDrag(null);
    }, []);
    // Runs before the slider handles the same movement: the slider only knows left and right.
    const onPointerDownCapture = React.useCallback((event) => {
        endDrag();
        if (event.button === 0 && !disabled) dragged.current = { pointerId: event.pointerId, time: null };
    }, [disabled, endDrag]);
    const onPointerMoveCapture = React.useCallback((event) => {
        if (dragged.current?.pointerId !== event.pointerId || live || disabled) return;

        const { x, y, width } = sliderRef.current.getBoundingClientRect();
        const above = (y - event.clientY) / getInterfaceScale();
        const range = maximum - minimum;
        if (anchor.current === null && above > FINE_FROM) {
            const time = minimum + Math.min(Math.max((event.clientX - x) / width, 0), 1) * range;
            anchor.current = { x: event.clientX, time };
            setFine(true);
        } else if (anchor.current !== null && above < FINE_UNTIL) {
            anchor.current = null;
            setFine(false);
        }
        dragged.current.time = anchor.current === null ? null :
            Math.min(Math.max(anchor.current.time + (event.clientX - anchor.current.x) / width * range * FINE_SPEED, minimum), maximum);
    }, [live, disabled, minimum, maximum]);
    const onSlide = React.useCallback((sliderTime) => {
        const time = dragged.current?.time ?? sliderTime;
        resetTimeDebounced.cancel();
        setHover(null);
        setSeekTime(time);
        setDrag({ time });
    }, []);
    const onMouseMove = React.useCallback((event) => {
        if (disabled || sliderRef.current === null) {
            return;
        }

        const { x, y, width } = sliderRef.current.getBoundingClientRect();
        const position = Math.min(Math.max((event.clientX - x) / width, 0), 1);
        const scale = getInterfaceScale();
        setHover({ time: minimum + position * (maximum - minimum), position, x: (x + position * width) / scale, y: y / scale });
    }, [disabled, minimum, maximum]);
    const onMouseLeave = React.useCallback(() => {
        setHover(null);
    }, []);
    const onComplete = React.useCallback((sliderTime) => {
        const time = dragged.current?.time ?? sliderTime;
        endDrag();
        resetTimeDebounced();
        setSeekTime(time);
        if (typeof onSeekRequested === 'function') {
            onSeekRequested(time);
        }
    }, [onSeekRequested]);
    const goLive = () => {
        if (disabled) return;
        onComplete(maximum);
        if (typeof onPlayRequested === 'function') onPlayRequested();
    };
    const onCancel = React.useCallback(() => {
        resetTimeDebounced.cancel();
        setSeekTime(null);
        setHover(null);
        endDrag();
    }, [resetTimeDebounced, endDrag]);
    React.useLayoutEffect(() => {
        if (!routeFocused || disabled) {
            onCancel();
        }
    }, [routeFocused, disabled, onCancel]);
    React.useEffect(() => {
        return () => {
            resetTimeDebounced.cancel();
        };
    }, []);
    const pop = disabled ? null : drag !== null ? { time: drag.time, ...getPlace(drag.time) } : seekTime === null ? hover : null;
    return (
        <div className={classnames(className, styles['seek-bar-container'], { 'active': seekTime !== null })}>
            <div className={classnames(styles['label'], styles['current'])}>
                {
                    live ?
                        behindLive ? <span className={styles['live-delay']}>{formatLiveDelay(maximum - displayedTime)}</span> :
                            <div className={classnames(styles['live-badge-layer'], { [styles['at-live']]: paused === false && !buffering })}>
                                <div className={styles['live-badge-label']}>{t('PLAYER_LIVE')}</div>
                            </div>
                        :
                        formatTime(currentTime, duration)
                }
            </div>
            <div ref={sliderRef} className={styles['slider-wrapper']} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave} onPointerDownCapture={onPointerDownCapture} onPointerMoveCapture={onPointerMoveCapture}>
                {
                    hover !== null && seekTime === null && !disabled ?
                        <div className={styles['hover-line']} style={{ transform: `translateX(${hover.position * 100}%)` }} />
                        :
                        null
                }
                <Slider
                    label={t('PLAYER_SEEK', { defaultValue: 'Position in the video' })}
                    valueText={live ? undefined : formatTime(currentTime, duration)}
                    className={classnames(styles['slider'], { 'active': seekTime !== null, [styles['live-slider']]: live })}
                    value={
                        !disabled ?
                            currentTime
                            :
                            live ?
                                maximum
                                :
                                0
                    }
                    buffered={
                        live ?
                            null
                            :
                            buffered
                    }
                    minimumValue={minimum}
                    maximumValue={maximum}
                    disabled={disabled}
                    onSlide={onSlide}
                    onComplete={onComplete}
                    onCancel={onCancel}
                    introOutro={introOutro}
                />
                {
                    pop !== null ?
                        <SeekPop
                            x={pop.x}
                            y={pop.y}
                            label={live ? maximum - pop.time <= (liveTiming?.tolerance ?? 0) ? t('PLAYER_LIVE') : formatLiveDelay(maximum - pop.time) : formatTime(pop.time, duration)}
                            dragging={drag !== null}
                            large={fine}
                            body={sliderRef.current?.ownerDocument.body ?? document.body}
                        >
                            {previews && !live ? <SeekPreview timeMs={Math.round(pop.time)} large={fine} /> : null}
                        </SeekPop>
                        :
                        null
                }
            </div>
            {live ?
                <div className={styles['live-action']}>
                    {seekable && (behindLive || paused) && <Button className={styles['go-live']} role={'button'} onClick={goLive}>{t('PLAYER_GO_LIVE', { defaultValue: 'Go live' })}</Button>}
                </div>
                : <TimeLabel duration={duration} currentTime={currentTime} playbackSpeed={playbackSpeed} />}
        </div>
    );
};

SeekBar.propTypes = {
    className: PropTypes.string,
    clock: PropTypes.object,
    requestedTime: PropTypes.number,
    duration: PropTypes.number,
    onSeekRequested: PropTypes.func,
    onPlayRequested: PropTypes.func,
    introOutro: PropTypes.shape({
        intro: PropTypes.shape({
            from: PropTypes.number,
            to: PropTypes.number,
        }),
        outro: PropTypes.number,
    }),
    playbackSpeed: PropTypes.number,
    live: PropTypes.bool,
    seekable: PropTypes.bool,
    paused: PropTypes.bool,
    buffering: PropTypes.bool,
    previews: PropTypes.bool,
};

module.exports = SeekBar;
