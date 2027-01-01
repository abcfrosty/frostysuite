// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { formatSpeed } = require('stremio/glass/player/speed');
const { BottomSheet, Button } = require('stremio/components');
const { useServices } = require('stremio/services');
const SeekBar = require('./SeekBar');
const VolumeSlider = require('./VolumeSlider');
const { default: SizeGrip } = require('./SizeGrip');
const { default: GlassIcon } = require('stremio/glass/icons');
const { default: useGlassPrefs } = require('stremio/glass/prefs');
const styles = require('./styles');
const screenSizes = require('stremio/common/screen-sizes.less');
const { useMediaQuery, usePlatform } = require('stremio/common');
const { t } = require('i18next');

const groupsOf = (bar) => [...bar.querySelectorAll('[data-bar-group]')];

// The bar itself only has what people press all the time. These wait behind the three dots.
const PANELS = [
    { name: 'night', icon: 'night', label: 'Night' },
    { name: 'clip', icon: 'trailer', label: 'Clip', title: 'Save a moment' },
    { name: 'link', icon: 'friends', plainIcon: 'person-outline', label: 'Share' },
];

const BarButton = ({ className, icon, label, disabled, pressed, anchor, children, ...props }) => (
    <Button
        className={classnames(className, styles['control-bar-button'], { 'disabled': disabled })}
        title={label}
        aria-label={label}
        aria-expanded={pressed}
        aria-disabled={disabled}
        tabIndex={-1}
        {...props}
    >
        <div className={classnames(styles['face'], { [styles['pressed']]: pressed, 'menu-anchor': anchor })}>
            {icon === 'friends' ? <GlassIcon className={styles['icon']} name={icon} /> : icon ? <Icon className={styles['icon']} name={icon} /> : null}
            {children}
        </div>
        <div className={styles['caption']}>{label}</div>
    </Button>
);

BarButton.propTypes = {
    className: PropTypes.string,
    icon: PropTypes.string,
    label: PropTypes.string,
    disabled: PropTypes.bool,
    pressed: PropTypes.bool,
    anchor: PropTypes.bool,
    children: PropTypes.node,
};

const ButtonsMenu = ({ open, onClose, menusHidden, children }) => {
    const compact = useMediaQuery(`(max-width: ${screenSizes.minimum})`) && !menusHidden;

    React.useEffect(() => {
        if (!compact && open) onClose();
    }, [compact, open, onClose]);

    if (!compact) {
        return <div className={styles['control-bar-buttons-menu-container']}>{children}</div>;
    }

    return (
        <BottomSheet className={styles['more-sheet']} ariaLabel={t('MORE')} show={open} onCloseRequest={onClose}>
            <div className={styles['control-bar-container']}>
                <div className={styles['control-bar-buttons-container']}>{children}</div>
            </div>
        </BottomSheet>
    );
};

ButtonsMenu.propTypes = {
    open: PropTypes.bool,
    onClose: PropTypes.func,
    menusHidden: PropTypes.bool,
    children: PropTypes.node,
};

const ControlBar = React.memo(React.forwardRef(({
    className,
    paused,
    clock,
    seekTime,
    duration,
    volume,
    muted,
    playbackSpeed,
    pictureInPicture,
    pictureInPictureSupported,
    captionsAvailable,
    subtitlesLoading,
    audioTracks,
    metaItem,
    nextVideo,
    stream,
    introOutro,
    onPlayRequested,
    onPauseRequested,
    onNextVideoRequested,
    onMuteRequested,
    onUnmuteRequested,
    onVolumeChangeRequested,
    onSeekRequested,
    onSeekStepRequested,
    seekStep,
    openMenu,
    hidden,
    onToggleSubtitlesMenu,
    onToggleAudioMenu,
    onToggleSpeedMenu,
    onToggleSideDrawer,
    onToggleOptionsMenu,
    onTogglePanel,
    onLargestChanged,
    shellCastSupported,
    onToggleCastDevicesMenu,
    live,
    seekable,
    buffering,
    onTogglePictureInPicture,
    menusHidden,
    container,
    buttonsMenuOpen,
    onToggleButtonsMenu,
    onCloseButtonsMenu,
    onTouchEnd,
    ...props
}, ref) => {
    const { chromecast } = useServices();
    const barRef = React.useRef(null);
    React.useImperativeHandle(ref, () => barRef.current, []);
    const platform = usePlatform();
    const [chromecastServiceActive, setChromecastServiceActive] = React.useState(() => chromecast.active);
    const onSubtitlesButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.subtitlesMenuClosePrevented = true;
    }, []);
    const onAudioButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.audioMenuClosePrevented = true;
    }, []);
    const onSpeedButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.speedMenuClosePrevented = true;
    }, []);
    const onVideosButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.videosMenuClosePrevented = true;
    }, []);
    const onOptionsButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.optionsMenuClosePrevented = true;
    }, []);
    const onPanelButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.panelMenuClosePrevented = true;
    }, []);
    const onCastDevicesButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.castDevicesMenuClosePrevented = true;
    }, []);
    const onPlayPauseButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.liveSyncMenuClosePrevented = true;
    }, []);
    const onPlayPauseButtonClick = React.useCallback(() => {
        if (paused) {
            if (typeof onPlayRequested === 'function') {
                onPlayRequested();
            }
        } else {
            if (typeof onPauseRequested === 'function') {
                onPauseRequested();
            }
        }
    }, [paused, onPlayRequested, onPauseRequested]);
    const onNextVideoButtonClick = React.useCallback(() => {
        if (nextVideo !== null && typeof onNextVideoRequested === 'function') {
            onNextVideoRequested();
        }
    }, [nextVideo, onNextVideoRequested]);
    const onMuteButtonClick = React.useCallback(() => {
        if (muted) {
            if (typeof onUnmuteRequested === 'function') {
                onUnmuteRequested();
            }
        } else {
            if (typeof onMuteRequested === 'function') {
                onMuteRequested();
            }
        }
    }, [muted, onMuteRequested, onUnmuteRequested]);
    const castButtonDisabled = platform.shell.active ? !shellCastSupported : !chromecastServiceActive;
    const onChromecastButtonClick = React.useCallback(() => {
        if (platform.shell.active) {
            if (shellCastSupported && typeof onToggleCastDevicesMenu === 'function') {
                onToggleCastDevicesMenu();
            }
            return;
        }
        if (castButtonDisabled) {
            return;
        }
        chromecast.transport.requestSession();
    }, [castButtonDisabled, platform.shell.active, shellCastSupported, onToggleCastDevicesMenu]);
    React.useEffect(() => {
        const onStateChanged = () => {
            setChromecastServiceActive(chromecast.active);
        };
        chromecast.on('stateChanged', onStateChanged);
        return () => {
            chromecast.off('stateChanged', onStateChanged);
        };
    }, []);
    const compact = useMediaQuery(`(max-width: ${screenSizes.minimum})`);
    const speedShown = compact || playbackSpeed !== null && playbackSpeed !== 1;
    const castShown = !castButtonDisabled && (compact || !platform.shell.active);
    // The button whose menu is open, or was last: a closing menu stays above it while it fades.
    // Menus without a button of their own come from the options.
    const lastMenu = React.useRef(null);
    if (openMenu !== null) {
        lastMenu.current = ['subtitles', 'link', 'scale'].includes(openMenu) || openMenu === 'speed' && speedShown ? openMenu : 'options';
    }
    const menuProps = (name) => ({ pressed: openMenu === name, anchor: lastMenu.current === name });
    const seekSeconds = Math.round(seekStep / 1000);
    const speedLabel = playbackSpeed === null ? '1×' : formatSpeed(playbackSpeed);
    const [{ barSize }] = useGlassPrefs();
    // As large as the window has room for: all buttons side by side, and never more than half the height.
    const [largest, setLargest] = React.useState(100);
    React.useLayoutEffect(() => {
        const bar = barRef.current;
        if (!bar || container) return;
        const view = bar.ownerDocument.defaultView;
        const measure = () => {
            const box = bar.getBoundingClientRect();
            if (box.width === 0) return;
            const zoom = parseFloat(bar.style.zoom) || 1;
            const needed = groupsOf(bar).reduce((sum, group) => [...group.children].reduce((all, child) => {
                const { marginLeft, marginRight } = view.getComputedStyle(child);
                const { width } = child.getBoundingClientRect();
                return width === 0 ? all : all + width / zoom + parseFloat(marginLeft) + parseFloat(marginRight) + 4;
            }, sum), 80);
            const next = Math.max(100, Math.floor(Math.min(bar.parentElement.clientWidth / needed, view.innerHeight / 2 / (box.height / zoom)) * 100));
            setLargest(next);
            onLargestChanged?.(next);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(bar.parentElement);
        groupsOf(bar).forEach((group) => observer.observe(group));
        return () => observer.disconnect();
    }, [container, onLargestChanged]);
    const size = Math.min(barSize, largest) / 100;
    const controlBar = (
        <div className={classnames(className, styles['control-bar-layer'])}>
            <div ref={barRef} {...props} onTouchEnd={onTouchEnd} style={{ zoom: container ? undefined : size }} className={classnames(styles['control-bar-container'], styles['floating'])}>
                <SeekBar
                    className={styles['seek-bar']}
                    clock={clock}
                    requestedTime={seekTime}
                    duration={duration}
                    onSeekRequested={onSeekRequested}
                    introOutro={introOutro}
                    playbackSpeed={playbackSpeed}
                    live={live}
                    paused={paused}
                    onPlayRequested={onPlayRequested}
                    seekable={seekable}
                    buffering={buffering}
                    previews={!container}
                />
                <div className={classnames(styles['control-bar-buttons-container'], { [styles['menus-hidden']]: menusHidden })}>
                    <div data-bar-group={''} className={classnames(styles['group'], styles['sound'])}>
                        <BarButton
                            label={muted ? t('PLAYER_UNMUTE') : t('PLAYER_MUTE')}
                            disabled={typeof muted !== 'boolean'}
                            icon={
                                (typeof muted === 'boolean' && muted) ? 'volume-mute' :
                                    (volume === null || isNaN(volume)) ? 'volume-off' :
                                        volume === 0 ? 'volume-mute' :
                                            volume < 30 ? 'volume-low' :
                                                volume < 70 ? 'volume-medium' :
                                                    'volume-high'
                            }
                            onClick={onMuteButtonClick}
                        />
                        {
                            !platform.isMobile ?
                                <VolumeSlider
                                    className={styles['volume-slider']}
                                    volume={volume}
                                    muted={muted}
                                    onVolumeChangeRequested={onVolumeChangeRequested}
                                />
                                : null
                        }
                    </div>
                    <div data-bar-group={''} className={classnames(styles['group'], styles['transport'])}>
                        <BarButton className={styles['seek-step']} label={`Back ${seekSeconds} s`} icon={'skip-back'} disabled={!seekable} onClick={() => onSeekStepRequested(-1)} />
                        <BarButton
                            className={styles['play']}
                            label={paused ? t('PLAYER_PLAY') : t('PLAYER_PAUSE')}
                            disabled={typeof paused !== 'boolean'}
                            icon={typeof paused !== 'boolean' || paused ? 'play' : 'pause'}
                            onMouseDown={onPlayPauseButtonMouseDown}
                            onClick={onPlayPauseButtonClick}
                        />
                        <BarButton className={styles['seek-step']} label={`Forward ${seekSeconds} s`} icon={'skip-forward'} disabled={!seekable} onClick={() => onSeekStepRequested(1)} />
                        {
                            nextVideo !== null ?
                                <BarButton label={t('PLAYER_NEXT_VIDEO')} icon={'next'} onClick={onNextVideoButtonClick} />
                                :
                                null
                        }
                    </div>
                    <div data-bar-group={''} className={classnames(styles['group'], styles['extras'])}>
                        <Button className={styles['control-bar-buttons-menu-button']} title={t('MORE')} onClick={onToggleButtonsMenu}>
                            <Icon className={styles['icon']} name={'more-vertical'} />
                        </Button>
                        <ButtonsMenu open={buttonsMenuOpen} onClose={onCloseButtonsMenu} menusHidden={menusHidden}>
                            <BarButton label={t('SUBTITLES')} icon={'subtitles'} disabled={!captionsAvailable} {...menuProps('subtitles')} aria-busy={subtitlesLoading} onMouseDown={onSubtitlesButtonMouseDown} onClick={onToggleSubtitlesMenu}>
                                {
                                    subtitlesLoading ?
                                        <svg className={styles['sync-ring']} viewBox={'0 0 48 48'} aria-hidden={'true'}>
                                            <circle cx={'24'} cy={'24'} r={'22'} />
                                        </svg>
                                        :
                                        null
                                }
                            </BarButton>
                            {compact ? <BarButton label={t('AUDIO')} icon={'audio-tracks'} disabled={!Array.isArray(audioTracks) || audioTracks.length === 0} {...menuProps('audio')} onMouseDown={onAudioButtonMouseDown} onClick={onToggleAudioMenu} /> : null}
                            {speedShown ? <BarButton className={styles['speed']} label={'Speed'} disabled={playbackSpeed === null} {...menuProps('speed')} onMouseDown={onSpeedButtonMouseDown} onClick={onToggleSpeedMenu}>
                                <div className={classnames(styles['speed-value'], { [styles['changed']]: playbackSpeed !== null && playbackSpeed !== 1 })}>{speedLabel}</div>
                            </BarButton> : null}
                            {
                                metaItem?.content?.videos?.length > 0 ?
                                    <BarButton label={'Episodes'} icon={'episodes'} onMouseDown={onVideosButtonMouseDown} onClick={onToggleSideDrawer} />
                                    :
                                    null
                            }
                            {
                                PANELS.filter(({ name }) => compact || name === 'link').map(({ name, icon, label }) => (
                                    <BarButton key={name} label={label} icon={icon} {...menuProps(name)} onMouseDown={onPanelButtonMouseDown} onClick={() => onTogglePanel(name)} />
                                ))
                            }
                            {
                                !castShown ?
                                    null
                                    :
                                    <BarButton label={t('CAST')} icon={'cast'} {...menuProps('cast')} onMouseDown={onCastDevicesButtonMouseDown} onClick={onChromecastButtonClick} />
                            }
                            {
                                pictureInPictureSupported && (compact || pictureInPicture) ?
                                    <BarButton className={styles['inline-button']} label={t(pictureInPicture ? 'PLAYER_EXIT_PICTURE_IN_PICTURE' : 'PLAYER_PICTURE_IN_PICTURE')} icon={pictureInPicture ? 'pip-exit' : 'pip-enter'} onClick={onTogglePictureInPicture} />
                                    :
                                    null
                            }
                            <BarButton className={styles['inline-button']} label={t('MORE')} icon={'more-horizontal'} disabled={!stream} {...menuProps('options')} onMouseDown={onOptionsButtonMouseDown} onClick={onToggleOptionsMenu} />
                        </ButtonsMenu>
                        {container || menusHidden ? null : <SizeGrip hint={openMenu === null && !hidden} className={classnames({ 'menu-anchor': lastMenu.current === 'scale' })} bar={barRef} largest={largest} size={size} onOpen={() => onTogglePanel('scale')} onMouseDown={onPanelButtonMouseDown} />}
                    </div>
                </div>
            </div>
        </div>
    );
    return container ? ReactDOM.createPortal(controlBar, container) : controlBar;
}));

ControlBar.displayName = 'ControlBar';

ControlBar.PANELS = PANELS;

ControlBar.propTypes = {
    className: PropTypes.string,
    paused: PropTypes.bool,
    clock: PropTypes.object,
    seekTime: PropTypes.number,
    duration: PropTypes.number,
    volume: PropTypes.number,
    muted: PropTypes.bool,
    playbackSpeed: PropTypes.number,
    pictureInPicture: PropTypes.bool,
    pictureInPictureSupported: PropTypes.bool,
    menusHidden: PropTypes.bool,
    container: PropTypes.object,
    live: PropTypes.bool,
    onSeekStepRequested: PropTypes.func,
    seekStep: PropTypes.number,
    openMenu: PropTypes.string,
    hidden: PropTypes.bool,
    captionsAvailable: PropTypes.bool,
    seekable: PropTypes.bool,
    buffering: PropTypes.bool,
    subtitlesLoading: PropTypes.bool,
    audioTracks: PropTypes.array,
    metaItem: PropTypes.object,
    nextVideo: PropTypes.object,
    stream: PropTypes.object,
    introOutro: PropTypes.shape({
        intro: PropTypes.shape({
            from: PropTypes.number,
            to: PropTypes.number,
        }),
        outro: PropTypes.number,
    }),
    onPlayRequested: PropTypes.func,
    onPauseRequested: PropTypes.func,
    onNextVideoRequested: PropTypes.func,
    onMuteRequested: PropTypes.func,
    onUnmuteRequested: PropTypes.func,
    onVolumeChangeRequested: PropTypes.func,
    onSeekRequested: PropTypes.func,
    onToggleSubtitlesMenu: PropTypes.func,
    onToggleAudioMenu: PropTypes.func,
    onToggleSpeedMenu: PropTypes.func,
    onToggleSideDrawer: PropTypes.func,
    onToggleOptionsMenu: PropTypes.func,
    onTogglePanel: PropTypes.func,
    onLargestChanged: PropTypes.func,
    shellCastSupported: PropTypes.bool,
    onToggleCastDevicesMenu: PropTypes.func,
    onTogglePictureInPicture: PropTypes.func,
    buttonsMenuOpen: PropTypes.bool,
    onToggleButtonsMenu: PropTypes.func,
    onCloseButtonsMenu: PropTypes.func,
    onTouchEnd: PropTypes.func,
};

module.exports = ControlBar;
