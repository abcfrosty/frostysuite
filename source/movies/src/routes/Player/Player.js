// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useParams, useNavigate, useLocation, createPath } = require('react-router');
const { useSearchParams } = require('react-router-dom');
const classnames = require('classnames');
const debounce = require('lodash.debounce');
const { useTranslation } = require('react-i18next');
const { default: useRouteFocused, useRouteActive } = require('stremio/common/useRouteFocused');
const { default: useDownloads } = require('stremio/common/useDownloads');
const { default: useOnline } = require('stremio/common/useOnline');
const { useCore } = require('stremio/core');
const { useServices, useGamepad } = require('stremio/services');
const { useContentGamepadNavigation } = require('stremio/services/GamepadNavigation');
const { useSettings, useProfile, useFullscreen, useBinaryState, useToast, useStreamingServer, withCoreSuspender, usePlatform, getKeyboardShortcutKey, getKeyboardShortcutKeys, useDiscord, EMPTY_DISCORD_TIMESTAMPS, getPlaybackDiscordActivity, useMediaQuery } = require('stremio/common');
const useLiveRef = require('stremio/common/useLiveRef');
const { EPG_PLAYER_NOW_REFRESH_INTERVAL, getEpgTimeRange, useLiveRefresh } = require('stremio/common/EPG');
const { default: toPath } = require('stremio-router/toPath');
const { useGoBack } = require('stremio-router');
const { Transition, ContextMenu, BottomSheet } = require('stremio/components');
const { default: PlayerNavBar } = require('stremio/components/FloatingNavBar/PlayerNavBar');
const { default: Buffering } = require('./Buffering');
const VolumeChangeIndicator = require('./VolumeChangeIndicator');
const Error = require('./Error');
const ControlBar = require('./ControlBar');
const NextVideoPopup = require('./NextVideoPopup');
const StatisticsMenu = require('./StatisticsMenu');
const OptionsMenu = require('./OptionsMenu');
const { default: CastDevicesMenu } = require('./CastDevicesMenu');
const SubtitlesMenu = require('./SubtitlesMenu');
const { default: LiveSyncSubtitlesModal } = require('./SubtitlesMenu/LiveSync/LiveSync');
const { default: AudioMenu } = require('./AudioMenu');
const SpeedMenu = require('./SpeedMenu');
const { default: SideDrawerButton } = require('./SideDrawerButton');
const { default: SideDrawer } = require('./SideDrawer');
const usePlayer = require('./usePlayer');
const { default: usePlayerLandscapeLock } = require('./usePlayerLandscapeLock');
const { default: usePlayOnDevice } = require('./usePlayOnDevice');
const { default: useCastDevice } = require('./useCastDevice');
const { default: useKeyboardSeek } = require('./useKeyboardSeek');
const { default: usePlaybackSpeedHold } = require('./usePlaybackSpeedHold');
const { default: useStatistics } = require('./useStatistics');
const useVideo = require('./useVideo');
const { default: useAudio } = require('./useAudio');
const { default: useSubtitles } = require('./useSubtitles');
const styles = require('./styles');
const Video = require('./Video');
const videoStyles = require('./Video/styles');
const { default: PictureInPictureWindow } = require('./PictureInPictureWindow');
const { default: usePictureInPicture } = require('./usePictureInPicture');
const { default: Indicator } = require('./Indicator/Indicator');
const { IntroOutroPopup } = require('./IntroOutroPopup');
const { DISMISS_INTRO_TIME, MINIMUM_OUTRO_DURATION } = require('stremio/common/CONSTANTS');
const { useClock, watchTime } = require('stremio/glass/player/clock');
const { clampSpeed, stepSpeed } = require('stremio/glass/player/speed');
const { default: useCaptionEditor } = require('stremio/glass/player/captions/useCaptionEditor');
const { default: useCaptionLook } = require('stremio/glass/player/captions/useCaptionLook');
const { default: useMediaSession } = require('./useMediaSession');
const { default: useAudioDelay } = require('./useAudioDelay');
const { default: usePlayerSession } = require('./usePlayerSession');
const { default: useSleepTimer } = require('./useSleepTimer');
const { default: useRescue } = require('./useRescue');
const { default: SleepChip } = require('./SleepChip');
const { default: PanelMenu } = require('./PanelMenu');
const { default: ScaleMenu } = require('./ScaleMenu');
const { default: useGlassPrefs } = require('stremio/glass/prefs');
const { default: lazyPart } = require('stremio/glass/player/lazyPart');
const { closeMini, playMini, setPlayer } = require('stremio/glass/mini/store');
const { default: useFilmWindow, pin, unpin } = require('stremio/glass/mini/filmWindow');
const { default: useFilmRatio } = require('stremio/glass/mini/useFilmRatio');
const { default: SmallPlayer } = require('stremio/glass/mini/SmallPlayer');
const { default: usePlayerShortcut } = require('./usePlayerShortcut');
const screenSizes = require('stremio/common/screen-sizes.less');

const GAMEPAD_HANDLER_ID = 'player';

const CAST_DEVICES_REFRESH_INTERVAL = 5000;
const TORRENT_METADATA_TIMEOUT_MS = 5000;
const STREAMING_SERVER_TIMEOUT_MS = 8000;
// The companion starts again by itself. Without it the film fills the window behind the page.
const COMPANION_TIMEOUT_MS = 10000;

const SourceFinder = lazyPart(() => import('stremio/glass/player/rescue/SourceFinder'));
const SleepPicker = lazyPart(() => import('stremio/glass/player/sleep/SleepPicker'));
const NightPanel = lazyPart(() => import('stremio/glass/night/NightPanel'));
const ClipPanel = lazyPart(() => import('stremio/glass/media/ClipPanel'));
const LinkPanel = lazyPart(() => import('stremio/glass/link/LinkPanel'));

// Things that go wrong while the video itself plays on.
const SMALL_ERRORS = {
    70: 'These captions could not be loaded. Try another version.',
    84: 'The small window could not be opened.',
};

const SUBTITLES_SHEET_QUERY = `(orientation: portrait) and (max-width: ${screenSizes.minimum})`;
const SUBTITLES_PANEL_QUERY = `(orientation: landscape) and (max-width: ${screenSizes.xsmall}) and (max-height: ${screenSizes['phone-landscape-size']})`;

const Player = () => {
    const { stream, streamTransportUrl, metaTransportUrl, type, id, videoId } = useParams();
    const urlParams = React.useMemo(() => ({
        stream,
        streamTransportUrl,
        metaTransportUrl,
        type,
        id,
        videoId
    }), [stream, streamTransportUrl, metaTransportUrl, type, id, videoId]);
    const [queryParams] = useSearchParams();
    const navigate = useNavigate();
    const goBack = useGoBack();
    const location = useLocation();
    // Another screen is open, and the film goes on in a small picture beside it.
    const mini = !useRouteActive();
    const { t } = useTranslation();
    const services = useServices();
    const core = useCore();
    const gamepad = useGamepad();
    const forceTranscoding = React.useMemo(() => {
        return queryParams.has('forceTranscoding');
    }, [queryParams]);
    const profile = useProfile();
    usePlayerLandscapeLock(profile.settings.playerLandscapeLock);
    const [player, videoParamsChanged, streamStateChanged, timeChanged, seek, pausedChanged, ended, nextVideo, syncSubtitles] = usePlayer(urlParams);
    const [settings, updateSettings] = useSettings();
    const streamingServer = useStreamingServer();
    // Waits for the first answer of the streaming server, good or bad. Only its address used to be
    // watched, and that stays null when the server can't be reached: the video then never started.
    const [streamingServerChecked, setStreamingServerChecked] = React.useState(false);
    React.useEffect(() => {
        if (streamingServer.settings?.type !== 'Loading') {
            setStreamingServerChecked(true);
            return;
        }
        // A server that takes the question but never answers must not hold up a video that may not need it.
        const timeout = setTimeout(() => setStreamingServerChecked(true), STREAMING_SERVER_TIMEOUT_MS);
        return () => clearTimeout(timeout);
    }, [streamingServer.settings]);
    const video = useVideo();
    const { clock } = video;
    const videoLoading = video.state.buffering || !video.state.loaded;
    const loadingStatisticsEnabled = settings.playerLoadingStatistics === true;
    const statistics = useStatistics(player, streamingServer, loadingStatisticsEnabled && videoLoading ? 1000 : 5000);
    const platform = usePlatform();
    const toast = useToast();
    const discord = useDiscord();
    const discordTimestamps = React.useRef(EMPTY_DISCORD_TIMESTAMPS);

    const rescue = useRescue({
        player,
        clock,
        state: video.state,
        containerRef: video.containerRef,
        videoKey: videoId ?? id ?? stream,
        serverUrl: streamingServer.baseUrl ?? streamingServer.selected?.transportUrl ?? null,
        serverMissing: streamingServerChecked && streamingServer.settings !== null && streamingServer.settings.type !== 'Ready',
        peers: statistics.peers,
        downloaded: statistics.downloaded,
        casting,
        unload: video.unload,
        mini,
    });
    const sleepTimer = useSleepTimer({
        clock,
        duration: video.state.duration,
        speed: video.state.playbackSpeed,
        paused: video.state.paused,
        stream: video.state.stream,
        setFade: video.setFade,
        pause: () => video.setPaused(true),
    });

    // The speed people chose, without the small steps that keep friends together.
    const [nudge, setNudge] = React.useState(null);
    const shownSpeed = nudge !== null && Math.abs(video.state.playbackSpeed - nudge.speed) < 0.005 ? nudge.shown : video.state.playbackSpeed;
    const indicated = React.useMemo(() => ({ ...video.state, playbackSpeed: shownSpeed }), [video.state, shownSpeed]);

    const [seeking, setSeeking] = React.useState(false);
    const [seekPending, setSeekPending] = React.useState(false);

    const [casting, setCasting] = React.useState(() => {
        return services.chromecast.active && services.chromecast.transport.getCastState() === cast.framework.CastState.CONNECTED;
    });
    const playbackDevices = React.useMemo(() => streamingServer.playbackDevices !== null && streamingServer.playbackDevices.type === 'Ready' ? streamingServer.playbackDevices.content : [], [streamingServer]);

    const playerRef = React.useRef(null);
    const bufferingRef = React.useRef();
    const errorRef = React.useRef();

    const [immersed, setImmersed] = React.useState(true);
    const lastPointer = React.useRef(null);
    const [skipIntroOutroType, setSkipIntroOutroType] = React.useState('intro');
    const setImmersedDebounced = React.useCallback(debounce(setImmersed, 3000), []);
    const barPressed = React.useRef(false);
    const [fullscreen, , , toggleFullscreen, , setVideoElement] = useFullscreen();
    React.useEffect(() => {
        const el = video.containerRef.current?.querySelector('video');
        setVideoElement(el || null);
        return () => setVideoElement(null);
    }, [video.state.manifest]);

    const [optionsMenuOpen, , closeOptionsMenu, toggleOptionsMenu] = useBinaryState(false);
    const [subtitlesMenuOpen, , closeSubtitlesMenu, toggleSubtitlesMenu] = useBinaryState(false);
    const subtitlesSheet = useMediaQuery(SUBTITLES_SHEET_QUERY);
    const subtitlesPanel = useMediaQuery(SUBTITLES_PANEL_QUERY);
    const subtitlesRaised = subtitlesSheet && subtitlesMenuOpen;
    const [liveSyncMenuOpen, openLiveSyncMenu, closeLiveSyncMenu] = useBinaryState(false);
    const [audioMenuOpen, , closeAudioMenu, toggleAudioMenu] = useBinaryState(false);
    const [speedMenuOpen, , closeSpeedMenu, toggleSpeedMenu] = useBinaryState(false);
    const [statisticsMenuOpen, openStatisticsMenu, closeStatisticsMenu, toggleStatisticsMenu] = useBinaryState(false);
    const [castDevicesMenuOpen, , closeCastDevicesMenu, toggleCastDevicesMenu] = useBinaryState(false);
    // One of 'scale', 'night', 'clip' and 'link'.
    const [openPanel, setOpenPanel] = React.useState(null);
    const closePanel = React.useCallback(() => setOpenPanel(null), []);
    const togglePanel = React.useCallback((name) => setOpenPanel((open) => open === name ? null : name), []);
    const metaItemContent = player.metaItem !== null && player.metaItem.type === 'Ready' ? player.metaItem.content : null;

    const isEpg = (player.live ?? null) !== null;
    const currentEpgVideo = player.live?.currentProgram ?? null;
    const upcomingVideo = isEpg ? player.live?.nextProgram ?? null : player.nextVideo;
    const epgNow = useLiveRefresh('Player', 'player', isEpg, EPG_PLAYER_NOW_REFRESH_INTERVAL);
    const livePlayback = useClock(clock, ({ live }) => isEpg || live !== null);
    const getSeekRange = React.useCallback(() => {
        const { live } = clock.get();
        return isEpg || live !== null ?
            { start: live?.start ?? 0, end: live?.end ?? null }
            :
            { start: 0, end: video.state.duration };
    }, [clock, isEpg, video.state.duration]);
    const getTime = React.useCallback(() => clock.get().time, [clock]);
    const canSeek = useClock(clock, ({ time }) => {
        const { start, end } = getSeekRange();
        return Number.isFinite(start) && Number.isFinite(end) && end > start && Number.isFinite(time);
    });
    const [introOutroPopupOpen, openIntroOutroPopup, closeIntroOutroPopup] = useBinaryState(false);
    const [nextVideoPopupDismissal, setNextVideoPopupDismissal] = React.useState(null);
    const nextVideoPopupDismissed = nextVideoPopupDismissal !== null && nextVideoPopupDismissal.stream === video.state.stream &&
        (!isEpg || nextVideoPopupDismissal.programId === currentEpgVideo?.id);
    const outro = Number.isFinite(player.introOutro?.outro) && Number.isFinite(video.state.duration) &&
        player.introOutro.outro > 0 && video.state.duration - player.introOutro.outro >= MINIMUM_OUTRO_DURATION ?
        player.introOutro.outro : null;
    const liveEpgRange = currentEpgVideo === null ? null : getEpgTimeRange(currentEpgVideo);
    const nextVideoPopupOpen = useClock(clock, ({ time }) => {
        // Whoever goes to sleep after this one is not asked about the next. In the morning it is one click away.
        if (sleepTimer.sleep?.mode === 'episode') {
            return false;
        }

        if (upcomingVideo === null || nextVideoPopupDismissed || !settings.bingeWatching || settings.nextVideoNotificationDuration <= 0) {
            return false;
        }

        const remainingTime = isEpg ?
            liveEpgRange === null ? null : liveEpgRange.endTime - epgNow
            :
            time === null || video.state.duration === null ? null : video.state.duration - time;
        return (outro !== null && time !== null && time >= outro) ||
            (remainingTime !== null && remainingTime > 0 && remainingTime <= settings.nextVideoNotificationDuration);
    });
    const sleptAtEnd = useClock(clock, ({ time }) => sleepTimer.asleep && time !== null && video.state.duration !== null && time >= video.state.duration - 1000);
    const [sideDrawerOpen, , closeSideDrawer, toggleSideDrawer] = useBinaryState(false);
    const [buttonsMenuOpen, , closeButtonsMenu, toggleButtonsMenu] = useBinaryState(false);

    const menusOpen = React.useMemo(() => {
        return optionsMenuOpen || subtitlesMenuOpen || liveSyncMenuOpen || audioMenuOpen || speedMenuOpen || statisticsMenuOpen || castDevicesMenuOpen || sideDrawerOpen || buttonsMenuOpen || nextVideoPopupOpen || openPanel !== null;
    }, [openPanel, optionsMenuOpen, subtitlesMenuOpen, liveSyncMenuOpen, audioMenuOpen, speedMenuOpen, statisticsMenuOpen, castDevicesMenuOpen, sideDrawerOpen, buttonsMenuOpen, nextVideoPopupOpen]);

    const closeMenus = React.useCallback(() => {
        closeOptionsMenu();
        closeSubtitlesMenu();
        closeLiveSyncMenu();
        closeAudioMenu();
        closeSpeedMenu();
        closeStatisticsMenu();
        closeCastDevicesMenu();
        closeSideDrawer();
        closeButtonsMenu();
        closePanel();
    }, []);

    const castDevices = React.useMemo(() => {
        return playbackDevices
            .filter(({ type }) => type === 'chromecast' || type === 'tv')
            .sort((a, b) => a.type === b.type ? 0 : a.type === 'chromecast' ? -1 : 1);
    }, [playbackDevices]);
    const [castDevicesSearching, setCastDevicesSearching] = React.useState(false);
    const castDevicesLoading = platform.shell.active && (castDevicesSearching || (streamingServer.playbackDevices !== null && streamingServer.playbackDevices.type === 'Loading'));
    const { streamingUrl: castStreamingUrl } = usePlayOnDevice(player.selected?.stream ?? null);
    const online = useOnline();
    const { add: addDownload, canAdd: canAddDownload, itemsByVideoId, titlesByMetaId, toggle: toggleDownload } = useDownloads(true);
    const downloadItem = player.selected?.streamRequest?.path ? itemsByVideoId.get(player.selected.streamRequest.path.id) ?? null : null;
    const onDownload = React.useCallback(() => {
        if (player.selected?.streamRequest && player.selected?.metaRequest) {
            addDownload(player.selected.stream, player.selected.streamRequest, player.selected.metaRequest);
        }
    }, [player.selected, addDownload]);
    const shellCastSupported = platform.shell.active && castStreamingUrl !== null;
    const refreshCastDevices = React.useCallback(() => {
        if (platform.shell.active) {
            core.transport.dispatch({
                action: 'StreamingServer',
                args: {
                    action: 'RefreshPlaybackDevices',
                }
            });
        }
    }, [platform.shell.active]);
    React.useEffect(() => {
        if (castDevicesMenuOpen && platform.shell.active) {
            setCastDevicesSearching(true);
            refreshCastDevices();
            const interval = setInterval(refreshCastDevices, CAST_DEVICES_REFRESH_INTERVAL);
            const timeout = setTimeout(() => setCastDevicesSearching(false), CAST_DEVICES_REFRESH_INTERVAL);
            return () => {
                clearInterval(interval);
                clearTimeout(timeout);
                setCastDevicesSearching(false);
            };
        }
    }, [castDevicesMenuOpen, refreshCastDevices]);

    const pip = usePictureInPicture({ video, shell: platform.shell, error: rescue.failure, onWindowOpened: closeMenus });
    const routeFocused = useRouteFocused() || pip.focused;
    const native = platform.shell.active;
    const filmWindow = useFilmWindow(native);
    const pinned = filmWindow.pinned && !mini;
    const small = pinned || mini && pip.window === null;
    const filmRatio = useFilmRatio(video.containerRef, platform.shell);
    const canStay = useLiveRef(mini || video.state.loaded === true && video.state.paused === false && rescue.failure === null && !casting && (!native || filmWindow.ready));
    const path = createPath(location);
    React.useEffect(() => {
        setPlayer({ path, staysOn: () => canStay.current });
        return () => setPlayer(null);
    }, [path]);

    const onUnpin = React.useCallback(() => {
        if (!unpin()) toast.show({ type: 'error', title: 'The companion does not answer. Start it and try again.', timeout: 5000 });
    }, [toast]);
    const onExpand = React.useCallback(() => {
        navigate(path, { state: location.state });
    }, [navigate, path, location.state]);

    // There is no room for them, also when a key opens one.
    React.useEffect(() => {
        if (small) closeMenus();
    }, [small, menusOpen]);
    // Somebody went to another screen from the small window.
    React.useEffect(() => {
        if (mini && filmWindow.pinned) unpin();
    }, [mini, filmWindow.pinned]);
    React.useEffect(() => {
        if (!mini || rescue.failure === null) return;
        toast.show({ type: 'error', title: 'The film stopped and no other source works.', timeout: 5000 });
        closeMini();
    }, [mini, rescue.failure]);
    React.useEffect(() => {
        if (!mini || !native || filmWindow.ready) return;
        const timeout = setTimeout(closeMini, COMPANION_TIMEOUT_MS);
        return () => clearTimeout(timeout);
    }, [mini, native, filmWindow.ready]);

    const { selectTrack: onAudioTrackSelected, pendingAudioTrackId } = useAudio({
        player,
        video,
        settings,
        streamStateChanged,
    });
    const { audioOutput, audioDelay, changeDelay: onAudioDelayChanged } = useAudioDelay({
        video,
        settings,
        updateSettings,
    });

    const {
        streamSubtitles,
        extraSubtitleTracks,
        selectedExtraSubtitleTrackId,
        subtitlesMenuProps,
        liveSyncMenuProps,
        subtitlesLoading,
    } = useSubtitles({
        player,
        video,
        settings,
        addons: profile.addons,
        hasPremium: profile.hasPremium,
        streamStateChanged,
        syncSubtitles,
        menusOpen,
        routeFocused,
        closeMenus,
        closeSubtitlesMenu,
        toggleSubtitlesMenu,
        closeButtonsMenu,
        openLiveSyncMenu,
    });

    useCaptionLook(video.containerRef);
    const captionEditor = useCaptionEditor(video, player.streamState, streamStateChanged);

    const playingOnExternalDevice = React.useRef(false);
    const skipIntroPopupDismissed = React.useRef(false);
    const { castToDevice, stopBeforeLocalPlay, isCasting } = useCastDevice(castStreamingUrl, streamingServer.casting, video, playingOnExternalDevice);
    const onCastDeviceSelected = (deviceId) => {
        castToDevice(deviceId);
        closeCastDevicesMenu();
    };

    const [glassPrefs] = useGlassPrefs();
    const [largestBar, setLargestBar] = React.useState(100);
    const VIDEO_SCALE_ICONS = { contain: 'video-scale-fit', cover: 'video-scale-crop', fill: 'video-scale-stretch' };
    const VIDEO_SCALES = ['contain', 'cover', 'fill'];

    const {
        start: startPlaybackSpeedHold,
        finish: finishPlaybackSpeedHold,
        cancel: cancelPlaybackSpeedHold,
        isActive: isPlaybackSpeedHoldActive,
        consumeClick: consumePlaybackSpeedHoldClick,
    } = usePlaybackSpeedHold(routeFocused && !menusOpen, video.state.stream, video.state.playbackSpeed, video.setPlaybackSpeed);
    const detailsHold = React.useRef(null);
    const controlBarRef = React.useRef(null);

    const HOLD_DELAY = 400;

    // In the small picture nothing may take the person away from the screen they are on.
    const leave = React.useCallback(() => mini ? closeMini() : goBack(), [mini, goBack]);
    const handleNextVideoNavigation = React.useCallback((deepLinks, bingeWatching, ended) => {
        if (mini) {
            if (deepLinks.player && (bingeWatching || !ended)) playMini(toPath(deepLinks.player));
            else closeMini();
            return;
        }

        if (ended) {
            if (bingeWatching) {
                if (deepLinks.player) {
                    navigate(toPath(deepLinks.player), { replace: true });
                } else if (deepLinks.metaDetailsStreams) {
                    navigate(toPath(deepLinks.metaDetailsStreams), { replace: true });
                }
            } else {
                goBack();
            }

        } else {
            if (deepLinks.player) {
                navigate(toPath(deepLinks.player), { replace: true });
            } else if (deepLinks.metaDetailsStreams) {
                navigate(toPath(deepLinks.metaDetailsStreams), { replace: true });
            }
        }
    }, [navigate, goBack, mini]);

    const onEnded = React.useCallback(() => {
        if (rescue.isTooShort()) {
            rescue.report({ sign: 'too-short' });
            return;
        }

        ended();

        if (sleepTimer.endsHere()) {
            if (!isEpg && player.nextVideo !== null) nextVideo();
            sleepTimer.stop();
            return;
        }

        if (isEpg) {
            return;
        }

        if (player.nextVideo !== null) {
            nextVideo();

            const canContinue = online || !titlesByMetaId.has(id) || itemsByVideoId.get(player.nextVideo.id)?.status === 'Finished';
            handleNextVideoNavigation(player.nextVideo.deepLinks, profile.settings.bingeWatching && canContinue, true);
        } else {
            leave();
        }
    }, [rescue.isTooShort, rescue.report, sleepTimer.endsHere, sleepTimer.stop, isEpg, player.nextVideo, profile.settings.bingeWatching, online, id, titlesByMetaId, itemsByVideoId, handleNextVideoNavigation, ended, nextVideo, leave]);

    const onError = React.useCallback((error) => {
        // Without the address of the video, that is nobody's business.
        console.error('Player', error.code, error.message);
        if (error.critical) {
            rescue.report({ code: error.code });
        } else {
            toast.show({
                type: 'error',
                title: SMALL_ERRORS[error.code] ?? 'Something in the player didn\'t work',
                timeout: 5000
            });
        }
    }, [rescue.report, toast]);

    const onPlayRequested = React.useCallback(() => {
        setSeeking(false);
        sleepTimer.wake();
        if (stopBeforeLocalPlay()) return;
        playingOnExternalDevice.current = false;
        video.setPaused(false);
    }, []);

    const onPlayRequestedDebounced = React.useCallback(debounce(onPlayRequested, 200), []);

    const onPauseRequested = React.useCallback(() => {
        video.setPaused(true);
    }, []);

    const onPauseRequestedDebounced = React.useCallback(debounce(onPauseRequested, 200), []);
    const onMuteRequested = React.useCallback(() => {
        video.setMuted(true);
    }, []);

    const onUnmuteRequested = React.useCallback(() => {
        video.setMuted(false);
    }, []);

    const onVolumeChangeRequested = React.useCallback((volume) => {
        video.setVolume(volume);
    }, []);

    const commitSeek = React.useCallback((time) => {
        if (!canSeek) {
            return;
        }
        const { start, end } = getSeekRange();
        const target = Math.max(start, Math.min(end, time));
        video.setTime(target);
        setSeekPending(true);
        seek(target, video.state.duration, video.state.manifest?.name);
    }, [canSeek, getSeekRange, video.state.duration, video.state.manifest]);
    const {
        time: keyboardSeekTime,
        seekBy: seekByKeyboard,
        seekTo: onSeekRequested,
        cancel: cancelKeyboardSeek,
        flush: flushKeyboardSeek,
        release: releaseKeyboardSeek,
    } = useKeyboardSeek({
        getTime,
        getRange: getSeekRange,
        onSeek: commitSeek,
        setSeeking,
    });
    const onKeyboardSeekRequested = React.useCallback((offset) => {
        if (!canSeek) {
            return;
        }
        setImmersedDebounced.cancel();
        setImmersed(false);
        seekByKeyboard(offset);
    }, [canSeek, seekByKeyboard]);
    const onSeekStepRequested = React.useCallback((direction) => {
        onKeyboardSeekRequested(direction * settings.seekTimeDuration);
        releaseKeyboardSeek();
        setImmersedDebounced(true);
    }, [onKeyboardSeekRequested, releaseKeyboardSeek, settings.seekTimeDuration]);
    const overlayHidden = React.useMemo(() => {
        return keyboardSeekTime === null && !(seekPending && video.state.buffering) && immersed && !casting &&
            video.state.paused !== null && !video.state.paused && !menusOpen;
    }, [keyboardSeekTime, seekPending, video.state.buffering, immersed, casting, video.state.paused, menusOpen]);

    React.useEffect(() => {
        if (!video.state.buffering) {
            setSeekPending(false);
        }
    }, [video.state.buffering]);

    React.useEffect(() => {
        if (!video.state.manifest?.props.includes('subtitlesOffsetMinimum')) {
            return;
        }

        const videoContainerElement = video.containerRef.current;
        if (small && videoContainerElement) {
            video.setSubtitlesOffsetMinimum(0);
            videoContainerElement.style.setProperty('--captions-floor', '0%');
            return;
        }

        const controlBarElement = controlBarRef.current;
        if (!videoContainerElement || !controlBarElement) {
            return;
        }

        const updateSubtitlesOffsetMinimum = () => {
            const { bottom, height } = videoContainerElement.getBoundingClientRect();
            const covered = overlayHidden || subtitlesRaised ? 0 : bottom - controlBarElement.getBoundingClientRect().top;
            const offsetMinimum = height > 0 ? Math.max(0, Math.ceil(covered / height * 100)) : 0;
            video.setSubtitlesOffsetMinimum(offsetMinimum);
            videoContainerElement.style.setProperty('--captions-floor', `${offsetMinimum}%`);
        };

        updateSubtitlesOffsetMinimum();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateSubtitlesOffsetMinimum);
            return () => window.removeEventListener('resize', updateSubtitlesOffsetMinimum);
        }

        const resizeObserver = new ResizeObserver(updateSubtitlesOffsetMinimum);
        resizeObserver.observe(videoContainerElement);
        resizeObserver.observe(controlBarElement);
        return () => resizeObserver.disconnect();
    }, [small, overlayHidden, pip.window, subtitlesRaised, video.state.manifest, video.setSubtitlesOffsetMinimum]);

    const onPlaybackSpeedChanged = React.useCallback((speed) => {
        video.setPlaybackSpeed(speed);
        streamStateChanged({ playbackSpeed: speed });
    }, [video.setPlaybackSpeed, streamStateChanged]);

    const setVideoScale = React.useCallback((scale) => {
        video.setVideoScale(scale);
        streamStateChanged({ videoScale: scale });
    }, [video.setVideoScale, streamStateChanged]);
    const onVideoScaleChanged = React.useCallback(() => {
        const currentIndex = VIDEO_SCALES.indexOf(video.state.videoScale || 'contain');
        setVideoScale(VIDEO_SCALES[(currentIndex + 1) % VIDEO_SCALES.length]);
    }, [video.state.videoScale, setVideoScale]);

    const onDismissNextVideoPopup = React.useCallback(() => {
        setNextVideoPopupDismissal({ stream: video.state.stream, programId: currentEpgVideo?.id });
    }, [video.state.stream, currentEpgVideo?.id]);

    const onIntroOutroButtonClicked = React.useCallback(() => {
        skipIntroOutroType === 'intro' ?
            onSeekRequested(player.introOutro.intro.to)
            : onSeekRequested(video.state.duration);
        if (skipIntroOutroType === 'outro') onDismissNextVideoPopup();
        closeIntroOutroPopup();
    }, [skipIntroOutroType, player.introOutro, video.state.duration, onSeekRequested, onDismissNextVideoPopup, closeIntroOutroPopup]);

    const onDismissIntroOutroPopup = React.useCallback(() => {
        closeIntroOutroPopup();
        if (skipIntroOutroType === 'intro') {
            skipIntroPopupDismissed.current = true;
        } else {
            onDismissNextVideoPopup();
        }
    }, [skipIntroOutroType, onDismissNextVideoPopup, closeIntroOutroPopup]);

    const onNextVideoRequested = React.useCallback(() => {
        if (isEpg) {
            return;
        }

        if (player.nextVideo !== null) {
            closeIntroOutroPopup();
            cancelKeyboardSeek();
            nextVideo();

            const deepLinks = player.nextVideo.deepLinks;
            handleNextVideoNavigation(deepLinks, profile.settings.bingeWatching, false);
        }
    }, [player.nextVideo, isEpg, handleNextVideoNavigation, profile.settings, cancelKeyboardSeek, nextVideo]);

    const onVideoClick = React.useCallback(() => {
        if (video.state.paused !== null && !consumePlaybackSpeedHoldClick()) {
            if (video.state.paused) {
                onPlayRequestedDebounced();
            } else {
                onPauseRequestedDebounced();
            }
        }
    }, [video.state.paused, consumePlaybackSpeedHoldClick, onPlayRequestedDebounced, onPauseRequestedDebounced]);

    const onVideoDoubleClick = React.useCallback(() => {
        onPlayRequestedDebounced.cancel();
        onPauseRequestedDebounced.cancel();
        toggleFullscreen();
    }, [toggleFullscreen]);

    const onContainerMouseDown = React.useCallback((event) => {
        if (!event.nativeEvent.optionsMenuClosePrevented) {
            closeOptionsMenu();
        }
        if (!subtitlesSheet && !event.nativeEvent.subtitlesMenuClosePrevented) {
            closeSubtitlesMenu();
        }
        if (!event.nativeEvent.liveSyncMenuClosePrevented) {
            closeLiveSyncMenu();
        }
        if (!event.nativeEvent.audioMenuClosePrevented) {
            closeAudioMenu();
        }
        if (!event.nativeEvent.speedMenuClosePrevented) {
            closeSpeedMenu();
        }
        if (!event.nativeEvent.statisticsMenuClosePrevented) {
            closeStatisticsMenu();
        }
        if (!event.nativeEvent.castDevicesMenuClosePrevented) {
            closeCastDevicesMenu();
        }

        if (!event.nativeEvent.panelMenuClosePrevented) {
            closePanel();
        }

        closeSideDrawer();
    }, [subtitlesSheet]);

    const onContainerMouseMove = React.useCallback((event) => {
        // The browser also reports a move when something changes under a resting pointer.
        const pointer = `${event.screenX},${event.screenY}`;
        if (pointer === lastPointer.current) return;
        lastPointer.current = pointer;

        setImmersed(false);
        // Resting on the bar, for example to look at a picture of the timeline, keeps it there.
        if (barPressed.current || controlBarRef.current?.contains(event.target)) {
            setImmersedDebounced.cancel();
        } else {
            setImmersedDebounced(true);
        }
    }, []);

    const onContainerMouseLeave = React.useCallback(() => {
        setImmersedDebounced.cancel();
        setImmersed(true);
    }, []);

    const onBarMouseDown = React.useCallback((event) => {
        if (event.button !== 0) return;

        barPressed.current = true;
        setImmersedDebounced.cancel();
        setImmersed(false);
    }, []);

    const onPlayPause = React.useCallback(() => {
        if (!menusOpen && !nextVideoPopupOpen && video.state.paused !== null) {
            if (video.state.paused) {
                onPlayRequested();
                setSeeking(false);
            } else {
                onPauseRequested();
            }
        }
    }, [menusOpen, nextVideoPopupOpen, video.state.paused]);

    const onSeekPrev = React.useCallback((event) => {
        if (canSeek && !menusOpen && !nextVideoPopupOpen) {
            const seekDuration = event?.shiftKey ? settings.seekShortTimeDuration : settings.seekTimeDuration;
            const seekTime = getTime() - seekDuration;
            setSeeking(true);
            onSeekRequested(Math.max(seekTime, 0));
        }
    }, [canSeek, menusOpen, nextVideoPopupOpen, getTime, onSeekRequested, settings.seekShortTimeDuration, settings.seekTimeDuration]);

    const onSeekNext = React.useCallback((event) => {
        if (canSeek && !menusOpen && !nextVideoPopupOpen) {
            const seekDuration = event?.shiftKey ? settings.seekShortTimeDuration : settings.seekTimeDuration;
            setSeeking(true);
            onSeekRequested(getTime() + seekDuration);
        }
    }, [canSeek, menusOpen, nextVideoPopupOpen, getTime, onSeekRequested, settings.seekShortTimeDuration, settings.seekTimeDuration]);

    const onVolumeUp = React.useCallback(() => {
        if (!menusOpen && !nextVideoPopupOpen && video.state.volume !== null) {
            onVolumeChangeRequested(Math.min(video.state.volume + 5, 200));
        }
    }, [menusOpen, nextVideoPopupOpen, video.state.volume]);

    const onVolumeDown = React.useCallback(() => {
        if (!menusOpen && !nextVideoPopupOpen && video.state.volume !== null) {
            onVolumeChangeRequested(Math.max(video.state.volume - 5, 0));
        }
    }, [menusOpen, nextVideoPopupOpen, video.state.volume]);

    const onGamepadSeekAndVol = React.useCallback((axis) => {
        switch(axis) {
            case 'left': {
                onSeekPrev();
                break;
            }
            case 'right': {
                onSeekNext();
                break;
            }
            case 'up': {
                onVolumeUp();
                break;
            }
            case 'down': {
                onVolumeDown();
                break;
            }
        }
    }, [onSeekPrev, onSeekNext, onVolumeUp, onVolumeDown]);

    useContentGamepadNavigation(playerRef, GAMEPAD_HANDLER_ID, !mini);

    React.useEffect(() => {
        if (mini) return;

        gamepad?.on('buttonX', GAMEPAD_HANDLER_ID, onPlayPause);
        gamepad?.on('analogRight', GAMEPAD_HANDLER_ID, onGamepadSeekAndVol);

        return () => {
            gamepad?.off('buttonX', GAMEPAD_HANDLER_ID);
            gamepad?.off('analogRight', GAMEPAD_HANDLER_ID);
        };
    }, [mini, onPlayPause, onGamepadSeekAndVol]);

    const [torrentMetadataTimedOutFor, setTorrentMetadataTimedOutFor] = React.useState(null);
    const torrentMetadataTimedOut = torrentMetadataTimedOutFor === player.selected;
    const waitingForTorrentEpisode = !torrentMetadataTimedOut && player.metaItem?.type === 'Loading' &&
        !casting && streamingServer.baseUrl !== null &&
        player.selected?.streamRequest?.path?.type === 'series' &&
        typeof player.selected.stream.infoHash === 'string' &&
        (player.selected.stream.fileIdx === null || typeof player.selected.stream.fileIdx === 'undefined') &&
        !player.selected.stream.fileMustInclude?.length;

    React.useEffect(() => {
        if (!waitingForTorrentEpisode) return;
        const timeout = setTimeout(() => setTorrentMetadataTimedOutFor(player.selected), TORRENT_METADATA_TIMEOUT_MS);
        return () => clearTimeout(timeout);
    }, [player.selected, waitingForTorrentEpisode]);

    React.useEffect(() => {
        rescue.clear();
        cancelKeyboardSeek();
        video.unload();

        const libraryTime = player.libraryItem !== null &&
            typeof player.selected?.streamRequest?.path?.id === 'string' &&
            player.libraryItem.state.video_id === player.selected.streamRequest.path.id ?
            player.libraryItem.state.timeOffset
            :
            0;
        if (player.selected && rescue.unavailable) {
            rescue.getStart(isEpg ? 0 : libraryTime);
            rescue.report({ sign: 'no-stream' });
        } else if (player.selected && player.stream?.type === 'Ready' && streamingServerChecked && !waitingForTorrentEpisode) {
            video.load({
                stream: {
                    ...player.stream.content,
                    subtitles: streamSubtitles
                },
                autoplay: !sleepTimer.isAsleep(),
                time: rescue.getStart(isEpg ? 0 : libraryTime),
                forceTranscoding: forceTranscoding || casting,
                maxAudioChannels: settings.surroundSound ? 32 : 2,
                audioPassthrough: platform.shell.capabilities.audioPassthrough ? settings.audioPassthrough : undefined,
                hardwareDecoding: settings.hardwareDecoding,
                assSubtitlesStyling: settings.assSubtitlesStyling,
                gpuVideoProcessing: settings.gpuVideoProcessing && platform.shell.capabilities.gpuVideoProcessing,
                videoMode: settings.videoMode,
                platform: platform.name,
                streamingServerURL: streamingServer.baseUrl ?
                    casting ?
                        streamingServer.baseUrl
                        :
                        streamingServer.selected.transportUrl
                    :
                    null,
                seriesInfo: torrentMetadataTimedOut ? null : player.seriesInfo,
                mediaTitle: player.title,
            }, {
                chromecastTransport: services.chromecast.active ? services.chromecast.transport : null,
                shellTransport: platform.shell.active ? platform.shell : null,
            });
        }
    }, [rescue.attempt, rescue.unavailable, streamingServerChecked, streamingServer.baseUrl, player.selected, player.stream, streamSubtitles, forceTranscoding, casting, cancelKeyboardSeek, waitingForTorrentEpisode]);

    React.useEffect(() => {
        if (seeking) return;
        return watchTime(clock, (time) => timeChanged(time, video.state.duration, video.state.manifest?.name));
    }, [clock, timeChanged, video.state.duration, video.state.manifest, seeking]);

    React.useEffect(() => {
        if (playingOnExternalDevice.current && video.state.paused === false) {
            onPauseRequested();
        } else if (video.state.paused !== null) {
            pausedChanged(video.state.paused);
        }
    }, [video.state.paused]);

    React.useEffect(() => {
        videoParamsChanged(video.state.videoParams);
    }, [video.state.videoParams]);

    React.useEffect(() => watchTime(clock, (time) => {
        if (time !== null && video.state.duration !== null && player.introOutro !== null && player.seriesInfo !== null) {
            const from = player.introOutro?.intro?.from;
            const to = player.introOutro?.intro?.to;

            if (!skipIntroPopupDismissed.current && from !== null && (time >= from && time < to && time < (from + DISMISS_INTRO_TIME))) {
                setSkipIntroOutroType('intro');
                openIntroOutroPopup();
            } else if (from !== null && (time > (from + DISMISS_INTRO_TIME) && time < outro)) {
                closeIntroOutroPopup();
            } else if (outro !== null && time >= outro) {
                if (!settings.bingeWatching || player.nextVideo === null) {
                    if (!nextVideoPopupDismissed) {
                        setSkipIntroOutroType('outro');
                        openIntroOutroPopup();
                    }
                }
            } else {
                closeIntroOutroPopup();
            }
        } else {
            closeIntroOutroPopup();
        }
    }), [clock, player.nextVideo, player.seriesInfo, video.state.duration, player.introOutro, outro, settings.bingeWatching, nextVideoPopupDismissed, openIntroOutroPopup, closeIntroOutroPopup]);

    React.useEffect(() => {
        skipIntroPopupDismissed.current = false;
        if (!isCasting()) playingOnExternalDevice.current = false;
    }, [video.state.stream, isCasting]);

    React.useEffect(() => {
        if (video.state.stream === null || !video.state.manifest?.props.includes('videoScale')) {
            return;
        }

        video.setVideoScale(player.streamState?.videoScale ?? 'contain');
    }, [player.streamState?.videoScale, video.state.manifest, video.state.stream, video.setVideoScale]);

    React.useEffect(() => {
        if (video.state.manifest?.props.includes('mediaTitle')) {
            video.setMediaTitle(player.title);
        }
    }, [player.title, video.state.manifest, video.setMediaTitle]);

    React.useEffect(() => {
        const speed = player.streamState?.playbackSpeed;
        if (video.state.stream === null || !video.state.manifest?.props.includes('playbackSpeed') || typeof speed !== 'number') {
            return;
        }

        video.setPlaybackSpeed(speed);
    }, [player.streamState?.playbackSpeed, video.state.manifest, video.state.stream, video.setPlaybackSpeed]);

    React.useEffect(() => {
        if (!Array.isArray(video.state.audioTracks) || video.state.audioTracks.length === 0) {
            closeAudioMenu();
        }
    }, [video.state.audioTracks]);

    React.useEffect(() => {
        if (video.state.playbackSpeed === null) {
            closeSpeedMenu();
        }
    }, [video.state.playbackSpeed]);

    React.useEffect(() => {
        const toastFilter = (item) => item?.dataset?.type === 'CoreEvent';
        toast.addFilter(toastFilter);
        const onCastStateChange = () => {
            setCasting(services.chromecast.active && services.chromecast.transport.getCastState() === cast.framework.CastState.CONNECTED);
        };
        const onChromecastServiceStateChange = () => {
            onCastStateChange();
            if (services.chromecast.active) {
                services.chromecast.transport.on(
                    cast.framework.CastContextEventType.CAST_STATE_CHANGED,
                    onCastStateChange
                );
            }
        };
        const onCoreEvent = (name) => {
            if (name === 'PlayingOnDevice') {
                playingOnExternalDevice.current = true;
                onPauseRequested();
            }
        };
        services.chromecast.on('stateChanged', onChromecastServiceStateChange);
        core.on('event', onCoreEvent);
        onChromecastServiceStateChange();
        return () => {
            toast.removeFilter(toastFilter);
            services.chromecast.off('stateChanged', onChromecastServiceStateChange);
            core.off('event', onCoreEvent);
            if (services.chromecast.active) {
                services.chromecast.transport.off(
                    cast.framework.CastContextEventType.CAST_STATE_CHANGED,
                    onCastStateChange
                );
            }
        };
    }, []);

    React.useEffect(() => {
        if (settings.pauseOnMinimize && (platform.shell.state.windowClosed || platform.shell.state.windowHidden)) {
            onPauseRequested();
        }
    }, [settings.pauseOnMinimize, platform.shell.state.windowClosed, platform.shell.state.windowHidden]);

    React.useEffect(() => {
        if (video.state.stream === null || typeof player?.title !== 'string') {
            discordTimestamps.current = EMPTY_DISCORD_TIMESTAMPS;
            discord.setActivity(null);
            return;
        }

        const image = [metaItemContent?.poster, metaItemContent?.background].find((url) => typeof url === 'string' && url.length > 0 && !url.startsWith(streamingServer.selected?.transportUrl)) ?? null;
        return watchTime(clock, (time) => {
            const { activity, timestamps } = getPlaybackDiscordActivity({
                title: player.title,
                image,
                paused: video.state.paused,
                time,
                duration: video.state.duration,
                timestamps: discordTimestamps.current,
            });

            discordTimestamps.current = timestamps;
            discord.setActivity(activity);
        });
    }, [clock, discord.setActivity, player?.title, metaItemContent, streamingServer.selected?.transportUrl, video.state.duration, video.state.paused, video.state.stream]);

    React.useEffect(() => {
        return () => {
            discord.setActivity(null);
        };
    }, [discord.setActivity]);

    useMediaSession(video.state, player, fullscreen, onPlayRequested, onPauseRequested, onNextVideoRequested);

    React.useEffect(() => {
        const onMediaKey = (action) => {
            switch (action) {
                case 'play-pause':
                    if (video.state.paused !== null) {
                        video.state.paused ? onPlayRequested() : onPauseRequested();
                    }
                    break;
                case 'play':
                    onPlayRequested();
                    break;
                case 'pause':
                    onPauseRequested();
                    break;
                case 'next-track':
                    if (!isEpg && player.nextVideo !== null) {
                        video.setTime(0);
                        onNextVideoRequested();
                    }
                    break;
            }
        };
        platform.shell.on('media-key', onMediaKey);
        return () => platform.shell.off('media-key', onMediaKey);
    }, [isEpg, video.state.paused, player.nextVideo, onPlayRequested, onPauseRequested, onNextVideoRequested]);

    usePlayerShortcut('seekForward', React.useCallback((combo) => {
        const seekDuration = combo === 1 ? settings.seekShortTimeDuration : settings.seekTimeDuration;
        onKeyboardSeekRequested(seekDuration);
    }, [settings.seekShortTimeDuration, settings.seekTimeDuration, onKeyboardSeekRequested]), !menusOpen && canSeek);

    usePlayerShortcut('seekBackward', React.useCallback((combo) => {
        const seekDuration = combo === 1 ? settings.seekShortTimeDuration : settings.seekTimeDuration;
        onKeyboardSeekRequested(-seekDuration);
    }, [settings.seekShortTimeDuration, settings.seekTimeDuration, onKeyboardSeekRequested]), !menusOpen && canSeek);

    usePlayerShortcut('mute', React.useCallback(() => {
        video.state.muted === true ? onUnmuteRequested() : onMuteRequested();
    }, [onMuteRequested, onUnmuteRequested, video.state.muted]), !menusOpen);

    usePlayerShortcut('volume', React.useCallback((combo) => {
        if (video.state.volume !== null) {
            const volume = combo === 0 ? Math.min(video.state.volume + 5, 200) : Math.max(video.state.volume - 5, 0);
            onVolumeChangeRequested(volume);
        }
    }, [onVolumeChangeRequested, video.state.volume]), !menusOpen);

    usePlayerShortcut('audioMenu', React.useCallback(() => {
        closeMenus();
        if (video.state?.audioTracks?.length > 0) {
            toggleAudioMenu();
        }
    }, [closeMenus, video.state?.audioTracks?.length, toggleAudioMenu]));

    usePlayerShortcut('infoMenu', React.useCallback(() => {
        closeMenus();
        if (player.metaItem?.type === 'Ready') {
            toggleSideDrawer();
        }
    }, [closeMenus, player.metaItem?.type, toggleSideDrawer]));

    usePlayerShortcut('speedMenu', React.useCallback(() => {
        closeMenus();
        if (video.state.playbackSpeed !== null) {
            toggleSpeedMenu();
        }
    }, [closeMenus, video.state.playbackSpeed, toggleSpeedMenu]));

    usePlayerShortcut('speed', React.useCallback((combo) => {
        if (video.state.playbackSpeed !== null) {
            onPlaybackSpeedChanged(stepSpeed(video.state.playbackSpeed, combo === 0 ? -1 : 1));
        }
    }, [video.state.playbackSpeed, onPlaybackSpeedChanged]), !menusOpen || speedMenuOpen);

    usePlayerShortcut('videoScale', onVideoScaleChanged, !menusOpen && video.state.videoScale !== null);

    const selectedStream = player.selected?.stream;
    const statisticsMenuAvailable = streamingServer?.statistics?.type !== 'Err'
        && typeof selectedStream?.infoHash === 'string';

    const finishDetailsHold = React.useCallback(() => {
        const hold = detailsHold.current;
        if (hold === null) return null;

        detailsHold.current = null;
        if (hold.phase === 'pending') {
            clearTimeout(hold.timer);
        } else {
            closeStatisticsMenu();
        }
        return hold.phase;
    }, [closeStatisticsMenu]);

    const releaseDetailsHold = React.useCallback(() => {
        if (finishDetailsHold() !== 'pending') return;

        closeMenus();
        if (statisticsMenuAvailable) {
            toggleStatisticsMenu();
        }
    }, [finishDetailsHold, closeMenus, statisticsMenuAvailable, toggleStatisticsMenu]);

    usePlayerShortcut('statisticsMenu', React.useCallback(() => {
        if (detailsHold.current !== null || isPlaybackSpeedHoldActive()) return;

        const hold = { phase: 'pending', timer: null };
        hold.timer = setTimeout(() => {
            hold.phase = 'held';
            hold.timer = null;
            if (statisticsMenuAvailable) {
                closeMenus();
                openStatisticsMenu();
            }
        }, HOLD_DELAY);
        detailsHold.current = hold;
    }, [statisticsMenuAvailable, closeMenus, openStatisticsMenu, isPlaybackSpeedHoldActive]), routeFocused);

    usePlayerShortcut('playNext', React.useCallback(() => {
        closeMenus();
        if (!isEpg && player.nextVideo !== null) {
            nextVideo();
            const deepLinks = player.nextVideo.deepLinks;
            handleNextVideoNavigation(deepLinks, false, false);
        }
    }, [isEpg, closeMenus, player.nextVideo, nextVideo, handleNextVideoNavigation]));

    usePlayerShortcut('exit', React.useCallback(() => {
        closeMenus();
        // With a menu open this press only closes the menu, and the film goes on.
        if (menusOpen) return;
        if (pinned) {
            onUnpin();
            return;
        }
        // When escExitFullscreen is enabled, FullscreenProvider handles the first
        // Escape press by leaving fullscreen. Only skip navigating back in that case,
        // otherwise Escape would never exit the player in windowed mode.
        if (settings.escExitFullscreen && fullscreen) {
            return;
        }
        goBack();
    }, [closeMenus, menusOpen, pinned, onUnpin, settings.escExitFullscreen, fullscreen, goBack]));

    React.useLayoutEffect(() => {
        if (!routeFocused) {
            finishDetailsHold();
        }

        const onKeyDown = (e) => {
            const keyboardKey = getKeyboardShortcutKey(e);
            if (keyboardKey !== 'Space' || e.repeat) return;
            if (menusOpen || detailsHold.current !== null || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

            startPlaybackSpeedHold('keyboard');
        };

        const onKeyUp = (e) => {
            const keyboardKeys = getKeyboardShortcutKeys(e);

            if (keyboardKeys.includes('KeyD') || keyboardKeys.includes('D')) {
                releaseDetailsHold();
                return;
            }

            if (!keyboardKeys.includes('Space') && !keyboardKeys.includes('ArrowRight') && !keyboardKeys.includes('ArrowLeft')) return;
            if (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && keyboardKeys.includes('Space'))) {
                if (keyboardKeys.includes('Space')) finishPlaybackSpeedHold('keyboard');
                return;
            }

            if (keyboardKeys.includes('ArrowRight') || keyboardKeys.includes('ArrowLeft')) {
                releaseKeyboardSeek();
                setImmersed(false);
                setImmersedDebounced(true);
                return;
            }
            if (keyboardKeys.includes('Space')) {
                const phase = finishPlaybackSpeedHold('keyboard');
                if (phase === 'pending' && !menusOpen && video.state.paused !== null) {
                    if (video.state.paused) {
                        onPlayRequested();
                        setSeeking(false);
                    } else {
                        onPauseRequested();
                    }
                }
            }
        };

        const onWheel = ({ deltaY }) => {
            if (menusOpen || video.state.volume === null) return;

            if (deltaY > 0) {
                onVolumeChangeRequested(Math.max(video.state.volume - 5, 0));
            } else {
                if (video.state.volume < 100) {
                    onVolumeChangeRequested(Math.min(video.state.volume + 5, 100));
                }
            }
        };

        const onMouseDownHold = (e) => {
            if (e.button !== 0) return; // left mouse button only
            // Held, the small window is moved.
            if (small || menusOpen || detailsHold.current !== null) return;
            if (controlBarRef.current && controlBarRef.current.contains(e.target)) return;

            startPlaybackSpeedHold('pointer');
        };

        const onMouseUp = (e) => {
            if (e.button !== 0) return;

            finishPlaybackSpeedHold('pointer');
        };

        const onBlur = () => {
            cancelPlaybackSpeedHold();
            finishDetailsHold();
            flushKeyboardSeek();
            setImmersed(false);
            setImmersedDebounced(true);
        };

        if (routeFocused) {
            window.addEventListener('keyup', onKeyUp);
            window.addEventListener('keydown', onKeyDown);
            window.addEventListener('wheel', onWheel);
            window.addEventListener('mousedown', onMouseDownHold);
            window.addEventListener('mouseup', onMouseUp);
            window.addEventListener('blur', onBlur);
        } else {
            cancelKeyboardSeek();
        }
        return () => {
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('wheel', onWheel);
            window.removeEventListener('mousedown', onMouseDownHold);
            window.removeEventListener('mouseup', onMouseUp);
            window.removeEventListener('blur', onBlur);
        };
    }, [routeFocused, small, menusOpen, video.state.volume, video.state.paused, finishDetailsHold, releaseDetailsHold, cancelKeyboardSeek, flushKeyboardSeek, releaseKeyboardSeek, startPlaybackSpeedHold, finishPlaybackSpeedHold, cancelPlaybackSpeedHold]);

    React.useEffect(() => {
        video.events.on('error', onError);
        video.events.on('ended', onEnded);

        return () => {
            video.events.off('error', onError);
            video.events.off('ended', onEnded);
        };
    }, [onEnded, onError]);

    React.useEffect(() => {
        const onBarMouseUp = () => {
            if (!barPressed.current) return;

            barPressed.current = false;
            setImmersedDebounced(true);
        };

        window.addEventListener('mouseup', onBarMouseUp);
        window.addEventListener('blur', onBarMouseUp);
        pip.window?.addEventListener('mouseup', onBarMouseUp);
        return () => {
            window.removeEventListener('mouseup', onBarMouseUp);
            window.removeEventListener('blur', onBarMouseUp);
            pip.window?.removeEventListener('mouseup', onBarMouseUp);
        };
    }, [pip.window]);

    React.useLayoutEffect(() => {
        return () => {
            clearTimeout(detailsHold.current?.timer);
            setImmersedDebounced.cancel();
            onPlayRequestedDebounced.cancel();
            onPauseRequestedDebounced.cancel();
        };
    }, []);

    const episode = metaItemContent?.videos?.find(({ id }) => id === player.selected?.streamRequest?.path?.id);
    const episodeLabel = episode && [
        Number.isInteger(episode.season) && Number.isInteger(episode.episode) ? `S${episode.season} E${episode.episode}` : null,
        episode.title !== metaItemContent.name ? episode.title : null,
    ].filter(Boolean).join(' · ');
    const what = episodeLabel ? 'episode' : 'film';
    const captionTrack = extraSubtitleTracks.find(({ id }) => id === selectedExtraSubtitleTrackId) ?? null;
    const [captionUrl, captionFallbackUrl, captionBuffer] = [captionTrack?.url ?? null, captionTrack?.fallbackUrl ?? null, captionTrack?.buffer ?? null];
    const captionFile = React.useMemo(() => (
        captionUrl !== null || captionBuffer !== null ? { url: captionUrl, fallbackUrl: captionFallbackUrl, buffer: captionBuffer } : null
    ), [captionUrl, captionFallbackUrl, captionBuffer]);
    usePlayerSession({
        containerRef: video.containerRef,
        clock,
        state: video.state,
        captionFile,
        metaId: id ?? null,
        type: type ?? null,
        videoId: videoId ?? null,
        title: (episodeLabel ? metaItemContent.name : player.title) ?? '',
        subtitle: episodeLabel || null,
        poster: metaItemContent?.poster ?? null,
        sourceUrl: player.stream?.type === 'Ready' ? player.stream.content.url ?? null : null,
        stopped: rescue.failure !== null,
        skipMs: settings.seekTimeDuration,
        controls: {
            seek: onSeekRequested,
            setPaused: (paused) => paused ? onPauseRequested() : onPlayRequested(),
            // Only for now: watching together uses tiny steps to stay in time, which must not become the saved speed.
            setSpeed: (speed, shown) => {
                const next = clampSpeed(speed);
                setNudge(shown !== undefined && Math.abs(shown - next) > 0.005 ? { speed: next, shown } : null);
                video.setPlaybackSpeed(next);
            },
            setVolume: onVolumeChangeRequested,
            setMuted: (muted) => muted ? onMuteRequested() : onUnmuteRequested(),
            setCaptionDelay: subtitlesMenuProps.onExtraSubtitlesDelayChanged,
            next: !isEpg && player.nextVideo !== null ? onNextVideoRequested : null,
        },
    });

    const onChooseSource = type && id ? () => {
        navigate(['/metadetails', type, id, videoId].filter(Boolean).map((part, index) => index === 0 ? part : encodeURIComponent(part)).join('/'), { replace: true });
    } : null;
    // The rest of the buttons, for the options menu. The bar only has the ones people use all the time.
    const fromOptions = (icon, label, open, title) => ({
        icon,
        label,
        title,
        onClick: () => {
            closeOptionsMenu();
            open();
        },
    });
    const optionsExtras = [
        ...(Array.isArray(video.state.audioTracks) && video.state.audioTracks.length > 0 ? [fromOptions('audio-tracks', t('AUDIO'), toggleAudioMenu)] : []),
        ...(shownSpeed !== null ? [fromOptions('speed', 'Speed', toggleSpeedMenu)] : []),
        ...ControlBar.PANELS.filter(({ name }) => name !== 'link').map(({ name, icon, label, title }) => fromOptions(icon, label, () => togglePanel(name), title)),
        fromOptions(video.state.videoScale !== null ? VIDEO_SCALE_ICONS[video.state.videoScale] : 'video-scale-fit', 'Size', () => togglePanel('scale')),
        ...(platform.shell.active && shellCastSupported ? [fromOptions('cast', t('CAST'), toggleCastDevicesMenu)] : []),
        ...(filmWindow.ready ? [fromOptions('pin', 'Pin on top', () => pin(filmRatio))] : pip.supported ? [fromOptions(pip.active ? 'pip-exit' : 'pin', pip.active ? 'Back' : 'Pin on top', pip.toggle)] : []),
        ...(statisticsMenuAvailable ? [{
            icon: 'network',
            label: t('PLAYER_STATISTICS'),
            onClick: () => {
                closeOptionsMenu();
                openStatisticsMenu();
            },
        }] : []),
    ];
    const openMenu = openPanel ?? (subtitlesMenuOpen ? 'subtitles' : audioMenuOpen ? 'audio' : speedMenuOpen ? 'speed' :
        statisticsMenuOpen ? 'statistics' : castDevicesMenuOpen ? 'cast' : optionsMenuOpen ? 'options' : null);

    return (
        <div ref={playerRef} style={{ '--bar-size': Math.min(glassPrefs.barSize, largestBar) / 100 }} className={classnames(styles['player-container'], { [styles['overlayHidden']]: overlayHidden, [styles['native']]: native, [styles['mini']]: mini && small, [styles['away']]: mini && !small })}
            onMouseDown={onContainerMouseDown}
            onMouseMove={onContainerMouseMove}
            onMouseLeave={onContainerMouseLeave}>
            <Video
                ref={video.containerRef}
                captionsAside={subtitlesMenuOpen && !subtitlesSheet}
                className={classnames(styles['layer'], styles['video-layer'], { [styles['raised']]: subtitlesRaised })}
                onClick={onVideoClick}
                onDoubleClick={onVideoDoubleClick}
            />
            {
                !video.state.loaded ?
                    <div className={classnames(styles['layer'], styles['background-layer'])}>
                        <img className={styles['image']} src={metaItemContent?.background} />
                    </div>
                    :
                    null
            }
            {rescue.finder !== null ? <SourceFinder key={rescue.attempt} {...rescue.finder} /> : null}
            {
                small ?
                    <SmallPlayer
                        frameRef={playerRef}
                        pinned={pinned}
                        native={native}
                        ratio={filmRatio}
                        paused={video.state.paused}
                        clock={clock}
                        duration={video.state.duration}
                        hidden={overlayHidden}
                        onPlayPause={video.state.paused ? onPlayRequested : onPauseRequested}
                        onExpand={pinned ? onUnpin : onExpand}
                        onClose={closeMini}
                    />
                    :
                    <React.Fragment>
                        {
                            (videoLoading || rescue.busy) && rescue.failure === null ?
                                <Buffering
                                    ref={bufferingRef}
                                    className={classnames(styles['layer'], styles['buffering-layer'])}
                                    logo={metaItemContent?.logo}
                                    progress={statistics.progress}
                                    note={rescue.note}
                                    onAnotherSource={rescue.slow && type && id && videoId ? () => rescue.report({ sign: 'stuck' }) : null}
                                    statistics={loadingStatisticsEnabled && statisticsMenuAvailable && statistics.infoHash !== null ? statistics : null}
                                />
                                :
                                null
                        }
                        {
                            rescue.failure !== null ?
                                <Error
                                    ref={errorRef}
                                    className={classnames(styles['layer'], styles['error-layer'])}
                                    stream={player.selected?.stream}
                                    failure={rescue.failure}
                                    onRetry={rescue.retry}
                                    onNextSource={rescue.move}
                                    onChooseSource={onChooseSource}
                                    onOpenSettings={() => navigate('/settings/streaming')}
                                />
                                :
                                null
                        }
                        {
                            menusOpen ?
                                <div className={styles['layer']} />
                                :
                                null
                        }
                        {
                            video.state.volume !== null && overlayHidden ?
                                <VolumeChangeIndicator
                                    muted={video.state.muted}
                                    volume={video.state.volume}
                                />
                                :
                                null
                        }
                        <ContextMenu on={pip.window === null ? [video.containerRef, bufferingRef, errorRef] : [bufferingRef, errorRef]} autoClose>
                            <OptionsMenu
                                className={classnames(styles['layer'], styles['menu-layer'])}
                                stream={player?.selected?.stream}
                                video={video}
                                playbackDevices={playbackDevices}
                                extraSubtitlesTracks={extraSubtitleTracks}
                                selectedExtraSubtitlesTrackId={selectedExtraSubtitleTrackId}
                                downloadItem={downloadItem}
                                onDownload={canAddDownload && player.selected?.streamRequest && player.selected?.metaRequest ? onDownload : null}
                                onToggleDownload={toggleDownload}
                            />
                        </ContextMenu>
                        <PlayerNavBar
                            className={classnames(styles['layer'], styles['nav-bar-layer'])}
                            title={(episodeLabel ? metaItemContent.name : player.title) ?? ''}
                            subtitle={episodeLabel}
                            hdrInfo={video.state.hdrInfo}
                            showClock={settings.showClockInPlayer}
                            onMouseDown={onBarMouseDown}
                        />
                        {
                            player.metaItem?.type === 'Ready' ?
                                <SideDrawerButton
                                    className={classnames(styles['layer'], styles['side-drawer-button-layer'], { [styles['hidden']]: sideDrawerOpen })}
                                    onClick={toggleSideDrawer}
                                />
                                :
                                null
                        }
                        {
                            sleepTimer.sleep !== null ?
                                <SleepChip
                                    className={classnames(styles['layer'], styles['sleep-layer'], { [styles['fading']]: sleepTimer.fading })}
                                    sleep={sleepTimer.sleep}
                                    fading={sleepTimer.fading}
                                    what={what}
                                    onAddTime={sleepTimer.addTime}
                                />
                                :
                                null
                        }
                        {
                            pip.window !== null ?
                                <PictureInPictureWindow
                                    className={classnames(styles['player-container'], { [styles['overlayHidden']]: overlayHidden })}
                                    videoClassName={classnames(styles['layer'], videoStyles['video-container'])}
                                    pictureInPictureWindow={pip.window}
                                    videoRef={video.containerRef}
                                    onVideoClick={onVideoClick}
                                />
                                :
                                null
                        }
                        <ControlBar
                            key={pip.window === null ? 'page' : 'picture-in-picture'}
                            ref={controlBarRef}
                            container={pip.window?.document.body}
                            className={classnames(styles['layer'], styles['control-bar-layer'])}
                            paused={video.state.paused}
                            clock={clock}
                            seekTime={keyboardSeekTime}
                            duration={video.state.duration}
                            volume={video.state.volume}
                            muted={video.state.muted}
                            playbackSpeed={shownSpeed}
                            pictureInPicture={pip.active}
                            pictureInPictureSupported={pip.supported}
                            captionsAvailable={video.state.stream !== null}
                            openMenu={openMenu}
                            hidden={overlayHidden}
                            subtitlesLoading={subtitlesLoading}
                            audioTracks={video.state.audioTracks}
                            metaItem={player.metaItem}
                            nextVideo={isEpg ? null : player.nextVideo}
                            stream={player.selected !== null ? player.selected.stream : null}
                            introOutro={player?.introOutro}
                            onPlayRequested={onPlayRequested}
                            onPauseRequested={onPauseRequested}
                            onNextVideoRequested={onNextVideoRequested}
                            onMuteRequested={onMuteRequested}
                            onUnmuteRequested={onUnmuteRequested}
                            onVolumeChangeRequested={onVolumeChangeRequested}
                            onSeekRequested={onSeekRequested}
                            onSeekStepRequested={onSeekStepRequested}
                            seekStep={settings.seekTimeDuration}
                            onToggleOptionsMenu={toggleOptionsMenu}
                            shellCastSupported={shellCastSupported}
                            onToggleCastDevicesMenu={toggleCastDevicesMenu}
                            onToggleSubtitlesMenu={toggleSubtitlesMenu}
                            onToggleAudioMenu={toggleAudioMenu}
                            onToggleSpeedMenu={toggleSpeedMenu}
                            onTogglePanel={togglePanel}
                            onLargestChanged={setLargestBar}
                            live={livePlayback}
                            seekable={canSeek}
                            buffering={video.state.buffering || !video.state.loaded}
                            onTogglePictureInPicture={pip.toggle}
                            menusHidden={pip.window !== null}
                            onToggleSideDrawer={toggleSideDrawer}
                            buttonsMenuOpen={buttonsMenuOpen}
                            onToggleButtonsMenu={toggleButtonsMenu}
                            onCloseButtonsMenu={closeButtonsMenu}
                            onMouseDown={onBarMouseDown}
                            onTouchEnd={onContainerMouseLeave}
                        />
                        <Indicator
                            className={classnames(styles['layer'], styles['indicator-layer'])}
                            videoState={indicated}
                            disabled={subtitlesMenuOpen || speedMenuOpen}
                        />
                        {
                            (nextVideoPopupOpen || (sleptAtEnd && !isEpg && player.nextVideo !== null)) && openMenu === null ?
                                <NextVideoPopup
                                    className={classnames(styles['layer'], styles['menu-layer'], styles['next-layer'])}
                                    metaItem={metaItemContent}
                                    nextVideo={upcomingVideo}
                                    isEpg={isEpg}
                                    onDismiss={onDismissNextVideoPopup}
                                    onNextVideoRequested={isEpg ? undefined : onNextVideoRequested}
                                />
                                :
                                null
                        }
                        {
                            introOutroPopupOpen ?
                                <IntroOutroPopup
                                    className={classnames(styles['layer'], styles['intro-outro-layer'])}
                                    onClick={onIntroOutroButtonClicked}
                                    onDismiss={onDismissIntroOutroPopup}
                                    type={skipIntroOutroType}
                                />
                                :
                                null
                        }
                        <Transition when={statisticsMenuOpen} name={'fade'}>
                            <StatisticsMenu
                                className={classnames(styles['layer'], styles['menu-layer'])}
                                {...statistics}
                            />
                        </Transition>
                        <Transition when={castDevicesMenuOpen} name={'fade'}>
                            <CastDevicesMenu
                                className={classnames(styles['layer'], styles['menu-layer'])}
                                devices={castDevices}
                                loading={castDevicesLoading}
                                onDeviceSelected={onCastDeviceSelected}
                            />
                        </Transition>
                        <Transition when={sideDrawerOpen} name={'slide-left'}>
                            <SideDrawer
                                className={classnames(styles['layer'], styles['side-drawer-layer'])}
                                metaItem={metaItemContent}
                                seriesInfo={player.seriesInfo}
                                isEpg={isEpg}
                                closeSideDrawer={closeSideDrawer}
                                selected={player.selected?.streamRequest?.path?.id}
                            />
                        </Transition>
                        <Transition when={subtitlesMenuOpen && !subtitlesSheet} name={subtitlesPanel ? 'slide-left' : 'fade'}>
                            <SubtitlesMenu
                                className={classnames(styles['layer'], subtitlesPanel ? styles['side-drawer-layer'] : styles['menu-layer'])}
                                layout={subtitlesPanel ? 'panel' : null}
                                onClose={closeSubtitlesMenu}
                                editor={captionEditor}
                                {...subtitlesMenuProps}
                            />
                        </Transition>
                        <BottomSheet
                            className={styles['subtitles-sheet']}
                            title={t('SUBTITLES')}
                            show={subtitlesMenuOpen && subtitlesSheet}
                            onCloseRequest={closeSubtitlesMenu}
                            closeOnContentClick={false}
                        >
                            <SubtitlesMenu layout={'sheet'} editor={captionEditor} {...subtitlesMenuProps} />
                        </BottomSheet>
                        <Transition when={audioMenuOpen} name={'fade'}>
                            <AudioMenu
                                className={classnames(styles['layer'], styles['menu-layer'])}
                                audioTracks={video.state.audioTracks}
                                selectedAudioTrackId={video.state.selectedAudioTrackId}
                                pendingAudioTrackId={pendingAudioTrackId}
                                onAudioTrackSelected={onAudioTrackSelected}
                                audioOutput={audioOutput}
                                audioDelay={audioDelay}
                                onAudioDelayChanged={onAudioDelayChanged}
                            />
                        </Transition>
                        <Transition when={speedMenuOpen} name={'fade'}>
                            <SpeedMenu
                                className={classnames(styles['layer'], styles['menu-layer'])}
                                playbackSpeed={shownSpeed}
                                onPlaybackSpeedChanged={onPlaybackSpeedChanged}
                            />
                        </Transition>
                        <Transition when={optionsMenuOpen} name={'fade'}>
                            <OptionsMenu
                                className={classnames(styles['layer'], styles['menu-layer'])}
                                container={pip.window?.document.body}
                                extras={pip.window === null ? optionsExtras : undefined}
                                stream={player.selected?.stream}
                                video={video}
                                playbackDevices={playbackDevices}
                                extraSubtitlesTracks={extraSubtitleTracks}
                                selectedExtraSubtitlesTrackId={selectedExtraSubtitleTrackId}
                                downloadItem={downloadItem}
                                onDownload={canAddDownload && player.selected?.streamRequest && player.selected?.metaRequest ? onDownload : null}
                                onToggleDownload={toggleDownload}
                            />
                        </Transition>
                        <Transition when={openPanel === 'scale'} name={'fade'}>
                            <PanelMenu className={classnames(styles['layer'], styles['menu-layer'], styles['size-layer'])}><ScaleMenu scale={video.state.videoScale} onChange={setVideoScale} largestBar={largestBar} /></PanelMenu>
                        </Transition>
                        <Transition when={openPanel === 'night'} name={'fade'}>
                            <PanelMenu className={classnames(styles['layer'], styles['menu-layer'])} wide={true}>
                                <SleepPicker what={what} />
                                <NightPanel />
                            </PanelMenu>
                        </Transition>
                        <Transition when={openPanel === 'clip'} name={'fade'}>
                            <PanelMenu className={classnames(styles['layer'], styles['menu-layer'])}><ClipPanel /></PanelMenu>
                        </Transition>
                        <Transition when={openPanel === 'link'} name={'fade'}>
                            <PanelMenu className={classnames(styles['layer'], styles['menu-layer'])}><LinkPanel /></PanelMenu>
                        </Transition>
                        <Transition when={liveSyncMenuOpen} name={'fade'}>
                            <LiveSyncSubtitlesModal
                                {...liveSyncMenuProps}
                                onClose={closeLiveSyncMenu}
                            />
                        </Transition>
                    </React.Fragment>
            }
        </div>
    );
};

const PlayerFallback = () => (
    <div className={classnames(styles['player-container'])} />
);

module.exports = withCoreSuspender(Player, PlayerFallback);
