// Copyright (C) 2017-2026 Smart code 203358507

import React, { useState } from 'react';
import Slider from 'stremio/components/Slider';
import { SPEED_MAX, SPEED_MIN, SPEED_STEP, formatSpeed } from 'stremio/glass/player/speed';
import { SpeedPresets } from 'stremio/glass/player/speedEditor';
import { Group } from '../../components';
import styles from './SpeedSettings.less';

const SpeedSettings = () => {
    const [speed, setSpeed] = useState(1.75);

    return (
        <Group
            rowId={'speedPresets'}
            title={'Speed presets'}
            description={'The buttons in the speed panel of the player. Drag to a speed and add it; click a preset to take it away.'}
            padded={true}
        >
            <div className={styles['speed-settings']}>
                <div className={styles['pick']}>
                    <Slider
                        focusable
                        label={'Speed to add'}
                        valueText={formatSpeed(speed)}
                        value={speed}
                        minimumValue={SPEED_MIN}
                        maximumValue={SPEED_MAX}
                        stepValue={SPEED_STEP}
                        onSlide={setSpeed}
                        onComplete={setSpeed}
                    />
                    <div className={styles['value']}>{formatSpeed(speed)}</div>
                </div>
                <SpeedPresets speed={speed} alwaysEditing />
            </div>
        </Group>
    );
};

export default SpeedSettings;
