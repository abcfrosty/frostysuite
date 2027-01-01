import React from 'react';
import { useTranslation } from 'react-i18next';
import { MultiselectMenu, Toggle } from 'stremio/components';
import { Group, Row } from '../components';
import { PlaybackSound, PlaybackVideo } from '../Device';
import useGamepadToggle from './useGamepadToggle';
import SpeedSettings from './SpeedSettings';
import usePlayerOptions from './usePlayerOptions';

type Props = {
    profile: Profile,
};

const Player = ({ profile }: Props) => {
    const { t } = useTranslation();

    const {
        canLockLandscape,
        landscapeLockToggle,
        audioLanguageSelect,
        secondaryAudioLanguageSelect,
        seekTimeDurationSelect,
        seekShortTimeDurationSelect,
        playInExternalPlayerSelect,
        nextVideoPopupDurationSelect,
        bingeWatchingToggle,
        showClockToggle,
        playerLoadingStatisticsToggle,
    } = usePlayerOptions(profile);
    const gamepadSupportToggle = useGamepadToggle();

    return (
        <React.Fragment>
            <Group title={t('SETTINGS_SECTION_AUTO_PLAY')}>
                <Row rowId={'auto'} label={t('AUTO_PLAY')} description={'Goes on to the next episode when one ends.'}>
                    <Toggle aria-label={t('AUTO_PLAY')} {...bingeWatchingToggle} />
                </Row>
                <Row rowId={'popup'} label={'Next episode card'} description={'How long before the end it shows up.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...nextVideoPopupDurationSelect} />
                </Row>
            </Group>
            <SpeedSettings />
            <Group title={t('SETTINGS_SECTION_CONTROLS')}>
                <Row rowId={'seek'} label={'Skip step'} description={'For the arrow keys and the skip buttons.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...seekTimeDurationSelect} />
                </Row>
                <Row rowId={'seekShift'} label={'Small skip step'} description={'For the arrow keys with Shift held down.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...seekShortTimeDurationSelect} />
                </Row>
                <Row rowId={'clock'} label={t('SETTINGS_PLAYER_SHOW_CLOCK')}>
                    <Toggle aria-label={t('SETTINGS_PLAYER_SHOW_CLOCK')} {...showClockToggle} />
                </Row>
                <Row rowId={'loadingStats'} label={t('SETTINGS_PLAYER_SHOW_LOADING_STATISTICS')} description={'Peers and download speed, while a torrent gets going.'}>
                    <Toggle aria-label={t('SETTINGS_PLAYER_SHOW_LOADING_STATISTICS')} {...playerLoadingStatisticsToggle} />
                </Row>
                {canLockLandscape &&
                    <Row rowId={'landscape'} label={t('SETTINGS_PLAYER_LANDSCAPE_LOCK')}>
                        <Toggle aria-label={t('SETTINGS_PLAYER_LANDSCAPE_LOCK')} {...landscapeLockToggle} />
                    </Row>
                }
                <Row rowId={'gamepad'} label={t('SETTINGS_GAMEPAD')} description={'Move around the whole app and the player with a controller.'}>
                    <Toggle aria-label={t('SETTINGS_GAMEPAD')} {...gamepadSupportToggle} />
                </Row>
            </Group>
            <Group title={'Sound'}>
                <Row rowId={'audio'} label={'Audio language'} description={'Chosen by itself when a video has it.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...audioLanguageSelect} />
                </Row>
                <Row rowId={'secondaryAudio'} label={'Second choice'} description={'Used when the first is missing.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...secondaryAudioLanguageSelect} />
                </Row>
                <PlaybackSound profile={profile} />
            </Group>
            <Group title={'Player'}>
                <Row rowId={'external'} label={t('SETTINGS_PLAY_IN_EXTERNAL_PLAYER')} description={'Opens videos in another app, such as VLC, instead of here.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...playInExternalPlayerSelect} />
                </Row>
                <PlaybackVideo profile={profile} />
            </Group>
        </React.Fragment>
    );
};

export default Player;
