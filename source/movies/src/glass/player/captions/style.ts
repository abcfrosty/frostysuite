import type { CSSProperties } from 'react';
import type { CaptionEdge } from 'stremio/glass/prefs';

// How captions look: one description used by the player, the preview and the settings.

type CaptionStyle = {
    size: number,
    offset: number,
    textColor: string,
    backgroundColor: string,
    outlineColor: string,
    bold: boolean,
    font: string,
    edge: CaptionEdge,
};

type CaptionPreset = {
    id: string,
    label: string,
    style: Pick<CaptionStyle, 'textColor' | 'backgroundColor' | 'outlineColor' | 'bold' | 'font' | 'edge'>,
};

const DEFAULT_CAPTION_STYLE: CaptionStyle = {
    size: 100,
    offset: 5,
    textColor: '#FFFFFFFF',
    backgroundColor: '#00000000',
    outlineColor: '#000000FF',
    bold: false,
    font: 'PlusJakartaSans',
    edge: 'outline',
};

// Only the first one comes with the app, the others are on practically every computer.
const CAPTION_FONTS = [
    { value: 'PlusJakartaSans', label: 'Jakarta' },
    { value: 'Arial', label: 'Arial' },
    { value: 'Verdana', label: 'Verdana' },
    { value: 'Trebuchet MS', label: 'Trebuchet' },
    { value: 'Georgia', label: 'Georgia' },
    { value: 'Times New Roman', label: 'Times' },
    { value: 'Courier New', label: 'Courier' },
];

const CAPTION_PRESETS: CaptionPreset[] = [
    {
        id: 'clean',
        label: 'Clean',
        style: { textColor: '#FFFFFFFF', backgroundColor: '#00000000', outlineColor: '#000000FF', bold: false, font: 'PlusJakartaSans', edge: 'shadow' },
    },
    {
        id: 'cinema',
        label: 'Cinema',
        style: { textColor: '#FFE27AFF', backgroundColor: '#00000000', outlineColor: '#000000FF', bold: false, font: 'Arial', edge: 'outline' },
    },
    {
        id: 'boxed',
        label: 'Boxed',
        style: { textColor: '#FFFFFFFF', backgroundColor: '#000000BF', outlineColor: '#000000FF', bold: false, font: 'PlusJakartaSans', edge: 'none' },
    },
    {
        id: 'contrast',
        label: 'High contrast',
        style: { textColor: '#FFFF00FF', backgroundColor: '#000000FF', outlineColor: '#000000FF', bold: true, font: 'Verdana', edge: 'none' },
    },
];

const splitColor = (color: string) => {
    const digits = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? '');
    return {
        hex: digits ? `#${digits[1].toUpperCase()}` : '#000000',
        alpha: digits ? parseInt(digits[2] ?? 'FF', 16) / 255 : 0,
    };
};

const joinColor = (hex: string, alpha: number) => {
    const digits = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0');
    return `${hex}${digits}`.toUpperCase();
};

const sameColor = (a: string, b: string) => {
    const [left, right] = [splitColor(a), splitColor(b)];
    return left.alpha === right.alpha && (left.alpha === 0 || left.hex === right.hex);
};

const findPreset = (style: CaptionStyle) => CAPTION_PRESETS.find((preset) => {
    return sameColor(preset.style.textColor, style.textColor) &&
        sameColor(preset.style.backgroundColor, style.backgroundColor) &&
        (preset.style.edge !== 'outline' || sameColor(preset.style.outlineColor, style.outlineColor)) &&
        preset.style.bold === style.bold &&
        preset.style.font === style.font &&
        preset.style.edge === style.edge;
})?.id ?? null;

const EDGE_SHADOW = '0 0.08em 0.14em rgba(0, 0, 0, 0.95), 0 0 0.35em rgba(0, 0, 0, 0.55)';

// Same numbers as the player uses for real captions, so a sample never promises something else.
// unit is what one hundredth of the picture height is called where the sample is shown.
const getCaptionCss = (style: CaptionStyle, unit: 'vmin' | 'cqmin'): CSSProperties => {
    const blur = unit === 'vmin' ? '0.15rem' : '0.4cqmin';
    const outline = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
        .map(([x, y]) => `calc(${x} * ${blur}) calc(${y} * ${blur}) ${blur} ${style.outlineColor}`)
        .join(', ');

    return {
        fontSize: `${Math.floor(style.size / 25)}${unit}`,
        fontFamily: `"${style.font}", sans-serif`,
        fontWeight: style.bold ? 'bold' : 'normal',
        color: style.textColor,
        backgroundColor: style.backgroundColor,
        textShadow: style.edge === 'outline' ? outline : style.edge === 'shadow' ? EDGE_SHADOW : 'none',
    };
};

export type { CaptionStyle };
export { DEFAULT_CAPTION_STYLE, CAPTION_FONTS, CAPTION_PRESETS, splitColor, joinColor, findPreset, getCaptionCss };
