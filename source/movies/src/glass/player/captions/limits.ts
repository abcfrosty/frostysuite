import type { CaptionStyle } from './style';

// Which controls can't do anything for the captions on screen right now, and why.

type Field = keyof CaptionStyle | 'timing';
type CaptionLimits = Partial<Record<Field, string>> & { note?: string };

type Args = {
    manifest: { name: string, props: string[] } | null,
    embedded: boolean,
    external: boolean,
    ownStyling: boolean,
};

const PROP_NAMES: Record<Exclude<keyof CaptionStyle, 'font' | 'edge'>, string> = {
    size: 'Size',
    offset: 'Offset',
    textColor: 'TextColor',
    backgroundColor: 'BackgroundColor',
    outlineColor: 'OutlineColor',
    bold: 'Bold',
};

const STYLE_FIELDS: (keyof CaptionStyle)[] = ['size', 'offset', 'textColor', 'backgroundColor', 'outlineColor', 'bold', 'font', 'edge'];

const getCaptionLimits = ({ manifest, embedded, external, ownStyling }: Args): CaptionLimits => {
    if (!embedded && !external) {
        return {
            timing: 'Turn captions on to move them in time.',
            note: 'Captions are off, this is a sample.',
        };
    }

    const limits: CaptionLimits = {};
    if (embedded) {
        limits.timing = 'These captions are in the video file and can\'t be moved.';
    }

    if (ownStyling) {
        const reason = 'These captions bring their own look.';
        STYLE_FIELDS.forEach((field) => limits[field] = reason);
        limits.note = 'These captions bring their own look. To use yours, turn off "Style ASS subtitles" in Settings, Captions.';
        return limits;
    }

    if (embedded && manifest?.name.startsWith('ShellVideo')) {
        limits.font = 'The desktop player picks the font for captions that are part of the file.';
        limits.edge = limits.font.replace('the font', 'the edge');
        limits.note = 'These captions are in the video file. If they are pictures, colors can\'t change them.';
    }

    if (manifest !== null) {
        const prefix = embedded ? 'subtitles' : 'extraSubtitles';
        Object.entries(PROP_NAMES).forEach(([field, name]) => {
            if (!manifest.props.includes(`${prefix}${name}`)) {
                limits[field as Field] = 'The player for this video can\'t change this.';
            }
        });
    }

    return limits;
};

export type { CaptionLimits };
export default getCaptionLimits;
