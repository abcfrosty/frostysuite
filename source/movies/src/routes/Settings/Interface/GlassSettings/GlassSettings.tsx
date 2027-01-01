// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Slider from 'stremio/components/Slider';
import Toggle from 'stremio/components/Toggle';
import { DEFAULT_PREFS, getStoredGlassPrefs, setGlassPrefs, subscribeGlassPrefs } from 'stremio/glass/prefs';
import ColorChoice from 'stremio/glass/player/ColorChoice';
import { Group, Row, RowButton } from '../../components';
import styles from './GlassSettings.less';

const ACCENTS = ['#9ADCFF', '#7AA8FF', '#B9A3FF', '#FF9EC4', '#FFB08A', '#FFD976', '#93E8B4', '#F4F5F7'];
const MAX_BLUR = 40;

const GlassSettings = () => {
    const { accent, blur, refraction, light } = useSyncExternalStore(subscribeGlassPrefs, getStoredGlassPrefs);
    const [draggedBlur, setDraggedBlur] = useState<number | null>(null);
    useEffect(() => setDraggedBlur(null), [blur]);

    const onAccent = useCallback((accent: string) => setGlassPrefs({ accent }), []);
    const onBlur = useCallback((blur: number) => setGlassPrefs({ blur }), []);
    const onReset = useCallback(() => {
        const { accent, blur, refraction, light } = DEFAULT_PREFS;
        setGlassPrefs({ accent, blur, refraction, light });
    }, []);

    const shownBlur = draggedBlur ?? blur;
    const blurText = shownBlur === 0 ? 'Off' : `${shownBlur}`;
    const whileLight = 'Off while the lighter mode is on.';

    return (
        <Group title={'Glass'}>
            <Row rowId={'accent'} label={'Accent color'} description={'Buttons, sliders and what is selected.'} stackOnPhone={true}>
                <div className={styles['accent']}>
                    <ColorChoice label={'Accent color'} colors={ACCENTS} value={accent.toUpperCase()} onChange={onAccent} />
                </div>
            </Row>
            <Row rowId={'glassBlur'} label={'Glass blur'} description={'How frosted bars, menus and panels are.'} state={light ? whileLight : null} control={'wide'}>
                <Slider
                    focusable
                    className={styles['slider']}
                    label={'Glass blur'}
                    valueText={blurText}
                    disabled={light}
                    value={light ? 0 : shownBlur}
                    minimumValue={0}
                    maximumValue={MAX_BLUR}
                    stepValue={1}
                    onSlide={setDraggedBlur}
                    onComplete={onBlur}
                />
                <div className={styles['value']}>{light ? 'Off' : blurText}</div>
            </Row>
            <Row rowId={'glassLens'} label={'Lens effect'} description={'Edges of the glass bend what is behind them.'} state={light ? whileLight : null}>
                <Toggle aria-label={'Lens effect'} checked={refraction && !light} disabled={light} onClick={() => setGlassPrefs({ refraction: !refraction })} />
            </Row>
            <Row rowId={'glassLight'} label={'Lighter mode for slow PCs'} description={'No blur and no lens anywhere. Turn it on if scrolling or videos stutter.'}>
                <Toggle aria-label={'Lighter mode for slow PCs'} checked={light} onClick={() => setGlassPrefs({ light: !light })} />
            </Row>
            <Row variant={'end'}>
                <RowButton label={'Reset the look'} onClick={onReset} />
            </Row>
        </Group>
    );
};

export default GlassSettings;
