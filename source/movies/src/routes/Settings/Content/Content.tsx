// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useProfiles } from 'stremio/common/useProfiles';
import { Toggle } from 'stremio/components';
import { useSettings } from 'stremio/common';
import { Group, Row, RowButton } from '../components';
import SpotlightSettings, { type SpotlightState } from '../Interface/SpotlightSettings';
import { ContentSettings } from './ContentSettings';
import useCinemetaConfig from './useCinemetaConfig';
import styles from './Content.less';

type Props = {
    profile: Profile,
    ctx: Ctx,
    spotlight: SpotlightState,
};

const Content = ({ profile, ctx, spotlight }: Props) => {
    const { t } = useTranslation();
    const { currentProfile } = useProfiles();
    const [settings, updateSettings] = useSettings();
    const hideSpoilersToggle = {
        checked: settings.hideSpoilers,
        onClick: () => updateSettings({ hideSpoilers: !settings.hideSpoilers }),
    };
    const openCinemetaConfig = useCinemetaConfig(profile);

    return (
        <React.Fragment>
            <Group title={t('SETTINGS_SECTION_BOARD')}>
                <SpotlightSettings profile={profile} spotlight={spotlight} />
            </Group>
            <Group title={'Spoilers'}>
                <Row rowId={'blur'} label={t('SETTINGS_BLUR_UNWATCHED_IMAGE')} description={'Hides what happens until you have seen the episode.'}>
                    <Toggle aria-label={t('SETTINGS_BLUR_UNWATCHED_IMAGE')} {...hideSpoilersToggle} />
                </Row>
            </Group>
            {
                profile.features.catalogWeights && currentProfile?.canManageAddons &&
                    <Group rowId={'organize'} title={t('ORGANIZE_CONTENT')} description={t('CONTENT_SETTINGS_DESCRIPTION')} supporters={profile.hasPremium} padded={true}>
                        <ContentSettings ctx={ctx} />
                        {
                            profile.hasPremium &&
                                <div className={styles['footer']} data-row={'cinemeta'}>
                                    <div className={styles['label']}>{t('SETTINGS_CINEMETA_CONFIG')}</div>
                                    <RowButton label={t('ADDON_CONFIGURE')} external={true} onClick={openCinemetaConfig} />
                                </div>
                        }
                    </Group>
            }
        </React.Fragment>
    );
};

export default Content;
