// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { languageNames, useLanguageSorting } from 'stremio/common';
import { useProfiles } from 'stremio/common/useProfiles';
import { MultiselectMenu, Toggle } from 'stremio/components';
import useGlassPrefs from 'stremio/glass/prefs';
import type { GlassPrefs } from 'stremio/glass/prefs';
import { Group, Row } from '../components';
import useInstalled from '../useInstalled';
import { StreamFilterPresets } from '../Content/StreamFilterPresets';

type Props = {
    profile: Profile,
    ctx: Ctx,
};

const LANGUAGES_NAMES: Record<string, string> = languageNames;
const QUALITIES = [
    { value: 'best', label: 'Best there is' },
    { value: '2160p', label: '4K' },
    { value: '1080p', label: '1080p' },
    { value: '720p', label: '720p' },
];
const SIZES = [
    { value: null, label: 'Any size' },
    ...[2, 5, 10, 15, 25, 50].map((size) => ({ value: size, label: `Up to ${size} GB` })),
];

const Sources = ({ profile, ctx }: Props) => {
    const { t } = useTranslation();
    const [prefs, updatePrefs] = useGlassPrefs();
    const { userProfiles, currentProfile } = useProfiles();
    const installed = useInstalled();

    const languageOptions = useMemo(() => Object.keys(LANGUAGES_NAMES).map((code) => ({
        value: code,
        label: LANGUAGES_NAMES[code]
    })), []);
    const { sortedOptions } = useLanguageSorting(languageOptions);
    const languages = useMemo(() => [{ value: null, label: 'Any language' }, ...sortedOptions], [sortedOptions]);

    const toggle = useCallback((name: 'streamHideJunk' | 'streamHideDuplicates' | 'streamPreferCached') => ({
        checked: prefs[name],
        onClick: () => updatePrefs({ [name]: !prefs[name] }),
    }), [prefs, updatePrefs]);

    const presetsScope = () => {
        if ((userProfiles?.length ?? 0) > 1) {
            const name = currentProfile?.name ?? '';
            return installed ? t('SETTINGS_STREAM_PRESETS_SCOPE_FOR_ON_DEVICE', { name }) : t('SETTINGS_STREAM_PRESETS_SCOPE_FOR_IN_BROWSER', { name });
        }

        return installed ? t('SETTINGS_STREAM_PRESETS_SCOPE_ON_DEVICE') : t('SETTINGS_STREAM_PRESETS_SCOPE_IN_BROWSER');
    };

    return (
        <React.Fragment>
            <Group title={'What comes first'} description={'Every add-on offers its own list for a film or episode. These rules sort them into one, best on top.'}>
                <Row rowId={'streamQuality'} label={'Quality'} description={'Pick a lower one for a slow connection or a small screen.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} options={QUALITIES} value={prefs.streamQuality} onSelect={(streamQuality: GlassPrefs['streamQuality']) => updatePrefs({ streamQuality })} />
                </Row>
                <Row rowId={'streamLanguage'} label={'Audio language'} description={'Sources that say they have it move up.'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} options={languages} value={prefs.streamLanguage} onSelect={(streamLanguage: string | null) => updatePrefs({ streamLanguage })} />
                </Row>
                <Row rowId={'streamPreferCached'} label={'Ready to play first'} description={'Sources that start at once go above those that still have to load.'}>
                    <Toggle aria-label={'Ready to play first'} {...toggle('streamPreferCached')} />
                </Row>
            </Group>
            <Group title={'What stays hidden'} description={'Hidden sources are never lost: the list on a title says how many there are and can show them.'}>
                <Row rowId={'streamMaxGb'} label={'Largest file'} control={'wide'}>
                    <MultiselectMenu className={'multiselect'} portal={true} options={SIZES} value={prefs.streamMaxGb} onSelect={(streamMaxGb: number | null) => updatePrefs({ streamMaxGb })} />
                </Row>
                <Row rowId={'streamHideJunk'} label={'Hide bad copies'} description={'Filmed in the cinema, samples and the like.'}>
                    <Toggle aria-label={'Hide bad copies'} {...toggle('streamHideJunk')} />
                </Row>
                <Row rowId={'streamHideDuplicates'} label={'Hide doubles'} description={'The same file from several add-ons shows once.'}>
                    <Toggle aria-label={'Hide doubles'} {...toggle('streamHideDuplicates')} />
                </Row>
            </Group>
            {
                profile.features.streamPresets &&
                    <Group
                        rowId={'streamPresets'}
                        title={t('SETTINGS_FILTER_STREAMS')}
                        description={presetsScope()}
                        supporters={profile.hasPremium}
                        padded={true}
                    >
                        <StreamFilterPresets ctx={ctx} />
                    </Group>
            }
        </React.Fragment>
    );
};

export default Sources;
