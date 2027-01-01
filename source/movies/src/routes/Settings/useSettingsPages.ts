// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useProfile } from 'stremio/common';
import { useProfiles } from 'stremio/common/useProfiles';
import { PAGES } from './constants';
import useInstalled from './useInstalled';

type SettingsPage = {
    id: string,
    icon: string,
    label: string,
    scope: string | null,
    scopeAvatar?: boolean,
    // A screen of its own that only has its entry here.
    href?: string,
};

type SettingsGroup = {
    id: string,
    label: string,
    pages: SettingsPage[],
};

const useSettingsPages = () => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const profile = useProfile();
    const installed = useInstalled();
    const { userProfiles, currentProfile, profilesAvailable } = useProfiles();
    const multi = (userProfiles?.length ?? 0) > 1;
    const canManageProfiles = profilesAvailable && profile.auth !== null && !profile.auth.user.parent_id;
    const profileName = currentProfile?.name ?? '';

    const groups = useMemo<SettingsGroup[]>(() => {
        const savedScope = () => {
            if (multi) return installed ? t('SETTINGS_SCOPE_SAVED_FOR_ON_DEVICE', { name: profileName }) : t('SETTINGS_SCOPE_SAVED_FOR_IN_BROWSER', { name: profileName });
            // With one profile there is only one place it can be.
            return null;
        };
        const syncedScope = multi ? t('SETTINGS_SCOPE_SAVED_FOR', { name: profileName }) : null;
        const sharedScope = installed ? t('SETTINGS_SCOPE_SHARED_ON_DEVICE') : t('SETTINGS_SCOPE_SHARED_IN_BROWSER');
        const serverScope = installed ? t('SETTINGS_SCOPE_SERVER_SHARED_ON_DEVICE') : t('SETTINGS_SCOPE_SERVER_SHARED_IN_BROWSER');

        return [
            {
                id: 'watching',
                label: 'Watching',
                pages: [
                    { id: PAGES.PLAYER, icon: 'play', label: t('PLAYBACK'), scope: savedScope(), scopeAvatar: multi },
                    { id: PAGES.CAPTIONS, icon: 'subtitles', label: 'Captions', scope: savedScope(), scopeAvatar: multi },
                    { id: PAGES.SOURCES, icon: 'filters', label: 'Sources', scope: savedScope(), scopeAvatar: multi },
                    { id: PAGES.ADDONS, icon: 'addons', label: t('ADDONS'), scope: null, href: '#/addons' },
                ],
            },
            {
                id: 'app',
                label: 'The app',
                pages: [
                    { id: PAGES.INTERFACE, icon: 'eye', label: 'Look', scope: savedScope(), scopeAvatar: multi },
                    { id: PAGES.CONTENT, icon: 'grid', label: 'Home screen', scope: savedScope(), scopeAvatar: multi },
                ],
            },
            {
                id: 'account',
                label: t('ACCOUNT'),
                pages: [
                    ...(canManageProfiles ? [{ id: PAGES.PROFILES, icon: 'person-outline-edit', label: t('SETTINGS_NAV_PROFILES'), scope: null }] : []),
                    { id: PAGES.ACCOUNT, icon: 'account', label: t('ACCOUNT'), scope: null },
                    { id: PAGES.INTEGRATIONS, icon: 'link', label: 'Connections', scope: syncedScope, scopeAvatar: multi },
                ],
            },
            {
                id: 'advanced',
                label: t('SETTINGS_SECTION_ADVANCED'),
                pages: [
                    { id: PAGES.STREAMING, icon: 'network', label: t('SETTINGS_GROUP_STREAMING_SERVER'), scope: multi ? serverScope : null },
                    ...(platform.shell.active ? [{ id: PAGES.DEVICE, icon: 'channels-outline', label: t('SETTINGS_GROUP_DESKTOP_APP'), scope: multi ? sharedScope : null }] : []),
                    ...(!platform.isMobile ? [{ id: PAGES.SHORTCUTS, icon: 'keyboard', label: 'Keyboard', scope: null }] : []),
                    { id: PAGES.HELP, icon: 'help', label: t('SETTINGS_NAV_HELP_AND_ABOUT'), scope: null },
                ],
            },
        ];
    }, [t, installed, platform.shell.active, platform.isMobile, multi, profileName, canManageProfiles]);

    const pages = useMemo(() => groups.flatMap(({ pages }) => pages).filter(({ href }) => !href), [groups]);

    const menuGroups = useMemo(() => {
        return groups
            .map((group) => ({ ...group, pages: group.pages.filter(({ id }) => id !== PAGES.ACCOUNT) }))
            .filter((group) => group.pages.length > 0);
    }, [groups]);

    return { groups, pages, menuGroups };
};

export type { SettingsPage, SettingsGroup };

export default useSettingsPages;
