// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscord, usePlatform, useShortcuts } from 'stremio/common';
import { canConfigurePlayerLandscapeLock } from 'stremio/common/playerLandscapeOrientation';
import useNow from 'stremio/common/useNow';
import { useProfiles } from 'stremio/common/useProfiles';
import { hasComet, needsSetup } from 'stremio/glass/setup/needed';
import { getActiveSeasonalTheme } from 'stremio/themes';
import { PAGES } from './constants';
import isTraktAuthenticated from './isTraktAuthenticated';
import { isCacheLocationSupported } from './Streaming/useCacheLocation';
import type { SettingsGroup } from './useSettingsPages';

type Candidate = {
    terms: string[],
    label: string,
    page: string,
    row?: string,
};

type SearchResult = {
    id: string,
    label: string,
    crumb: string,
    page: string,
    row?: string,
};

const PAGE_KEYS: Record<string, string> = {
    [PAGES.INTERFACE]: 'interface appearance theme design glass',
    [PAGES.CONTENT]: 'content board catalogs',
    [PAGES.PLAYER]: 'player',
    [PAGES.CAPTIONS]: 'subtitles',
    [PAGES.SOURCES]: 'streams torrents quality',
    [PAGES.ADDONS]: 'add-ons plugins install',
    [PAGES.INTEGRATIONS]: 'integrations',
    [PAGES.DEVICE]: 'device this device window',
    [PAGES.STREAMING]: 'device browser this device this browser server',
    [PAGES.SHORTCUTS]: 'shortcuts keys',
};

const SHORTCUT_KEYS: Record<string, string> = {
    fullscreen: 'full screen',
    exit: 'full screen',
};

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const toWords = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}%]+/u).filter(Boolean);

const useSettingsSearch = (query: string, groups: SettingsGroup[], profile: Profile, streamingServer: StreamingServer, spotlightPicks: number) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const discord = useDiscord();
    const { grouped: shortcutGroups } = useShortcuts();
    const { userProfiles, currentProfile, maxProfiles } = useProfiles();
    const premium = profile.hasPremium === true;
    const now = useNow(!premium, 60000);
    const showInterfaceThemes = useMemo(() => premium || Boolean(getActiveSeasonalTheme(new Date(now))), [premium, now]);

    const candidates = useMemo(() => {
        const { shell } = platform;
        const auth = profile.auth;
        const serverSettings = streamingServer.settings?.type === 'Ready' ? streamingServer.settings.content as StreamingServerSettings : null;
        const serverReady = serverSettings !== null;
        const traktButton = isTraktAuthenticated(profile) ? t('SETTINGS_TRAKT_DISCONNECT') : t('SETTINGS_TRAKT_AUTHENTICATE');
        const spotlightRowsLabel = spotlightPicks > 1 ? t('SETTINGS_SPOTLIGHT_SHOW_ROWS') : t('SETTINGS_SPOTLIGHT_SHOW_ROW');
        const row = (page: string, rowId: string, label: string, keys = '', button = ''): Candidate => ({ terms: [`${label} ${keys} ${button}`], label, page, row: rowId });
        const canManageAddons = currentProfile?.canManageAddons === true;
        const accountAdmin = currentProfile?.isMaster !== false;
        const showsLock = (userProfile: UserProfile) => (userProfiles?.length ?? 0) > 1 || userProfile.hasPin;
        const lockProfile = userProfiles?.find((userProfile: UserProfile) => userProfile.isMaster && showsLock(userProfile)) ?? userProfiles?.find(showsLock);

        const byPage: Record<string, Candidate[]> = {
            [PAGES.INTERFACE]: [
                row(PAGES.INTERFACE, 'accent', 'Accent color', 'theme colour'),
                row(PAGES.INTERFACE, 'glassBlur', 'Glass blur', 'transparency frosted'),
                row(PAGES.INTERFACE, 'glassLens', 'Lens effect', 'glass refraction'),
                row(PAGES.INTERFACE, 'glassLight', 'Lighter mode for slow PCs', 'performance speed lag blur fast'),
                row(PAGES.INTERFACE, 'lang', t('SETTINGS_UI_LANGUAGE'), 'language translation locale'),
                ...(showInterfaceThemes ? [row(PAGES.INTERFACE, 'theme', t('THEME'), 'color dark light')] : []),
                row(PAGES.INTERFACE, 'zoom', t('SETTINGS_UI_ZOOM'), 'scale size bigger smaller'),
                ...(premium ? [row(PAGES.INTERFACE, 'navigationStyle', t('SETTINGS_NAVIGATION_STYLE'), 'navbar menu')] : []),
            ],
            [PAGES.CONTENT]: [
                row(PAGES.CONTENT, 'spotlight', t('SETTINGS_SHOW_SPOTLIGHT'), 'hero banner'),
                row(PAGES.CONTENT, 'spotlightCatalogs', t('SETTINGS_SPOTLIGHT_CATALOGS_TITLE'), 'hero'),
                row(PAGES.CONTENT, 'spotlightRows', spotlightRowsLabel),
                row(PAGES.CONTENT, 'blur', t('SETTINGS_BLUR_UNWATCHED_IMAGE'), 'spoilers hide'),
                ...(profile.features.catalogWeights && canManageAddons ? [row(PAGES.CONTENT, 'organize', t('ORGANIZE_CONTENT'), 'catalogs hide reorder rename')] : []),
                ...(profile.features.catalogWeights && premium && canManageAddons ? [row(PAGES.CONTENT, 'cinemeta', t('SETTINGS_CINEMETA_CONFIG'), 'catalogs', t('ADDON_CONFIGURE'))] : []),
            ],
            [PAGES.SOURCES]: [
                row(PAGES.SOURCES, 'streamQuality', 'Quality', 'streams 4k 1080p 720p resolution'),
                row(PAGES.SOURCES, 'streamLanguage', 'Audio language', 'streams dub'),
                row(PAGES.SOURCES, 'streamPreferCached', 'Ready to play first', 'streams cached debrid'),
                row(PAGES.SOURCES, 'streamMaxGb', 'Largest file', 'streams size gb limit'),
                row(PAGES.SOURCES, 'streamHideJunk', 'Hide bad copies', 'streams cam telesync junk'),
                row(PAGES.SOURCES, 'streamHideDuplicates', 'Hide doubles', 'streams duplicates same'),
                ...(profile.features.streamPresets ? [row(PAGES.SOURCES, 'streamPresets', t('SETTINGS_FILTER_STREAMS'), 'presets tags')] : []),
            ],
            [PAGES.CAPTIONS]: [
                row(PAGES.CAPTIONS, 'subLang', t('SETTINGS_SUBTITLES_LANGUAGE'), 'captions first choice'),
                row(PAGES.CAPTIONS, 'secondarySubLang', t('SETTINGS_SECONDARY_SUBTITLES_LANGUAGE'), 'captions second choice'),
                row(PAGES.CAPTIONS, 'subHideOtherLangs', t('SETTINGS_SUBTITLES_SHOW_ONLY_PREFERRED_LANGS'), 'captions'),
                row(PAGES.CAPTIONS, 'captionStyle', 'Caption style', 'subtitles presets clean cinema boxed high contrast'),
                row(PAGES.CAPTIONS, 'captionStyle', t('SETTINGS_SUBTITLES_SIZE'), 'captions font'),
                row(PAGES.CAPTIONS, 'captionStyle', t('PLAYER_SUBTITLES_VERTICAL_POSITION'), 'captions height offset'),
                row(PAGES.CAPTIONS, 'captionStyle', t('SETTINGS_SUBTITLES_COLOR'), 'captions'),
                row(PAGES.CAPTIONS, 'captionStyle', t('SETTINGS_SUBTITLES_COLOR_BACKGROUND'), 'captions box'),
                row(PAGES.CAPTIONS, 'captionStyle', t('SETTINGS_SUBTITLES_COLOR_OUTLINE'), 'captions edge shadow'),
                row(PAGES.CAPTIONS, 'captionStyle', 'Caption font', 'subtitles bold weight'),
                row(PAGES.CAPTIONS, 'ass', t('SETTINGS_ASS_SUBTITLES_STYLING'), 'captions anime'),
            ],
            [PAGES.PLAYER]: [
                row(PAGES.PLAYER, 'auto', t('AUTO_PLAY'), 'binge'),
                row(PAGES.PLAYER, 'popup', t('SETTINGS_NEXT_VIDEO_POPUP_DURATION'), 'binge next episode card'),
                row(PAGES.PLAYER, 'speedPresets', 'Speed presets', 'playback faster slower rate'),
                row(PAGES.PLAYER, 'seek', t('SETTINGS_SEEK_KEY'), 'skip step'),
                row(PAGES.PLAYER, 'seekShift', t('SETTINGS_SEEK_KEY_SHIFT'), 'skip small step'),
                row(PAGES.PLAYER, 'clock', t('SETTINGS_PLAYER_SHOW_CLOCK'), 'time hour'),
                row(PAGES.PLAYER, 'loadingStats', t('SETTINGS_PLAYER_SHOW_LOADING_STATISTICS'), 'peers speed torrent buffering'),
                ...(canConfigurePlayerLandscapeLock(platform, profile.settings) ? [
                    row(PAGES.PLAYER, 'landscape', t('SETTINGS_PLAYER_LANDSCAPE_LOCK'), 'orientation rotation fullscreen'),
                ] : []),
                row(PAGES.PLAYER, 'gamepad', t('SETTINGS_GAMEPAD'), 'controller'),
                row(PAGES.PLAYER, 'audio', t('SETTINGS_DEFAULT_AUDIO_TRACK'), 'language dub'),
                row(PAGES.PLAYER, 'secondaryAudio', t('SETTINGS_SECONDARY_AUDIO_TRACK'), 'language dub second choice'),
                row(PAGES.PLAYER, 'surround', t('SETTINGS_SURROUND_SOUND'), 'audio 5.1'),
                ...(shell.active && shell.capabilities.audioPassthrough ? [row(PAGES.PLAYER, 'passthrough', t('SETTINGS_AUDIO_PASSTHROUGH'), 'audio spdif dolby dts truehd receiver')] : []),
                row(PAGES.PLAYER, 'external', t('SETTINGS_PLAY_IN_EXTERNAL_PLAYER'), 'vlc mpv iina'),
                ...(shell.active ? [row(PAGES.PLAYER, 'hwdec', t('SETTINGS_HWDEC'), 'gpu hwdec')] : []),
                ...(shell.active && shell.capabilities.gpuVideoProcessing ? [row(PAGES.PLAYER, 'gpu', t('SETTINGS_GPU_VIDEO_PROCESSING'), 'rtx vsr hdr')] : []),
                ...(shell.active && platform.name === 'windows' ? [row(PAGES.PLAYER, 'videoMode', t('SETTINGS_VIDEO_MODE'), 'renderer')] : []),
                ...(shell.active ? [row(PAGES.PLAYER, 'pause', t('SETTINGS_PAUSE_MINIMIZED'), 'background')] : []),
                ...(shell.capabilities.mpvConfig ? [row(PAGES.PLAYER, 'mpvConfig', t('SETTINGS_MPV_CONFIG'), 'mpv config')] : []),
            ],
            [PAGES.INTEGRATIONS]: [
                ...(hasComet(profile) || needsSetup(profile) ? [row(PAGES.INTEGRATIONS, 'sources', 'Comet', 'sources debrid setup torbox key')] : []),
                row(PAGES.INTEGRATIONS, 'letterboxd', 'Letterboxd', 'watchlist ratings diary import'),
                row(PAGES.INTEGRATIONS, 'tmdb', 'The movie database', 'tmdb key search actors studios'),
                row(PAGES.INTEGRATIONS, 'trakt', t('SETTINGS_TRAKT'), 'scrobble sync', traktButton),
                row(PAGES.INTEGRATIONS, 'calendar', t('SETTINGS_SUBSCRIBE_CALENDAR'), 'ics ical episodes', t('SETTINGS_CALENDAR_SUBSCRIBE')),
                ...(discord.available ? [row(PAGES.INTEGRATIONS, 'discord', t('SETTINGS_DISCORD'), 'rich presence rpc')] : []),
            ],
            [PAGES.DEVICE]: [
                row(PAGES.DEVICE, 'esc', t('SETTINGS_FULLSCREEN_EXIT'), 'esc keyboard fullscreen'),
            ],
            [PAGES.STREAMING]: [
                { terms: [`${t('SETTINGS_GROUP_STREAMING_SERVER')} url address`], label: t('SETTINGS_GROUP_STREAMING_SERVER'), page: PAGES.STREAMING, row: 'urls' },
                ...(streamingServer.remoteUrl !== null ? [row(PAGES.STREAMING, 'remoteUrl', t('SETTINGS_REMOTE_URL'), 'https link', t('COPY'))] : []),
                ...(serverReady && auth !== null && auth.user !== null && streamingServer.networkInfo?.type === 'Ready' ? [row(PAGES.STREAMING, 'https', t('SETTINGS_STREAMING_HTTPS_ENDPOINT'), 'ssl')] : []),
                ...(serverReady ? [row(PAGES.STREAMING, 'cache', t('SETTINGS_SERVER_CACHE_SIZE'), 'disk storage')] : []),
                ...(isCacheLocationSupported(platform, streamingServer) ? [row(PAGES.STREAMING, 'drive', t('SETTINGS_CACHING_DRIVE'), 'disk storage folder')] : []),
                ...(serverReady ? [row(PAGES.STREAMING, 'torrent', t('SETTINGS_SERVER_TORRENT_PROFILE'), 'peers speed')] : []),
                ...(serverReady && streamingServer.deviceInfo?.type === 'Ready' ? [row(PAGES.STREAMING, 'transcode', t('SETTINGS_TRANSCODE_PROFILE'), 'video convert')] : []),
            ],
            [PAGES.PROFILES]: [
                ...(userProfiles ?? []).map((userProfile: UserProfile) => ({ terms: [userProfile.name], label: userProfile.name, page: `${PAGES.PROFILES}/${userProfile._id}` })),
                ...((userProfiles?.length ?? 0) < maxProfiles ? [{ terms: [`${t('USER_PROFILES_ADD_PROFILE')} new create`], label: t('USER_PROFILES_ADD_PROFILE'), page: `${PAGES.PROFILES}/add` }] : []),
                ...(lockProfile ? [row(`${PAGES.PROFILES}/${lockProfile._id}`, 'profileLock', t('SETTINGS_PROFILE_LOCK_TIMEOUT'), 'pin lock timeout security')] : []),
            ],
            [PAGES.ACCOUNT]: [
                auth !== null ?
                    { terms: [t('LOG_OUT'), 'logout', 'sign out'], label: t('LOG_OUT'), page: PAGES.ACCOUNT }
                    :
                    { terms: [`${t('LOG_IN')} / ${t('SIGN_UP')}`, 'login', 'signup'], label: `${t('LOG_IN')} / ${t('SIGN_UP')}`, page: PAGES.ACCOUNT },
                ...(auth?.user && accountAdmin ? [row(PAGES.ACCOUNT, 'plan', premium ? t('SETTINGS_PLAN_SUPPORTERS') : t('SETTINGS_PLAN_FREE'), 'plan cancel subscription payment supporters account settings sessions billing', premium ? t('SETTINGS_MANAGE_SUBSCRIPTION') : t('SETTINGS_ACCOUNT_SETTINGS'))] : []),
                ...(auth?.user?.email && accountAdmin ? [row(PAGES.ACCOUNT, 'password', t('PASSWORD'), 'reset login security', t('SETTINGS_CHANGE_PASSWORD'))] : []),
                ...(auth?.user ? [row(PAGES.ACCOUNT, 'export', t('SETTINGS_DATA_EXPORT'), 'download gdpr backup', t('SETTINGS_DATA_EXPORT_BUTTON'))] : []),
                ...(auth?.user && accountAdmin ? [
                    { terms: [`${t('SETTINGS_ACCOUNT_DELETION')} ${t('SETTINGS_DELETE_ACCOUNT')} delete remove close request`], label: t('SETTINGS_DELETE_ACCOUNT'), page: PAGES.ACCOUNT, row: 'deletion' },
                ] : []),
            ],
            [PAGES.SHORTCUTS]: shortcutGroups.flatMap(({ label, shortcuts }) => [
                { terms: [`${t(label)} keyboard`], label: t(label), page: PAGES.SHORTCUTS },
                ...shortcuts.map((shortcut) => row(PAGES.SHORTCUTS, shortcut.name, t(shortcut.label), SHORTCUT_KEYS[shortcut.name])),
            ]),
            [PAGES.HELP]: [
                { terms: [t('SETTINGS_GROUP_HELP')], label: t('SETTINGS_GROUP_HELP'), page: PAGES.HELP },
                { terms: [t('SETTINGS_SUPPORT')], label: t('SETTINGS_SUPPORT'), page: PAGES.HELP },
                { terms: [`${t('ABOUT_STREMIO')} version build`], label: t('ABOUT_STREMIO'), page: PAGES.HELP, row: 'vApp' },
                row(PAGES.HELP, 'vMovies', 'Movies version'),
                row(PAGES.HELP, 'vApp', 'Based on Stremio'),
                row(PAGES.HELP, 'vBuild', t('SETTINGS_BUILD_VERSION')),
                ...(serverSettings?.serverVersion ? [row(PAGES.HELP, 'vServer', t('SETTINGS_SERVER_VERSION'))] : []),
                ...(typeof shell.state.version === 'string' ? [row(PAGES.HELP, 'vShell', t('SETTINGS_SHELL_VERSION'))] : []),
                row(PAGES.HELP, 'copyDetails', t('SETTINGS_COPY_DETAILS')),
                { terms: [t('SETTINGS_GROUP_LEGAL')], label: t('SETTINGS_GROUP_LEGAL'), page: PAGES.HELP },
                { terms: [t('TERMS_OF_SERVICE')], label: t('TERMS_OF_SERVICE'), page: PAGES.HELP },
                { terms: [t('PRIVACY_POLICY')], label: t('PRIVACY_POLICY'), page: PAGES.HELP },
                { terms: [t('SETTINGS_SOURCE_CODE')], label: t('SETTINGS_SOURCE_CODE'), page: PAGES.HELP },
            ],
        };

        return groups.flatMap((group) => group.pages.flatMap((page) => {
            const standalone = page.id === PAGES.HELP || page.id === PAGES.SHORTCUTS;
            const crumb = standalone || group.label === page.label ? page.label : `${group.label} › ${page.label}`;
            const pageCrumb = standalone ? t('SETTINGS_SEARCH_PAGE') : group.label;
            return [
                { terms: [page.label, PAGE_KEYS[page.id] ?? ''], label: page.label, page: page.id, crumb: pageCrumb },
                ...(byPage[page.id] ?? []).map((candidate) => ({ ...candidate, crumb })),
            ];
        }));
    }, [t, groups, platform, discord.available, profile, premium, showInterfaceThemes, streamingServer, shortcutGroups, spotlightPicks, userProfiles, currentProfile, maxProfiles]);

    return useMemo<SearchResult[]>(() => {
        const tokens = toWords(query);
        if (tokens.length === 0) return [];

        const matches = (text: string) => {
            const lower = text.toLowerCase();
            const words = toWords(text);
            return tokens.every((token) => CJK.test(token) ? lower.includes(token) : words.some((word) => word.startsWith(token)));
        };

        const seen = new Set<string>();
        return candidates.reduce<SearchResult[]>((results, { terms, label, crumb, page, row }) => {
            const id = `${label}|${crumb}`;
            if (!seen.has(id) && terms.some(matches)) {
                seen.add(id);
                results.push({ id, label, crumb, page, row });
            }
            return results;
        }, []);
    }, [query, candidates]);
};

export type { SearchResult };

export default useSettingsSearch;
