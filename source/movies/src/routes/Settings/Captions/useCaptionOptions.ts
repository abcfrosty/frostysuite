// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { languageNames, useLanguageSorting, useSettings } from 'stremio/common';

const LANGUAGES_NAMES: Record<string, string> = languageNames;

const useCaptionOptions = (profile: Profile) => {
    const { t } = useTranslation();
    const [, updateSettings] = useSettings();

    const languageOptions = useMemo(() => Object.keys(LANGUAGES_NAMES).map((code) => ({
        value: code,
        label: LANGUAGES_NAMES[code]
    })), []);
    const { sortedOptions: sortedLanguageOptions } = useLanguageSorting(languageOptions);

    const subtitlesLanguageSelect = useMemo(() => ({
        options: [
            { value: null, label: t('NONE') },
            ...sortedLanguageOptions
        ],
        value: profile.settings.subtitlesLanguage,
        onSelect: (value: string) => {
            updateSettings({ subtitlesLanguage: value });
        }
    }), [t, updateSettings, profile.settings, sortedLanguageOptions]);

    const secondarySubtitlesLanguageSelect = useMemo(() => ({
        options: [
            { value: null, label: t('NONE') },
            ...sortedLanguageOptions
        ],
        value: profile.settings.secondarySubtitlesLanguage,
        onSelect: (value: string) => {
            updateSettings({ secondarySubtitlesLanguage: value });
        }
    }), [t, updateSettings, profile.settings, sortedLanguageOptions]);

    const subtitlesHideOtherLangsToggle = useMemo(() => ({
        checked: profile.settings.subtitlesHideOtherLangs,
        onClick: () => {
            updateSettings({ subtitlesHideOtherLangs: !profile.settings.subtitlesHideOtherLangs });
        }
    }), [updateSettings, profile.settings]);

    const assSubtitlesStylingToggle = useMemo(() => ({
        checked: profile.settings.assSubtitlesStyling,
        onClick: () => {
            updateSettings({ assSubtitlesStyling: !profile.settings.assSubtitlesStyling });
        }
    }), [updateSettings, profile.settings]);

    return {
        subtitlesLanguageSelect,
        secondarySubtitlesLanguageSelect,
        subtitlesHideOtherLangsToggle,
        assSubtitlesStylingToggle,
    };
};

export default useCaptionOptions;
