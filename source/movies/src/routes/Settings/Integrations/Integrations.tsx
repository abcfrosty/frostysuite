// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscord, usePlatform, useSettings, useToast } from 'stremio/common';
import { Toggle } from 'stremio/components';
import { LetterboxdPanel } from 'stremio/glass/letterboxd';
import { getPlainComet, hasComet, needsSetup, openSetup } from 'stremio/glass/setup';
import { TmdbKeyField } from 'stremio/glass/movies';
import { Group, Row, RowButton } from '../components';

type Props = {
    profile: Profile,
    trakt: {
        authenticated: boolean,
        toggle: () => void,
    },
};

const Integrations = ({ profile, trakt }: Props) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const toast = useToast();
    const discord = useDiscord();
    const [, updateSettings] = useSettings();

    const traktDescription = useMemo(() => {
        if (profile.auth === null) {
            return t('SETTINGS_TRAKT_GUEST_DESC');
        }

        return trakt.authenticated ? t('SETTINGS_TRAKT_CONNECTED_DESC') : t('SETTINGS_TRAKT_DESC');
    }, [t, profile.auth, trakt.authenticated]);

    const onCalendarSubscribe = useCallback(() => {
        if (!profile.auth) return;

        const protocol = platform.name === 'ios' ? 'webcal' : 'https';
        const url = `${protocol}://www.strem.io/calendar/${profile.auth.user._id}.ics`;
        platform.openExternal(url);

        toast.show({
            type: 'success',
            title: platform.name === 'ios' ?
                t('SETTINGS_SUBSCRIBE_CALENDAR_IOS_TOAST') :
                t('SETTINGS_SUBSCRIBE_CALENDAR_TOAST'),
            timeout: 25000
        });
    }, [profile.auth]);

    return (
        <React.Fragment>
            {
                hasComet(profile) || needsSetup(profile) ?
                    <Group title={'Sources'}>
                        <Row rowId={'sources'} label={'Comet'} state={getPlainComet(profile) !== null ? 'Added, without TorBox' : hasComet(profile) ? 'Added' : 'Finds the sources. Not added yet'} icon={'addons'} stackOnPhone={true}>
                            {needsSetup(profile) ? <RowButton label={'Set up'} onClick={openSetup} /> : getPlainComet(profile) !== null ? <RowButton label={'Add TorBox key'} onClick={openSetup} /> : null}
                        </Row>
                    </Group>
                    :
                    null
            }
            <Group title={'Letterboxd'} rowId={'letterboxd'} padded={true}>
                <React.Suspense fallback={null}><LetterboxdPanel /></React.Suspense>
            </Group>
            <Group title={'The movie database'} rowId={'tmdb'} padded={true}>
                <React.Suspense fallback={null}><TmdbKeyField /></React.Suspense>
            </Group>
            <Group title={'More'}>
                <Row rowId={'trakt'} label={t('SETTINGS_TRAKT')} state={traktDescription} icon={'trakt'} stackOnPhone={true}>
                    <RowButton
                        label={trakt.authenticated ? t('SETTINGS_TRAKT_DISCONNECT') : t('SETTINGS_TRAKT_AUTHENTICATE')}
                        external={!trakt.authenticated}
                        disabled={profile.auth === null}
                        onClick={trakt.toggle}
                    />
                </Row>
                <Row
                    rowId={'calendar'}
                    label={t('SETTINGS_SUBSCRIBE_CALENDAR')}
                    state={profile.auth === null ? t('SETTINGS_CALENDAR_GUEST_DESC') : null}
                    description={profile.auth === null ? undefined : t('SETTINGS_CALENDAR_DESC')}
                    icon={'calendar'}
                    stackOnPhone={true}
                >
                    <RowButton
                        label={t('SETTINGS_CALENDAR_SUBSCRIBE')}
                        disabled={profile.auth === null}
                        onClick={onCalendarSubscribe}
                    />
                </Row>
                {
                    discord.available &&
                    <Row
                        rowId={'discord'}
                        label={t('SETTINGS_DISCORD')}
                        description={t('SETTINGS_SCOPE_SHARED_ON_DEVICE')}
                        icon={'share'}
                    >
                        <Toggle
                            aria-label={t('SETTINGS_DISCORD')}
                            checked={discord.enabled}
                            onClick={() => updateSettings({ discordRpcEnabled: !discord.enabled })}
                        />
                    </Row>
                }
            </Group>
        </React.Fragment>
    );
};

export default Integrations;
