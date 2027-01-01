// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const Button = require('stremio/components/Button').default;
const Slider = require('stremio/components/Slider');
const { default: GlassIcon } = require('stremio/glass/icons');
const { SPEED_MIN, SPEED_MAX, SPEED_STEP, clampSpeed, formatSpeed } = require('stremio/glass/player/speed');
const { SpeedPresets } = require('stremio/glass/player/speedEditor');
const styles = require('./styles');

const SpeedMenu = React.memo(React.forwardRef(({ className, playbackSpeed, onPlaybackSpeedChanged }, ref) => {
    const { t } = useTranslation();
    const speed = playbackSpeed ?? 1;
    const onMouseDown = React.useCallback((event) => {
        event.nativeEvent.speedMenuClosePrevented = true;
    }, []);
    const setSpeed = React.useCallback((speed) => {
        onPlaybackSpeedChanged(clampSpeed(speed));
    }, [onPlaybackSpeedChanged]);

    return (
        <div ref={ref} className={classnames(className, styles['speed-menu-container'])} role={'group'} aria-label={t('PLAYBACK_SPEED')} onMouseDown={onMouseDown}>
            <div className={styles['current']}>
                <Button className={styles['step']} title={`${SPEED_STEP} slower. Key: [`} disabled={speed <= SPEED_MIN} onClick={() => setSpeed(speed - SPEED_STEP)}>
                    <GlassIcon name={'minus'} />
                </Button>
                <Button className={styles['value']} title={speed === 1 ? 'Hold Space for 2×' : 'Back to 1×'} disabled={speed === 1} onClick={() => setSpeed(1)}>
                    {formatSpeed(speed)}
                    {speed === 1 ? null : <GlassIcon name={'reset'} />}
                </Button>
                <Button className={styles['step']} title={`${SPEED_STEP} faster. Key: ]`} disabled={speed >= SPEED_MAX} onClick={() => setSpeed(speed + SPEED_STEP)}>
                    <GlassIcon name={'add'} />
                </Button>
            </div>
            <Slider
                focusable
                label={t('PLAYBACK_SPEED')}
                valueText={formatSpeed(speed)}
                value={speed}
                minimumValue={SPEED_MIN}
                maximumValue={SPEED_MAX}
                stepValue={SPEED_STEP}
                onSlide={setSpeed}
                onComplete={setSpeed}
            />
            <SpeedPresets speed={speed} selected={speed} onSelect={setSpeed} />
        </div>
    );
}));

SpeedMenu.displayName = 'SpeedMenu';

SpeedMenu.propTypes = {
    className: PropTypes.string,
    playbackSpeed: PropTypes.number,
    onPlaybackSpeedChanged: PropTypes.func,
};

module.exports = SpeedMenu;
