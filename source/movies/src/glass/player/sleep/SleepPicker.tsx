import React from 'react';
import classNames from 'classnames';
import { Button } from 'stremio/components';
import useNow from 'stremio/common/useNow';
import GlassIcon from 'stremio/glass/icons';
import useCompanion from 'stremio/glass/companion';
import useSleep, { MINUTE, setSleep, setTurnOff, sleepIn, useTurnOff } from './store';
import { formatClock, formatLeft, stepMinutes } from './clockTime';
import styles from './SleepPicker.less';

type Props = {
    // What the thing being watched is called: "episode" or "film".
    what: string,
};

const SleepPicker = ({ what }: Props) => {
    const sleep = useSleep();
    const turnOff = useTurnOff();
    const companion = useCompanion();
    const now = useNow(true, 10000);
    const left = sleep?.mode === 'time' ? sleep.at - now : null;

    const step = (direction: 1 | -1) => {
        const minutes = stepMinutes(left === null ? 0 : left / MINUTE, direction);
        if (minutes === 0) setSleep(null);
        else sleepIn(minutes);
    };

    return (
        <div className={styles['sleep']}>
            <div className={styles['time']} title={'The sound fades out and your spot is kept'}>
                <Button className={styles['step']} title={'15 minutes less'} disabled={left === null} onClick={() => step(-1)}>
                    <GlassIcon name={'minus'} />
                </Button>
                <div className={styles['middle']} role={'status'}>
                    <div className={classNames(styles['value'], { [styles['none']]: sleep === null })}>{left !== null ? formatLeft(left) : sleep === null ? 'Off' : 'At the end'}</div>
                    <div className={styles['label']}>{sleep?.mode === 'time' ? `Stops at ${formatClock(sleep.at)}` : 'Sleep timer'}</div>
                </div>
                <Button className={styles['step']} title={'15 minutes more'} onClick={() => step(1)}>
                    <GlassIcon name={'add'} />
                </Button>
            </div>
            <div className={styles['tiles']}>
                <Button
                    className={classNames(styles['tile'], { [styles['on']]: sleep?.mode === 'episode' })}
                    title={`Stops when this ${what} ends`}
                    aria-pressed={sleep?.mode === 'episode'}
                    onClick={() => setSleep(sleep?.mode === 'episode' ? null : { mode: 'episode' })}
                >
                    <GlassIcon name={'end'} />
                    After this {what}
                </Button>
                {
                    companion ?
                        <Button
                            className={classNames(styles['tile'], { [styles['on']]: turnOff })}
                            title={'The PC turns off when the timer is up. You get a minute to stop it: any key or moving the mouse does.'}
                            aria-pressed={turnOff}
                            onClick={() => setTurnOff(!turnOff)}
                        >
                            <GlassIcon name={'power'} />
                            Then PC off
                        </Button>
                        :
                        null
                }
            </div>
        </div>
    );
};

export default SleepPicker;
