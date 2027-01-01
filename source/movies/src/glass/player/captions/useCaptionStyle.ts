import { useCallback, useMemo } from 'react';
import useSettings from 'stremio/common/useSettings';
import useGlassPrefs from 'stremio/glass/prefs';
import type { CaptionStyle } from './style';

const SETTING_NAMES = {
    size: 'subtitlesSize',
    offset: 'subtitlesOffset',
    textColor: 'subtitlesTextColor',
    backgroundColor: 'subtitlesBackgroundColor',
    outlineColor: 'subtitlesOutlineColor',
    bold: 'subtitlesBold',
} as const;

// Stremio's profile keeps everything it has a setting for; font and edge are ours.
const useCaptionStyle = (): [CaptionStyle, (changes: Partial<CaptionStyle>) => void] => {
    const [settings, updateSettings] = useSettings();
    const [prefs, updatePrefs] = useGlassPrefs();

    const style = useMemo(() => ({
        size: settings.subtitlesSize,
        offset: settings.subtitlesOffset,
        textColor: settings.subtitlesTextColor,
        backgroundColor: settings.subtitlesBackgroundColor,
        outlineColor: settings.subtitlesOutlineColor,
        bold: settings.subtitlesBold,
        font: prefs.captionFont,
        edge: prefs.captionEdge,
    }), [settings, prefs.captionFont, prefs.captionEdge]);

    const update = useCallback((changes: Partial<CaptionStyle>) => {
        const { font, edge, ...rest } = changes;
        const names = Object.keys(rest) as (keyof typeof SETTING_NAMES)[];
        if (names.length > 0) {
            updateSettings(Object.fromEntries(names.map((name) => [SETTING_NAMES[name], rest[name]])));
        }
        if (font !== undefined || edge !== undefined) {
            updatePrefs({ ...(font !== undefined && { captionFont: font }), ...(edge !== undefined && { captionEdge: edge }) });
        }
    }, [updateSettings, updatePrefs]);

    return [style, update];
};

export default useCaptionStyle;
