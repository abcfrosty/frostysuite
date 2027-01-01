import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import Slider from 'stremio/components/Slider';
import { SUBTITLES_SIZES } from 'stremio/common/CONSTANTS';
import GlassIcon from 'stremio/glass/icons';
import type { Sign } from 'stremio/glass/icons';
import ColorChoice from '../ColorChoice';
import { CAPTION_FONTS, CAPTION_PRESETS, DEFAULT_CAPTION_STYLE, findPreset, getCaptionCss, joinColor, splitColor } from './style';
import type { CaptionStyle } from './style';
import type { CaptionLimits } from './limits';
import styles from './CaptionEditor.less';

type Changes = Partial<CaptionStyle>;

type Props = {
    className?: string,
    style: CaptionStyle,
    limits?: CaptionLimits,
    // Called for every step of a drag; onChange once at the end, that is when it is saved.
    onPreview?: (changes: Changes) => void,
    onChange: (changes: Changes) => void,
};

const TEXT_COLORS = ['#FFFFFF', '#FFE27A', '#FFFF00', '#8BE9FD', '#9BF6B1', '#FFB3C7'];
const BACKGROUND_COLORS = ['#000000', '#1B1F2A', '#4A4A4A', '#0B2A4A', '#FFFFFF'];
const OUTLINE_COLORS = ['#000000', '#1B1F2A', '#0B2A4A', '#5A1020', '#FFFFFF'];
const EDGES: { value: CaptionStyle['edge'], label: string }[] = [
    { value: 'none', label: 'No edge' },
    { value: 'shadow', label: 'Shadow' },
    { value: 'outline', label: 'Outline' },
];
const SAMPLE_BOX = 9;

type RowProps = {
    sign: Sign,
    label: string,
    value?: string,
    blocked?: string,
    children: React.ReactNode,
};

// A sign, what it changes and the value, all on one line.
const Row = ({ sign, label, value, blocked, children }: RowProps) => (
    <div className={classNames(styles['row'], { [styles['blocked']]: blocked })} title={blocked ? `${label}: ${blocked}` : undefined}>
        <div className={styles['sign']} title={blocked ? undefined : label}><GlassIcon name={sign} /></div>
        {blocked ? <div className={styles['reason']}>{label}</div> : <div className={styles['control']}>{children}</div>}
        {value && !blocked ? <div className={styles['value']}>{value}</div> : null}
    </div>
);

const CaptionEditor = ({ className, style: savedStyle, limits = {}, onPreview, onChange }: Props) => {
    // What is being dragged shows at once; the saved value takes over when it arrives.
    const [draft, setDraft] = useState<Changes>({});
    useEffect(() => setDraft({}), [savedStyle]);
    const style = useMemo(() => ({ ...savedStyle, ...draft }), [savedStyle, draft]);

    const preview = useCallback((changes: Changes) => {
        setDraft((draft) => ({ ...draft, ...changes }));
        onPreview?.(changes);
    }, [onPreview]);

    const change = useCallback((changes: Changes) => {
        setDraft((draft) => ({ ...draft, ...changes }));
        onChange(changes);
    }, [onChange]);

    const cancel = useCallback(() => {
        setDraft({});
        onPreview?.(savedStyle);
    }, [onPreview, savedStyle]);

    const text = splitColor(style.textColor);
    const background = splitColor(style.backgroundColor);
    const outline = splitColor(style.outlineColor);
    const preset = findPreset(style);
    const presetsBlocked = limits.textColor;
    const sizes = SUBTITLES_SIZES as number[];
    const sizeIndex = Math.max(0, sizes.findIndex((size) => size >= style.size));
    const strength = Math.round(background.alpha * 100);

    const toBackground = (hex: string) => ({ backgroundColor: joinColor(hex, background.alpha > 0 ? background.alpha : 0.75) });

    return (
        <div className={classNames(className, styles['editor'])}>
            {limits.note ? <div className={styles['note']}>{limits.note}</div> : null}
            {
                presetsBlocked ?
                    null
                    :
                    <div className={styles['presets']}>
                        {CAPTION_PRESETS.map(({ id, label, style: presetStyle }) => (
                            <Button
                                key={id}
                                className={classNames(styles['preset'], { [styles['selected']]: preset === id })}
                                title={label}
                                aria-pressed={preset === id}
                                onClick={() => change(presetStyle)}
                            >
                                <div className={styles['sample']}>
                                    <span className={styles['letters']} style={{ ...getCaptionCss({ ...DEFAULT_CAPTION_STYLE, ...presetStyle }, 'cqmin'), fontSize: `${SAMPLE_BOX / 6}rem` }}>Aa</span>
                                </div>
                                <div className={styles['label']}>{label}</div>
                            </Button>
                        ))}
                    </div>
            }
            <Row sign={'textsize'} label={'Size'} value={`${style.size}%`} blocked={limits.size}>
                <Slider
                    focusable
                    label={'Size'}
                    valueText={`${style.size}%`}
                    value={sizeIndex}
                    minimumValue={0}
                    maximumValue={sizes.length - 1}
                    stepValue={1}
                    onSlide={(index: number) => preview({ size: sizes[index] })}
                    onComplete={(index: number) => change({ size: sizes[index] })}
                    onCancel={cancel}
                />
            </Row>
            <Row sign={'updown'} label={'Height on screen'} value={`${style.offset}%`} blocked={limits.offset}>
                <Slider
                    focusable
                    label={'Height on screen'}
                    valueText={`${style.offset}%`}
                    value={style.offset}
                    minimumValue={0}
                    maximumValue={100}
                    stepValue={1}
                    onSlide={(offset: number) => preview({ offset })}
                    onComplete={(offset: number) => change({ offset })}
                    onCancel={cancel}
                />
            </Row>
            <Row sign={'textcolor'} label={'Text color'} blocked={limits.textColor}>
                <ColorChoice
                    floating
                    label={'Text color'}
                    colors={TEXT_COLORS}
                    value={text.hex}
                    onPreview={(hex) => preview({ textColor: joinColor(hex, 1) })}
                    onChange={(hex) => change({ textColor: joinColor(hex, 1) })}
                />
            </Row>
            <Row sign={'backdrop'} label={'Background'} value={strength === 0 ? 'Off' : `${strength}%`} blocked={limits.backgroundColor}>
                <Slider
                    focusable
                    label={'Background strength'}
                    valueText={`${strength}%`}
                    value={strength}
                    minimumValue={0}
                    maximumValue={100}
                    stepValue={5}
                    onSlide={(value: number) => preview({ backgroundColor: joinColor(background.hex, value / 100) })}
                    onComplete={(value: number) => change({ backgroundColor: joinColor(background.hex, value / 100) })}
                    onCancel={cancel}
                />
                <ColorChoice
                    floating
                    label={'Background color'}
                    colors={BACKGROUND_COLORS}
                    value={background.hex}
                    onPreview={(hex) => preview(toBackground(hex))}
                    onChange={(hex) => change(toBackground(hex))}
                />
            </Row>
            <Row sign={'outline'} label={'Edge'} blocked={limits.edge}>
                <div className={styles['edges']} role={'radiogroup'} aria-label={'Edge'}>
                    {EDGES.map(({ value, label }) => (
                        <Button
                            key={value}
                            className={classNames(styles['edge'], { [styles['selected']]: value === style.edge })}
                            title={label}
                            role={'radio'}
                            aria-checked={value === style.edge}
                            onClick={() => change({ edge: value })}
                        >
                            <span style={{ ...getCaptionCss({ ...DEFAULT_CAPTION_STYLE, outlineColor: style.outlineColor, edge: value }, 'cqmin'), fontSize: '1.3rem' }}>Aa</span>
                        </Button>
                    ))}
                </div>
            </Row>
            {
                style.edge === 'outline' || limits.edge ?
                    <Row sign={'dot'} label={'Outline color'} blocked={limits.outlineColor}>
                        <ColorChoice
                            floating
                            label={'Outline color'}
                            colors={OUTLINE_COLORS}
                            value={outline.hex}
                            onPreview={(hex) => preview({ outlineColor: joinColor(hex, 1) })}
                            onChange={(hex) => change({ outlineColor: joinColor(hex, 1) })}
                        />
                    </Row>
                    :
                    null
            }
            {limits.font ? <Row sign={'font'} label={'Font'} blocked={limits.font}>{null}</Row> : null}
            <div className={styles['letters-and-tools']}>
                {
                    limits.font ? null : CAPTION_FONTS.map(({ value, label }) => (
                        <Button
                            key={value}
                            className={classNames(styles['font'], { [styles['selected']]: value === style.font })}
                            style={{ fontFamily: `"${value}", sans-serif` }}
                            title={`${label} letters`}
                            aria-pressed={value === style.font}
                            onClick={() => change({ font: value })}
                        >
                            {label}
                        </Button>
                    ))
                }
                <Button className={classNames(styles['font'], { [styles['selected']]: style.bold })} title={limits.bold ? `Bold: ${limits.bold}` : 'Bold'} aria-pressed={style.bold} disabled={!!limits.bold} onClick={limits.bold ? undefined : () => change({ bold: !style.bold })}>
                    <GlassIcon name={'bold'} />
                </Button>
                {
                    presetsBlocked ?
                        null
                        :
                        <Button className={styles['font']} title={'Back to the standard look'} onClick={() => change(DEFAULT_CAPTION_STYLE)}>
                            <GlassIcon name={'reset'} />
                        </Button>
                }
            </div>
        </div>
    );
};

export default CaptionEditor;
