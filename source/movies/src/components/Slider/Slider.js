// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const useAnimationFrame = require('stremio/common/useAnimationFrame');
const useLiveRef = require('stremio/common/useLiveRef');
const { MINIMUM_OUTRO_DURATION } = require('stremio/common/CONSTANTS');
const styles = require('./styles');

const isNumber = (value) => typeof value === 'number' && !isNaN(value);
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

const Slider = ({ className, value, buffered, minimumValue, maximumValue, disabled, focusable = false, label, valueText, onSlide, onComplete, onCancel, audioBoost, introOutro, stepValue }) => {
    const minimum = isNumber(minimumValue) ? minimumValue : 0;
    const maximum = isNumber(maximumValue) ? maximumValue : 100;
    const step = isNumber(stepValue) && stepValue > 0 ? stepValue : null;
    const currentValue = isNumber(value) ? clamp(value, minimum, maximum) : 0;
    const bufferedValue = isNumber(buffered) ? clamp(buffered, minimum, maximum) : 0;
    const live = useLiveRef({ minimum, maximum, step, currentValue, onSlide, onComplete, onCancel });
    const containerRef = React.useRef(null);
    const drag = React.useRef(null);
    const routeFocused = useRouteFocused();
    const [requestFrame, cancelFrame] = useAnimationFrame();

    const normalize = React.useCallback((value) => {
        const { minimum, maximum, step } = live.current;
        if (step === null) return clamp(value, minimum, maximum);
        const decimals = (String(step).split('.')[1] ?? '').length;
        return clamp(Number((Math.round(value / step) * step).toFixed(decimals)), minimum, maximum);
    }, []);

    const valueAt = React.useCallback((clientX) => {
        const { minimum, maximum } = live.current;
        const { x, width } = containerRef.current.getBoundingClientRect();
        const position = width > 0 ? clamp((clientX - x) / width, 0, 1) : 0;
        return normalize(minimum + position * (maximum - minimum));
    }, []);

    const release = React.useCallback(() => {
        cancelFrame();
        if (drag.current === null) return null;
        const { view, onBlur } = drag.current;
        drag.current = null;
        view.removeEventListener('blur', onBlur);
        view.document.documentElement.classList.remove(styles['active-slider-within']);
        return true;
    }, []);

    const cancel = React.useCallback(() => {
        if (release() && typeof live.current.onCancel === 'function') {
            live.current.onCancel();
        }
    }, []);

    const onPointerDown = React.useCallback((event) => {
        if (event.button !== 0 || drag.current !== null) return;

        // The picture-in-picture window has its own document.
        const view = event.currentTarget.ownerDocument.defaultView;
        event.currentTarget.setPointerCapture(event.pointerId);
        view.addEventListener('blur', cancel);
        view.document.documentElement.classList.add(styles['active-slider-within']);
        drag.current = { pointerId: event.pointerId, view, onBlur: cancel };
        if (typeof live.current.onSlide === 'function') {
            live.current.onSlide(valueAt(event.clientX));
        }
    }, []);

    const onPointerMove = React.useCallback((event) => {
        if (drag.current?.pointerId !== event.pointerId) return;

        const { clientX } = event;
        requestFrame(() => {
            if (typeof live.current.onSlide === 'function') {
                live.current.onSlide(valueAt(clientX));
            }
        });
    }, []);

    const onPointerUp = React.useCallback((event) => {
        if (drag.current?.pointerId !== event.pointerId) return;

        const value = valueAt(event.clientX);
        release();
        if (typeof live.current.onComplete === 'function') {
            live.current.onComplete(value);
        }
    }, []);

    const onKeyDown = React.useCallback((event) => {
        const { minimum, maximum, step, currentValue, onComplete } = live.current;
        const small = step ?? (maximum - minimum) / 100;
        const targets = {
            ArrowRight: currentValue + small,
            ArrowUp: currentValue + small,
            ArrowLeft: currentValue - small,
            ArrowDown: currentValue - small,
            PageUp: currentValue + small * 5,
            PageDown: currentValue - small * 5,
            Home: minimum,
            End: maximum,
        };
        if (!(event.key in targets) || event.ctrlKey || event.metaKey || event.altKey) return;

        event.preventDefault();
        event.stopPropagation();
        if (typeof onComplete === 'function') {
            onComplete(normalize(targets[event.key]));
        }
    }, []);

    React.useLayoutEffect(() => {
        if (!routeFocused || disabled) {
            release();
        }
    }, [routeFocused, disabled]);
    React.useLayoutEffect(() => () => {
        release();
    }, []);

    const range = (maximum - minimum) || 1;
    const toPosition = (value) => clamp((value - minimum) / range, 0, 1);
    const position = toPosition(currentValue);
    const bufferedPosition = toPosition(bufferedValue);

    const showIntro = Number.isFinite(introOutro?.intro?.from) && Number.isFinite(introOutro?.intro?.to);
    const introFrom = showIntro ? toPosition(introOutro.intro.from) : 0;
    const introTo = showIntro ? toPosition(introOutro.intro.to) : 0;
    const showOutro = Number.isFinite(introOutro?.outro) &&
        introOutro.outro > 0 &&
        maximum - introOutro.outro >= MINIMUM_OUTRO_DURATION;
    const outroFrom = showOutro ? toPosition(introOutro.outro) : 0;

    return (
        <div
            ref={containerRef}
            className={classnames(className, styles['slider-container'], { 'disabled': disabled })}
            role={'slider'}
            tabIndex={focusable && !disabled ? 0 : undefined}
            data-gamepad-skip
            aria-label={label}
            aria-valuemin={minimum}
            aria-valuemax={maximum}
            aria-valuenow={currentValue}
            aria-valuetext={valueText}
            aria-disabled={disabled}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancel}
            onKeyDown={focusable ? onKeyDown : undefined}
        >
            <div className={styles['bar']}>
                <div className={classnames(styles['track'], { [styles['audio-boost']]: audioBoost })} />
                <div className={styles['track-before']} style={{ transform: `translateX(${(bufferedPosition - 1) * 100}%)` }} />
                <div className={styles['fill']} style={{ transform: `translateX(${(position - 1) * 100}%)` }}>
                    <div
                        className={classnames(styles['track-after'], { [styles['audio-boost']]: audioBoost })}
                        style={{ transform: `translateX(${(1 - position) * 100}%)` }}
                    />
                </div>
                {
                    showIntro ?
                        <div className={styles['intro']} style={{ left: `${introFrom * 100}%`, width: `${(introTo - introFrom) * 100}%` }} />
                        :
                        null
                }
                {
                    showOutro ?
                        <div className={styles['outro']} style={{ left: `${outroFrom * 100}%`, width: `${(1 - outroFrom) * 100}%` }} />
                        :
                        null
                }
            </div>
            <div className={styles['thumb-layer']} style={{ transform: `translateX(${position * 100}%)` }}>
                <div className={styles['thumb']} />
            </div>
        </div>
    );
};

Slider.propTypes = {
    className: PropTypes.string,
    value: PropTypes.number,
    buffered: PropTypes.number,
    minimumValue: PropTypes.number,
    maximumValue: PropTypes.number,
    stepValue: PropTypes.number,
    disabled: PropTypes.bool,
    focusable: PropTypes.bool,
    label: PropTypes.string,
    valueText: PropTypes.string,
    onSlide: PropTypes.func,
    onComplete: PropTypes.func,
    onCancel: PropTypes.func,
    audioBoost: PropTypes.bool,
    introOutro: PropTypes.shape({
        intro: PropTypes.shape({
            from: PropTypes.number,
            to: PropTypes.number
        }),
        outro: PropTypes.number,
    })
};

module.exports = Slider;
