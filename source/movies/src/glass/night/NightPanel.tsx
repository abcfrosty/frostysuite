import React, { useEffect } from 'react';
import classNames from 'classnames';
import { Button, Slider } from 'stremio/components';
import useCompanion from '../companion';
import GlassIcon from '../icons';
import useNight, { LOWEST_LIGHT, blackout, load, setBrightness, toggle } from './store';
import styles from './NightPanel.less';

// Night mode in the player: one button that darkens the other screens, and the brightness of each.
const NightPanel = () => {
    const running = useCompanion();
    const { on, screens, busy, error } = useNight();

    useEffect(() => {
        if (running) load();
    }, [running]);

    const others = screens?.filter(({ movie }) => !movie) ?? [];
    const allBlack = on && others.length > 0 && others.every(({ black }) => black);

    if (!running) {
        return (
            <div className={classNames(styles['night'], styles['missing'])} role={'status'}>
                <GlassIcon name={'dark'} />
                Close Movies and open it again to control your screens
            </div>
        );
    }

    return (
        <div className={styles['night']}>
            {
                screens !== null ?
                    <div className={styles['screens']}>
                        {screens.map(({ id, label, movie, value, ownLight, black }) => {
                            const adjustable = on || ownLight;
                            return (
                                <div key={id} className={classNames(styles['screen'], { [styles['off']]: !adjustable })} title={adjustable ? undefined : 'Can only be darkened in night mode'}>
                                    {
                                        on && !movie ?
                                            <Button className={classNames(styles['tool'], { [styles['on']]: black })} title={black ? `Show ${label}` : `Black out ${label}`} aria-pressed={black} disabled={busy} onClick={() => blackout(!black, id)}>
                                                <GlassIcon name={black ? 'dark' : 'screen'} />
                                            </Button>
                                            :
                                            <div className={styles['sign']} title={on ? 'The film plays here' : undefined}><GlassIcon name={on ? 'play' : 'screen'} /></div>
                                    }
                                    <div className={styles['light']}>
                                        <div className={styles['name']}><span>{label}</span>{adjustable ? <span>{value}%</span> : null}</div>
                                        {
                                            adjustable ?
                                                <Slider
                                                    className={styles['slider']}
                                                    focusable={true}
                                                    label={`Brightness of ${label}`}
                                                    value={value}
                                                    minimumValue={on && !movie ? 0 : LOWEST_LIGHT}
                                                    maximumValue={100}
                                                    stepValue={1}
                                                    onSlide={(next: number) => setBrightness(id, next)}
                                                    onComplete={(next: number) => setBrightness(id, next)}
                                                />
                                                :
                                                null
                                        }
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    :
                    null
            }
            {error !== null ? <div className={styles['error']} role={'alert'}>{error}</div> : null}
            <div className={styles['tiles']}>
                <Button
                    className={classNames(styles['tile'], { [styles['on']]: on })}
                    title={on ? 'Bring your other screens back (Ctrl+Alt+N)' : 'Darken your other screens. The film stays as it is.'}
                    aria-pressed={on}
                    disabled={busy}
                    onClick={toggle}
                >
                    <GlassIcon name={'moon'} />
                    Night mode
                </Button>
                {
                    screens !== null && screens.length > 1 ?
                        <Button
                            className={classNames(styles['tile'], { [styles['on']]: allBlack })}
                            title={allBlack ? 'Show the other screens' : 'Black out the other screens'}
                            aria-pressed={allBlack}
                            disabled={busy}
                            onClick={() => blackout(!allBlack)}
                        >
                            <GlassIcon name={'dark'} />
                            All black
                        </Button>
                        :
                        null
                }
            </div>
        </div>
    );
};

export default NightPanel;
