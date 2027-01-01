import React from 'react';
import Button from 'stremio/components/Button';
import Slider from 'stremio/components/Slider';
import GlassIcon from 'stremio/glass/icons';
import styles from './DelayControl.less';

type Props = {
    delay: number | null,
    blocked?: string,
    onChange: (delay: number) => void,
};

const STEPS = [-500, -50, 50, 500];
const SLIDER_REACH = 5000;

const describe = (delay: number) => {
    if (delay === 0) return 'As in the file';
    const seconds = Math.abs(delay / 1000).toFixed(2);
    return delay > 0 ? `${seconds} s later` : `${seconds} s earlier`;
};

const DelayControl = ({ delay, blocked, onChange }: Props) => {
    if (blocked || delay === null) {
        return <div className={styles['reason']}>{blocked}</div>;
    }

    // A value found by automatic sync can lie further out than the slider usually reaches.
    const reach = Math.max(SLIDER_REACH, Math.ceil(Math.abs(delay) / 1000) * 1000);

    const button = (step: number) => (
        <Button key={step} className={styles['step']} title={`${Math.abs(step / 1000)} s ${step > 0 ? 'later' : 'earlier'}`} onClick={() => onChange(delay + step)}>
            {`${step > 0 ? '+' : '−'}${Math.abs(step / 1000)}`}
        </Button>
    );

    return (
        <div className={styles['delay-control']}>
            <div className={styles['line']}>
                {STEPS.slice(0, 2).map(button)}
                <Button className={styles['value']} title={delay === 0 ? 'Only for this video. Keys: G and H' : 'Back to 0'} disabled={delay === 0} onClick={() => onChange(0)}>
                    {describe(delay)}
                    {delay === 0 ? null : <GlassIcon name={'reset'} />}
                </Button>
                {STEPS.slice(2).map(button)}
            </div>
            <Slider
                focusable
                label={'Caption timing'}
                valueText={describe(delay)}
                value={delay}
                minimumValue={-reach}
                maximumValue={reach}
                stepValue={50}
                onSlide={onChange}
                onComplete={onChange}
            />
        </div>
    );
};

export default DelayControl;
