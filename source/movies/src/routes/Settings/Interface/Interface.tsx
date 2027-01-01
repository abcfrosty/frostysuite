import React from 'react';
import { useTranslation } from 'react-i18next';
import { Scale, MultiselectMenu } from 'stremio/components';
import { Group, Row } from '../components';
import useInterfaceOptions from './useInterfaceOptions';
import GlassSettings from './GlassSettings';
import Appearance from '../Appearance';

type Props = {
    profile: Profile,
};

const Interface = ({ profile }: Props) => {
    const { t } = useTranslation();

    const {
        interfaceLanguageSelect,
        interfaceThemes,
        showInterfaceThemes,
        interfaceSize,
    } = useInterfaceOptions(profile);

    return (
        <React.Fragment>
            <GlassSettings />
            <Group title={t('SETTINGS_GROUP_LANGUAGE_DISPLAY')}>
                <Row rowId={'lang'} label={t('SETTINGS_UI_LANGUAGE')} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} {...interfaceLanguageSelect} />
                </Row>
                {
                    showInterfaceThemes &&
                        <Row rowId={'theme'} label={t('THEME')} control={'wide'} supporters={profile.hasPremium}>
                            <MultiselectMenu className={'multiselect'} portal={true} {...interfaceThemes} />
                        </Row>
                }
                <Row rowId={'zoom'} label={t('SETTINGS_UI_ZOOM')} control={'scale'} stackOnPhone={true}>
                    <Scale {...interfaceSize} />
                </Row>
            </Group>
            {
                profile.hasPremium &&
                    <Appearance profile={profile} />
            }
        </React.Fragment>
    );
};

export default Interface;
