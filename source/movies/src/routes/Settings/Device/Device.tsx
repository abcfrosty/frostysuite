// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform } from 'stremio/common';
import { MultiselectMenu, Toggle } from 'stremio/components';
import PhonePanel from 'stremio/glass/phone/PhonePanel';
import { Group, Row } from '../components';
import useDeviceOptions from './useDeviceOptions';
import styles from './Device.less';

type Props = {
    profile: Profile,
};

// The two parts about playing are shown on the Playback page.
const PlaybackSound = ({ profile }: Props) => {
    const { t } = useTranslation();
    const { shell } = usePlatform();
    const { surroundSoundToggle, audioPassthroughToggle } = useDeviceOptions(profile);

    return (
        <React.Fragment>
            <Row rowId={'surround'} label={t('SETTINGS_SURROUND_SOUND')} description={'Keeps all channels. Leave it off for headphones and two speakers.'}>
                <Toggle aria-label={t('SETTINGS_SURROUND_SOUND')} {...surroundSoundToggle} />
            </Row>
            {
                shell.active && shell.capabilities.audioPassthrough &&
                        <Row rowId={'passthrough'} label={t('SETTINGS_AUDIO_PASSTHROUGH')} description={'Sends Dolby and DTS untouched to a receiver.'}>
                            <Toggle aria-label={t('SETTINGS_AUDIO_PASSTHROUGH')} {...audioPassthroughToggle} />
                        </Row>
            }
        </React.Fragment>
    );
};

const PlaybackVideo = ({ profile }: Props) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const { shell } = platform;
    const {
        hardwareDecodingToggle,
        gpuVideoProcessingToggle,
        videoModeSelect,
        pauseOnMinimizeToggle,
        mpvConfigSelect,
    } = useDeviceOptions(profile);

    return (
        <React.Fragment>
            {
                shell.active &&
                        <Row rowId={'hwdec'} label={t('SETTINGS_HWDEC')} description={'Lets the graphics card do the work. Turn it off only if the picture breaks.'}>
                            <Toggle aria-label={t('SETTINGS_HWDEC')} {...hardwareDecodingToggle} />
                        </Row>
            }
            {
                shell.active && shell.capabilities.gpuVideoProcessing &&
                        <Row rowId={'gpu'} label={t('SETTINGS_GPU_VIDEO_PROCESSING')} description={'Sharper picture and HDR through the driver of the card.'}>
                            <Toggle aria-label={t('SETTINGS_GPU_VIDEO_PROCESSING')} {...gpuVideoProcessingToggle} />
                        </Row>
            }
            {
                shell.active && platform.name === 'windows' &&
                        <Row rowId={'videoMode'} label={t('SETTINGS_VIDEO_MODE')} description={'Try another one if the picture stays black or flickers.'} control={'wide'}>
                            <MultiselectMenu className={'multiselect'} portal={true} {...videoModeSelect} />
                        </Row>
            }
            {
                shell.active &&
                        <Row rowId={'pause'} label={t('SETTINGS_PAUSE_MINIMIZED')}>
                            <Toggle aria-label={t('SETTINGS_PAUSE_MINIMIZED')} {...pauseOnMinimizeToggle} />
                        </Row>
            }
            {
                mpvConfigSelect !== null &&
                        <Row rowId={'mpvConfig'} label={t('SETTINGS_MPV_CONFIG')} description={'For people who tune mpv, the player inside the desktop app.'} control={'wide'}>
                            <div className={styles['mpv-config-control']} title={mpvConfigSelect.title}>
                                <MultiselectMenu className={'multiselect'} portal={true} {...mpvConfigSelect} />
                            </div>
                        </Row>
            }
        </React.Fragment>
    );
};

const Device = ({ profile }: Props) => {
    const { t } = useTranslation();
    const { escExitFullscreenToggle } = useDeviceOptions(profile);

    return (
        <React.Fragment>
            <Group>
                <Row rowId={'esc'} label={t('SETTINGS_FULLSCREEN_EXIT')}>
                    <Toggle aria-label={t('SETTINGS_FULLSCREEN_EXIT')} {...escExitFullscreenToggle} />
                </Row>
            </Group>
            <div className={styles['phone']}>
                <PhonePanel />
            </div>
        </React.Fragment>
    );
};

export { PlaybackSound, PlaybackVideo };
export default Device;
