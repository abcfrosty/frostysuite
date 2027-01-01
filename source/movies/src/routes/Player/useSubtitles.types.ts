// Copyright (C) 2017-2026 Smart code 203358507

import type { Clock } from 'stremio/glass/player/clock';

export type SubtitleTrack = {
    id: string,
    addonSubtitleId?: string | null,
    lang: string,
    label?: string | null,
    origin?: string,
    url?: string | null,
    fallbackUrl?: string | null,
    embedded?: boolean,
    local?: boolean,
    exclusive?: boolean,
    ass?: boolean,
    buffer?: ArrayBuffer,
    subGroup?: number | null,
    subGroupOffset?: number | null,
};

export type SubtitleSource = 'embedded' | 'external';

type VideoSubtitleState = {
    stream: unknown | null,
    loaded: boolean | null,
    buffering: boolean | null,
    videoParams: unknown | null,
    subtitlesTracks: SubtitleTrack[],
    selectedSubtitlesTrackId: string | null,
    subtitlesOffset: number | null,
    subtitlesSize: number | null,
    extraSubtitlesTracks: SubtitleTrack[],
    selectedExtraSubtitlesTrackId: string | null,
    extraSubtitlesOffset: number | null,
    extraSubtitlesDelay: number | null,
    extraSubtitlesSize: number | null,
    assSubtitlesStylingActive: boolean,
};

type VideoEvents = {
    on: (event: string, listener: (...args: any[]) => void) => void,
    off: (event: string, listener: (...args: any[]) => void) => void,
};

type VideoController = {
    events: VideoEvents,
    clock: Clock,
    state: VideoSubtitleState,
    addExtraSubtitlesTracks: (tracks: SubtitleTrack[]) => void,
    addLocalSubtitles: (filename: string, buffer: ArrayBuffer) => void,
    setSubtitlesTrack: (id: string | null) => void,
    setExtraSubtitlesTrack: (id: string | null) => void,
    setSubtitlesDelay: (delay: number) => void,
    setSubtitlesSize: (size: number) => void,
    setSubtitlesOffset: (offset: number) => void,
    setSubtitlesTextColor: (color: string) => void,
    setSubtitlesBackgroundColor: (color: string) => void,
    setSubtitlesOutlineColor: (color: string) => void,
    setSubtitlesBold: (bold: boolean) => void,
};

export type UseSubtitlesArgs = {
    player: Player,
    video: VideoController,
    settings: Settings,
    addons: Addon[],
    hasPremium: boolean,
    streamStateChanged: (state: Partial<StreamState>) => void,
    syncSubtitles: (args: SupporterSubtitlesAutoSyncArgs) => void,
    menusOpen: boolean,
    routeFocused: boolean,
    closeMenus: () => void,
    closeSubtitlesMenu: () => void,
    toggleSubtitlesMenu: () => void,
    closeButtonsMenu: () => void,
    openLiveSyncMenu: () => void,
};

export type SyncStatus = 'idle' | 'loading' | 'ready' | 'no_evidence' | 'error';

export type AutoSyncState = 'preparing' | 'idle' | 'syncing' | 'synced' | 'in-sync' | 'no-match' | 'error';

export type LiveSyncState = 'ready' | 'preparing' | 'disabled';

export type AutoSyncMenuProps = {
    state: AutoSyncState,
    onClick: () => void,
};

type SubtitlesMenuProps = {
    subtitlesLanguage: string | null,
    secondarySubtitlesLanguage: string | null,
    subtitlesHideOtherLangs: boolean,
    interfaceLanguage: string,
    subtitlesTracks: SubtitleTrack[],
    selectedSubtitlesTrackId: string | null,
    extraSubtitlesTracks: SubtitleTrack[],
    selectedExtraSubtitlesTrackId: string | null,
    extraSubtitlesDelay: number | null,
    liveSync: LiveSyncState | null,
    onSubtitlesTrackSelected: (track: SubtitleTrack | null) => void,
    onExtraSubtitlesTrackSelected: (track: SubtitleTrack | null) => void,
    onExtraSubtitlesDelayChanged: (delay: number) => void,
    onOpenLiveSync: () => void,
    autoSync: AutoSyncMenuProps | null,
};

type LiveSyncMenuProps = {
    clock: Clock,
    delay: number,
    onDelayChanged: (delay: number) => void,
};

export type UseSubtitlesResult = {
    streamSubtitles: SubtitleTrack[],
    extraSubtitleTracks: SubtitleTrack[],
    selectedExtraSubtitleTrackId: string | null,
    subtitlesMenuProps: SubtitlesMenuProps,
    liveSyncMenuProps: LiveSyncMenuProps,
    subtitlesLoading: boolean,
};
