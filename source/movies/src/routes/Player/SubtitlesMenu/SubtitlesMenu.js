// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { languages } = require('stremio/common');
const { DEFAULT_SUBTITLES_LANGUAGE, LOCAL_SUBTITLES_LANGUAGE } = require('stremio/common/CONSTANTS');
const { Button } = require('stremio/components');
const { default: SegmentedControl } = require('stremio/components/SegmentedControl');
const { default: CaptionEditor } = require('stremio/glass/player/captions/CaptionEditor');
const { default: CaptionSample } = require('stremio/glass/player/captions/CaptionSample');
const { default: GlassIcon } = require('stremio/glass/icons');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { getSyncRank } = require('../subtitleSync');
const styles = require('./styles');
const { t } = require('i18next');
const { default: AutoSync } = require('./AutoSync');
const { default: DelayControl } = require('./DelayControl');
const { default: SyncButton } = require('./SyncButton');
const { default: SubtitleVariant } = require('./SubtitleVariant');
const { default: lazyPart } = require('stremio/glass/player/lazyPart');

const CaptionSync = lazyPart(() => import('stremio/glass/media/CaptionSync'));

const TABS = [
    { value: 'track', label: 'Language' },
    { value: 'style', label: 'Style' },
    { value: 'timing', label: 'Timing' },
];
const CAPTION_FILES = '.srt,.vtt';

const ORIGIN_PRIORITIES = [
    'LOCAL',
    'EMBEDDED',
    'EXCLUSIVE',
];

const normalizeTracksLang = (tracks) => tracks.map((track) => ({
    ...track,
    lang: languages.toCode(track.lang),
}));

const sortByValues = (items, values, getValue = (item) => item) => items.sort((a, b) => {
    const left = values.indexOf(getValue(a));
    const right = values.indexOf(getValue(b));
    if (left === -1 && right === -1) return 0;
    if (left === -1) return 1;
    if (right === -1) return -1;
    return left - right;
});

const getLanguageLabel = (lang) => lang === 'local' ? t('LOCAL') : !lang || lang === 'und' ? 'Unknown' : languages.label(lang);

const SubtitlesMenu = React.memo(React.forwardRef((props, ref) => {
    const subtitlesTracks = React.useMemo(() => {
        return normalizeTracksLang(Array.isArray(props.subtitlesTracks) ? props.subtitlesTracks : []);
    }, [props.subtitlesTracks]);

    const extraSubtitlesTracks = React.useMemo(() => {
        return normalizeTracksLang(Array.isArray(props.extraSubtitlesTracks) ? props.extraSubtitlesTracks : []);
    }, [props.extraSubtitlesTracks]);

    const allSubtitles = React.useMemo(() => {
        return subtitlesTracks.concat(extraSubtitlesTracks);
    }, [subtitlesTracks, extraSubtitlesTracks]);

    const selectedSubtitlesLanguage = React.useMemo(() => {
        return typeof props.selectedSubtitlesTrackId === 'string' ?
            subtitlesTracks
                .reduce((selectedSubtitlesLanguage, { id, lang }) => {
                    if (id === props.selectedSubtitlesTrackId) {
                        return lang;
                    }

                    return selectedSubtitlesLanguage;
                }, null)
            :
            typeof props.selectedExtraSubtitlesTrackId === 'string' ?
                extraSubtitlesTracks
                    .reduce((selectedSubtitlesLanguage, { id, lang }) => {
                        if (id === props.selectedExtraSubtitlesTrackId) {
                            return lang;
                        }

                        return selectedSubtitlesLanguage;
                    }, null)
                :
                null;
    }, [subtitlesTracks, extraSubtitlesTracks, props.selectedSubtitlesTrackId, props.selectedExtraSubtitlesTrackId]);

    const subtitlesLanguages = React.useMemo(() => {
        const userLanguage = languages.toCode(props.subtitlesLanguage) ?? DEFAULT_SUBTITLES_LANGUAGE;
        const interfaceLanguage = languages.toCode(props.interfaceLanguage) ?? DEFAULT_SUBTITLES_LANGUAGE;
        const priorities = [LOCAL_SUBTITLES_LANGUAGE, userLanguage, interfaceLanguage];
        const allowedLanguages = [LOCAL_SUBTITLES_LANGUAGE, languages.toCode(props.subtitlesLanguage), languages.toCode(props.secondarySubtitlesLanguage), selectedSubtitlesLanguage];
        const langs = [...new Set(allSubtitles.map(({ lang }) => lang))]
            .filter((lang) => !props.subtitlesHideOtherLangs || allowedLanguages.includes(lang))
            .sort((a, b) => a.localeCompare(b));
        return sortByValues(langs, priorities);
    }, [allSubtitles, props.subtitlesLanguage, props.secondarySubtitlesLanguage, props.subtitlesHideOtherLangs, selectedSubtitlesLanguage, props.interfaceLanguage]);

    const subtitlesTracksForLanguage = React.useMemo(() => {
        const tracks = allSubtitles.filter(({ lang }) => lang === selectedSubtitlesLanguage);
        return sortByValues(tracks, ORIGIN_PRIORITIES, ({ origin }) => origin)
            .sort((a, b) => getSyncRank(a) - getSyncRank(b));
    }, [allSubtitles, selectedSubtitlesLanguage]);
    const onMouseDown = React.useCallback((event) => {
        event.nativeEvent.subtitlesMenuClosePrevented = true;
    }, []);
    const subtitlesLanguageOnSelect = React.useCallback((selectedLang) => {
        const tracks = allSubtitles.filter(({ lang }) => lang === selectedLang);
        const track = sortByValues(tracks, ORIGIN_PRIORITIES, ({ origin }) => origin)
            .sort((a, b) => getSyncRank(a) - getSyncRank(b))
            .shift();

        if (!track) {
            if (typeof props.onSubtitlesTrackSelected === 'function') {
                props.onSubtitlesTrackSelected(null);
            }
            if (typeof props.onExtraSubtitlesTrackSelected === 'function') {
                props.onExtraSubtitlesTrackSelected(null);
            }
        } else if (track.embedded) {
            if (typeof props.onSubtitlesTrackSelected === 'function') {
                props.onSubtitlesTrackSelected(track);
            }
        } else {
            if (typeof props.onExtraSubtitlesTrackSelected === 'function') {
                props.onExtraSubtitlesTrackSelected(track);
            }
        }
    }, [allSubtitles, props.onSubtitlesTrackSelected, props.onExtraSubtitlesTrackSelected]);
    const subtitlesLanguageOnClick = React.useCallback((event) => {
        subtitlesLanguageOnSelect(event.currentTarget.dataset.lang);
    }, [subtitlesLanguageOnSelect]);
    const subtitlesTrackOnSelect = React.useCallback((track) => {
        if (track.embedded) {
            if (typeof props.onSubtitlesTrackSelected === 'function') {
                props.onSubtitlesTrackSelected(track);
            }
        } else {
            if (typeof props.onExtraSubtitlesTrackSelected === 'function') {
                props.onExtraSubtitlesTrackSelected(track);
            }
        }
    }, [props.onSubtitlesTrackSelected, props.onExtraSubtitlesTrackSelected]);
    const autoSyncState = props.autoSync ? props.autoSync.state : null;
    const previousAutoSyncState = React.useRef(autoSyncState);
    const [autoSyncSucceeded, setAutoSyncSucceeded] = React.useState(false);
    React.useEffect(() => {
        setAutoSyncSucceeded(previousAutoSyncState.current === 'syncing' && autoSyncState === 'synced');
        previousAutoSyncState.current = autoSyncState;
    }, [autoSyncState]);
    const [tab, setTab] = React.useState('track');
    const fileInput = React.useRef(null);
    const openFilePicker = React.useCallback(() => fileInput.current?.click(), []);
    const onFileChange = React.useCallback((event) => {
        const [file] = event.currentTarget.files;
        if (file) {
            props.editor.onFile(file);
        }
        event.currentTarget.value = '';
        event.currentTarget.blur();
    }, [props.editor]);
    const variants = subtitlesTracksForLanguage.map((track) => (
        <SubtitleVariant
            key={track.id}
            track={track}
            selected={props.selectedSubtitlesTrackId === track.id || props.selectedExtraSubtitlesTrackId === track.id}
            delay={props.extraSubtitlesDelay}
            success={autoSyncSucceeded}
            compact
            onSelect={subtitlesTrackOnSelect}
        />
    ));
    const autoSync = props.autoSync ?
        <AutoSync {...props.autoSync} success={autoSyncSucceeded} />
        :
        null;
    const liveSyncButton = props.liveSync ?
        <SyncButton
            icon={'hourglass'}
            label={t('SUBTITLES_LIVE_SYNC_SHORT')}
            title={t('SUBTITLES_LIVE_SYNC_SHORT')}
            preparing={props.liveSync === 'preparing'}
            disabled={props.liveSync === 'disabled'}
            onClick={props.onOpenLiveSync}
        />
        :
        null;
    const { style, limits, containerRef, visible, onStylePreview, onStyleChange } = props.editor;
    return (
        <div ref={ref} className={classnames(props.className, styles['subtitles-menu-container'], styles[props.layout ?? 'floating'])} onMouseDown={onMouseDown}>
            <div className={styles['top']}>
                <SegmentedControl className={styles['tabs']} stretch ariaLabel={t('SUBTITLES')} options={TABS} value={tab} onSelect={setTab} />
                <Button className={styles['tool']} title={'Open a caption file. Or drop an .srt or .vtt on the video.'} onClick={openFilePicker}>
                    <GlassIcon name={'folder'} />
                </Button>
                <input ref={fileInput} className={styles['file-input']} type={'file'} accept={CAPTION_FILES} tabIndex={-1} data-gamepad-skip onChange={onFileChange} />
                {
                    props.layout === 'panel' ?
                        <Button className={styles['close-button']} title={t('BUTTON_CLOSE')} onClick={props.onClose}>
                            <Icon className={styles['close-icon']} name={'close'} />
                        </Button>
                        :
                        null
                }
            </div>
            <div key={tab} className={styles['page']}>
                {
                    tab === 'track' ?
                        <React.Fragment>
                            <div className={styles['languages']} role={'radiogroup'} aria-label={t('PLAYER_SUBTITLES_LANGUAGES')}>
                                {[null, ...subtitlesLanguages].map((lang) => {
                                    const selected = selectedSubtitlesLanguage === lang;
                                    return (
                                        <Button
                                            key={lang ?? 'off'}
                                            className={classnames(styles['language'], { [styles['selected']]: selected })}
                                            role={'radio'}
                                            aria-checked={selected}
                                            data-lang={lang ?? undefined}
                                            onClick={subtitlesLanguageOnClick}
                                        >
                                            {lang === null ? 'Off' : getLanguageLabel(lang)}
                                        </Button>
                                    );
                                })}
                            </div>
                            {
                                variants.length > 0 ?
                                    <div className={styles['variants']} role={'group'} aria-label={t('PLAYER_SUBTITLES_VARIANTS')}>
                                        {variants}
                                    </div>
                                    :
                                    allSubtitles.length > 0 ?
                                        null
                                        :
                                        <div className={styles['hint']} title={'Install a captions add-on, or open a file of your own'}>No captions found</div>
                            }
                        </React.Fragment>
                        :
                        null
                }
                {
                    tab === 'style' ?
                        <React.Fragment>
                            {visible ? null : <CaptionSample containerRef={containerRef} style={style} />}
                            <CaptionEditor style={style} limits={limits} onPreview={onStylePreview} onChange={onStyleChange} />
                        </React.Fragment>
                        :
                        null
                }
                {
                    tab === 'timing' ?
                        <React.Fragment>
                            <DelayControl
                                delay={props.extraSubtitlesDelay}
                                blocked={limits.timing}
                                onChange={props.onExtraSubtitlesDelayChanged}
                            />
                            <CaptionSync />
                            {
                                autoSync || liveSyncButton ?
                                    <div className={styles['sync-actions']}>
                                        {autoSync}
                                        {liveSyncButton}
                                    </div>
                                    :
                                    null
                            }
                        </React.Fragment>
                        :
                        null
                }
            </div>
        </div>
    );
}));

SubtitlesMenu.displayName = 'SubtitlesMenu';

SubtitlesMenu.propTypes = {
    className: PropTypes.string,
    layout: PropTypes.oneOf(['sheet', 'panel']),
    subtitlesLanguage: PropTypes.string,
    secondarySubtitlesLanguage: PropTypes.string,
    subtitlesHideOtherLangs: PropTypes.bool,
    interfaceLanguage: PropTypes.string,
    subtitlesTracks: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        lang: PropTypes.string.isRequired,
        origin: PropTypes.string.isRequired,
        ass: PropTypes.bool
    })),
    selectedSubtitlesTrackId: PropTypes.string,
    extraSubtitlesTracks: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        lang: PropTypes.string.isRequired,
        origin: PropTypes.string.isRequired,
        label: PropTypes.string,
        url: PropTypes.string,
        embedded: PropTypes.bool,
        local: PropTypes.bool,
        exclusive: PropTypes.bool,
        subGroup: PropTypes.number,
        subGroupOffset: PropTypes.number,
        ass: PropTypes.bool
    })),
    selectedExtraSubtitlesTrackId: PropTypes.string,
    extraSubtitlesDelay: PropTypes.number,
    liveSync: PropTypes.oneOf(['ready', 'preparing', 'disabled']),
    onSubtitlesTrackSelected: PropTypes.func,
    onExtraSubtitlesTrackSelected: PropTypes.func,
    onExtraSubtitlesDelayChanged: PropTypes.func,
    onOpenLiveSync: PropTypes.func,
    onClose: PropTypes.func,
    editor: PropTypes.object.isRequired,
    autoSync: PropTypes.shape({
        state: PropTypes.oneOf(['preparing', 'idle', 'syncing', 'synced', 'in-sync', 'no-match', 'error']).isRequired,
        onClick: PropTypes.func.isRequired,
    }),
};

module.exports = SubtitlesMenu;
