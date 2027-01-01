import React from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import GlassIcon from '../icons';
import usePlayerSession from '../player/session';
import useCaptionFix, { applyAnyway, canFix, delayAt, fixCaptions, stopFixing, undoFix } from './captionFix';
import { useMediaReady } from './service';
import styles from './media.less';

const describe = (ms: number) => {
    const seconds = Math.abs(ms / 1000).toFixed(Math.abs(ms) < 1000 ? 2 : 1);
    return `${seconds} ${seconds === '1.0' ? 'second' : 'seconds'} ${ms > 0 ? 'later' : 'earlier'}`;
};

// The "Fix the timing" button in the Timing tab of the captions menu.
const CaptionSync = () => {
    const ready = useMediaReady();
    const session = usePlayerSession();
    const fix = useCaptionFix();

    if (ready === 'checking' || session === null) return null;
    if (ready !== 'ready') {
        return (
            <div className={styles['text']}>
                {ready === 'no-companion' ?
                    'Fixing the timing by itself needs the companion program, and it isn\'t running.'
                    :
                    'Fixing the timing by itself needs ffmpeg, and it isn\'t installed on this PC.'}
            </div>
        );
    }

    const { info, controls } = session;
    const again = <Button className={styles['tool']} title={'Listen again'} onClick={fixCaptions}><GlassIcon name={'reset'} /></Button>;
    const explanation = canFix(info) ? 'Listens to a few short moments and moves the captions to match' : 'Works once captions are on. Ones that are part of the video can\'t be moved.';
    const start = (
        <Button
            className={styles['main-button']}
            disabled={!canFix(info)}
            onClick={fixCaptions}
        >
            <GlassIcon name={'wand'} />
            Fix the timing
        </Button>
    );

    switch (fix.step) {
        case 'listening': {
            const { progress } = fix;
            const share = progress === null ? 0 : progress.done / progress.of;
            return (
                <div className={styles['row']} role={'status'}>
                    <div className={styles['working']} title={progress === null || progress.round === 1 ? 'Listening for people talking' : 'Not clear yet, listening to more'}>
                        <GlassIcon name={'wave'} />
                        <div className={styles['bar']}><div className={styles['fill']} style={{ transform: `scaleX(${share})` }} /></div>
                    </div>
                    <Button className={styles['tool']} title={'Stop'} onClick={stopFixing}><GlassIcon name={'close'} /></Button>
                </div>
            );
        }
        case 'done':
            return (
                <div className={classNames(styles['row'], styles['saved'])} role={'status'} title={fix.drifting ? 'They were made for a version that runs at another speed, so they now keep moving along with the video.' : undefined}>
                    <GlassIcon name={'check'} />
                    <div className={styles['result']}>
                        {fix.movedMs === 0 && !fix.drifting ? 'They already fit' : describe(fix.movedMs)}
                    </div>
                    {fix.movedMs !== 0 || fix.drifting ? <Button className={styles['tool']} title={'Undo'} onClick={undoFix}><GlassIcon name={'undo'} /></Button> : null}
                    {again}
                </div>
            );
        case 'unsure': {
            const { found } = fix;
            const moves = found !== null ? delayAt(found, controls.getTimeMs()) - info.captionDelayMs : 0;
            return (
                <div
                    className={styles['row']}
                    role={'status'}
                    title={found !== null ?
                        'There is a guess, but it may be wrong.'
                        :
                        'The captions don\'t match what is said. They may belong to another version, or there is too little talking.'}
                >
                    <div className={styles['result']}>Not sure, nothing moved</div>
                    {found !== null ? <Button className={styles['button']} title={'Use this guess'} onClick={() => applyAnyway(found)}>{`Try ${describe(moves)}`}</Button> : null}
                    {again}
                </div>
            );
        }
        case 'failed':
            return (
                <div className={styles['part']} role={'status'}>
                    <div className={styles['text']}>{`${fix.message}.`}</div>
                    <div className={styles['row']}>{start}</div>
                </div>
            );
        default:
            return <div className={styles['row']} title={explanation}>{start}</div>;
    }
};

export default CaptionSync;
