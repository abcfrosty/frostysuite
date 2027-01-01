import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { Button } from 'stremio/components';
import GlassIcon from 'stremio/glass/icons';
import type { Sign } from 'stremio/glass/icons';
import { useInterval, useTimeout } from 'stremio/common';
import {
    getDelayStepMultiplier,
    DELAY_REPEAT_DELAY_MS,
    DELAY_REPEAT_INTERVAL_MS,
} from '../delay';
import styles from './Stepper.less';

const clamp = (value: number, min?: number, max?: number) => {
    const minClamped = typeof min === 'number' ? Math.max(value, min) : value;
    const maxClamped = typeof max === 'number' ? Math.min(minClamped, max) : minClamped;
    return maxClamped;
};

type Props = {
    className: string,
    label: string,
    // Stands in front, and says the rest when it is pointed at.
    sign: Sign,
    title?: string,
    value: number,
    unit?: string,
    step: number,
    min?: number,
    max?: number,
    disabled?: boolean,
    accelerate?: boolean,
    onChange: (value: number) => void,
};

const Stepper = ({ className, label, sign, title, value, unit, step, min, max, disabled, accelerate = false, onChange }: Props) => {
    const { t } = useTranslation();

    const localValue = useRef(value);
    const holdStartedAt = useRef(0);
    const hasRepeated = useRef(false);

    const interval = useInterval(DELAY_REPEAT_INTERVAL_MS);
    const timeout = useTimeout(DELAY_REPEAT_DELAY_MS);

    const cancel = () => {
        interval.cancel();
        timeout.cancel();
    };

    const decreaseDisabled = useMemo(() => {
        return disabled || typeof value !== 'number' || (typeof min === 'number' && value <= min);
    }, [disabled, min, value]);

    const increaseDisabled = useMemo(() => {
        return disabled || typeof value !== 'number' || (typeof max === 'number' && value >= max);
    }, [disabled, max, value]);

    const valueLabel = useMemo(() => {
        return (disabled || typeof value !== 'number') ? '--' : `${value}${unit}`;
    }, [disabled, value, unit]);

    const updateValue = useCallback((delta: number) => {
        onChange(clamp(localValue.current + delta, min, max));
    }, [max, min, onChange]);

    const startRepeating = useCallback((direction: number) => {
        cancel();
        holdStartedAt.current = performance.now();
        hasRepeated.current = false;
        let repeatValue = localValue.current;

        timeout.start(() => interval.start(() => {
            if (!accelerate) {
                updateValue(direction * step);
                return;
            }

            hasRepeated.current = true;
            const heldFor = performance.now() - holdStartedAt.current;
            const multiplier = getDelayStepMultiplier(heldFor);
            repeatValue = clamp(repeatValue + direction * step * multiplier, min, max);
            onChange(repeatValue);
        }));
    }, [accelerate, max, min, onChange, step, updateValue]);

    const onDecrementMouseDown = useCallback(() => {
        startRepeating(-1);
    }, [startRepeating]);

    const onDecrementMouseUp = useCallback(() => {
        cancel();
        if (holdStartedAt.current === 0) return;
        if (!accelerate || !hasRepeated.current) updateValue(-step);
    }, [accelerate, step, updateValue]);

    const onIncrementMouseDown = useCallback(() => {
        startRepeating(1);
    }, [startRepeating]);

    const onIncrementMouseUp = useCallback(() => {
        cancel();
        if (holdStartedAt.current === 0) return;
        if (!accelerate || !hasRepeated.current) updateValue(step);
    }, [accelerate, step, updateValue]);

    // The mouse is handled above, where holding repeats. A click without it comes from the keyboard.
    const onKeyClick = (event: React.MouseEvent, direction: number) => {
        if (event.detail === 0) updateValue(direction * step);
    };

    useEffect(() => {
        localValue.current = value;
    }, [value]);

    return (
        <div className={classNames(styles['stepper'], className)}>
            <div className={styles['sign']} title={title ?? t(label)}><GlassIcon name={sign} /></div>
            <div className={styles['content']} role={'group'} aria-label={t(label)}>
                <Button
                    className={classNames(styles['button'], { 'disabled': decreaseDisabled })}
                    title={`${step}${unit ?? ''} less`}
                    onClick={(event) => onKeyClick(event, -1)}
                    onMouseDown={onDecrementMouseDown}
                    onMouseUp={onDecrementMouseUp}
                    onMouseLeave={cancel}
                >
                    <GlassIcon name={'minus'} />
                </Button>
                <div className={styles['value']}>
                    { valueLabel }
                </div>
                <Button
                    className={classNames(styles['button'], { 'disabled': increaseDisabled })}
                    title={`${step}${unit ?? ''} more`}
                    onClick={(event) => onKeyClick(event, 1)}
                    onMouseDown={onIncrementMouseDown}
                    onMouseUp={onIncrementMouseUp}
                    onMouseLeave={cancel}
                >
                    <GlassIcon name={'add'} />
                </Button>
            </div>
        </div>
    );
};

export default Stepper;
