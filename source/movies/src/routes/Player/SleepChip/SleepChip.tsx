import React from 'react';
import classNames from 'classnames';
import { Button } from 'stremio/components';
import GlassIcon from 'stremio/glass/icons';
import useNow from 'stremio/common/useNow';
import { EXTRA_MINUTES, useTurnOff } from 'stremio/glass/player/sleep/store';
import type { Sleep } from 'stremio/glass/player/sleep/store';
import { formatLeft } from 'stremio/glass/player/sleep/clockTime';
import styles from './SleepChip.less';

type Props = {
    className?: string,
    sleep: Sleep,
    fading: boolean,
    what: string,
    onAddTime: () => void,
};

const SleepChip = ({ className, sleep, fading, what, onAddTime }: Props) => {
    const now = useNow(sleep.mode === 'time', fading ? 1000 : 10000);
    const turnOff = useTurnOff();
    const label = sleep.mode === 'episode' ? `After this ${what}` : fading ? 'Now' : formatLeft(sleep.at - now);
    const title = `${sleep.mode === 'episode' ? `Stops after this ${what}` : fading ? 'Stopping now' : `Stops in ${label}`}${turnOff ? ', then the PC turns off' : ''}. Press to add ${EXTRA_MINUTES} minutes.`;

    return (
        <div className={classNames(className, styles['sleep-chip'])}>
            <Button className={styles['button']} title={title} aria-label={title} tabIndex={-1} onClick={onAddTime}>
                <GlassIcon name={'moon'} />
                <div className={styles['label']}>{label}</div>
                {turnOff ? <GlassIcon name={'power'} /> : null}
                <div className={styles['more']}>+{EXTRA_MINUTES}</div>
            </Button>
        </div>
    );
};

export default SleepChip;
