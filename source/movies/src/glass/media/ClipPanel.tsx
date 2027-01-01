import React, { useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import GlassIcon from '../icons';
import usePlayerSession from '../player/session';
import useClipJob, { saveClip, savePicture, showSaved, stopSaving } from './clipJob';
import { useMediaReady } from './service';
import useStill from './useStill';
import styles from './media.less';

const LENGTHS = [15, 30, 60];
const SHORTEST = 500;
const LONGEST = 600000;
const NUDGES = [-1000, -100, 100, 1000];

const clamp = (value: number, from: number, to: number) => Math.min(Math.max(value, from), to);

const formatTime = (ms: number) => {
    const tenths = Math.round(ms / 100);
    const [hours, minutes, seconds] = [Math.floor(tenths / 36000), Math.floor(tenths / 600) % 60, tenths / 10 % 60];
    const rest = `${hours > 0 ? String(minutes).padStart(2, '0') : minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
    return hours > 0 ? `${hours}:${rest}` : rest;
};

type EdgeProps = {
    label: string,
    url: string,
    timeMs: number,
    editing: boolean,
    onChange: (ms: number) => void,
    getTimeMs: () => number,
    onSeek: (ms: number) => void,
};

const Edge = ({ label, url, timeMs, editing, onChange, getTimeMs, onSeek }: EdgeProps) => {
    const src = useStill(url, timeMs, 480);

    const nudge = (step: number) => (
        <Button key={step} className={styles['nudge']} title={`${label} ${Math.abs(step / 1000)} s ${step > 0 ? 'later' : 'earlier'}`} onClick={() => onChange(timeMs + step)}>
            {`${step > 0 ? '+' : '−'}${Math.abs(step / 1000)}`}
        </Button>
    );

    return (
        <div className={styles['edge']}>
            <Button className={styles['still']} title={`Go to the ${label.toLowerCase()}`} onClick={() => onSeek(timeMs)}>
                {src !== null ? <img src={src} alt={''} draggable={false} /> : null}
                <span className={styles['time']}>{formatTime(timeMs)}</span>
            </Button>
            {
                editing ?
                    <div className={styles['nudges']}>
                        {NUDGES.slice(0, 2).map(nudge)}
                        <Button className={classNames(styles['nudge'], styles['here'])} title={`${label} at the moment on screen`} onClick={() => onChange(getTimeMs())}>
                            <GlassIcon name={'here'} />
                        </Button>
                        {NUDGES.slice(2).map(nudge)}
                    </div>
                    :
                    null
            }
        </div>
    );
};

const ClipPanel = () => {
    const ready = useMediaReady();
    const session = usePlayerSession();
    const job = useClipJob();
    const [now] = useState(() => session?.controls.getTimeMs() ?? 0);
    const [length, setLength] = useState<number | null>(30);
    const [range, setRange] = useState(() => ({ start: Math.max(0, now - 30000), end: Math.max(now, SHORTEST) }));

    if (ready === 'checking' || session === null) return null;
    if (ready !== 'ready') {
        return (
            <div className={styles['text']}>
                {ready === 'no-companion' ?
                    'Clips and pictures need the companion program, and it isn\'t running.'
                    :
                    'Clips and pictures need ffmpeg, and it isn\'t installed on this PC.'}
            </div>
        );
    }

    const { info: { videoUrl, audioTrack, durationMs, title, subtitle }, controls } = session;
    if (videoUrl === null) return <div className={styles['text']}>Nothing can be saved from this video.</div>;

    const last = durationMs ?? Infinity;
    const source = { url: videoUrl, title: [title, subtitle].filter(Boolean).join(' '), audio: audioTrack };

    const onLength = (seconds: number | null) => {
        setLength(seconds);
        if (seconds === null) return;
        const end = Math.max(controls.getTimeMs(), SHORTEST);
        setRange({ start: Math.max(0, end - seconds * 1000), end });
    };
    // The other end moves along when they would cross or lie too far apart.
    const onStart = (ms: number) => setRange(({ end }) => {
        const start = clamp(ms, 0, last - SHORTEST);
        return { start, end: clamp(end, start + SHORTEST, start + LONGEST) };
    });
    const onEnd = (ms: number) => setRange(({ start }) => {
        const end = clamp(ms, SHORTEST, last);
        return { start: clamp(start, end - LONGEST, end - SHORTEST), end };
    });

    const edge = { url: videoUrl, editing: length === null, getTimeMs: controls.getTimeMs, onSeek: controls.seek };

    return (
        <div className={styles['part']}>
            <div className={styles['switch']} role={'radiogroup'} aria-label={'Length of the clip'}>
                {LENGTHS.map((seconds) => (
                    <Button key={seconds} className={classNames(styles['choice'], { [styles['selected']]: length === seconds })} title={`The last ${seconds} seconds`} role={'radio'} aria-checked={length === seconds} onClick={() => onLength(seconds)}>
                        {`${seconds} s`}
                    </Button>
                ))}
                <Button className={classNames(styles['choice'], { [styles['selected']]: length === null })} title={'Choose the start and end yourself'} role={'radio'} aria-checked={length === null} onClick={() => onLength(null)}>
                    <GlassIcon name={'scissors'} />
                </Button>
            </div>
            <div className={styles['edges']}>
                <Edge {...edge} label={'Start'} timeMs={range.start} onChange={onStart} />
                <Edge {...edge} label={'End'} timeMs={range.end} onChange={onEnd} />
            </div>
            <div className={styles['row']}>
                {
                    job.step === 'saving' ?
                        <>
                            <div className={styles['working']} role={'status'} aria-label={job.kind === 'picture' ? 'Saving the picture' : 'Saving the clip'}>
                                <div className={styles['bar']}><div className={classNames(styles['fill'], { [styles['endless']]: job.kind === 'picture' })} style={job.kind === 'clip' ? { transform: `scaleX(${job.progress})` } : undefined} /></div>
                                {job.kind === 'clip' ? <span>{`${Math.round(job.progress * 100)}%`}</span> : null}
                            </div>
                            <Button className={styles['tool']} title={'Stop saving'} onClick={stopSaving}><GlassIcon name={'close'} /></Button>
                        </>
                        :
                        <>
                            <Button className={styles['main-button']} title={'Save this part as a video'} onClick={() => saveClip(source, range.start, range.end)}>
                                <GlassIcon name={'download'} />
                                {`Save ${((range.end - range.start) / 1000).toFixed(1).replace('.0', '')} s`}
                            </Button>
                            <Button className={styles['tool']} title={'Save the picture on screen'} onClick={() => savePicture(source, controls.getTimeMs())}><GlassIcon name={'camera'} /></Button>
                        </>
                }
            </div>
            {
                job.step === 'saved' ?
                    <div className={classNames(styles['row'], styles['saved'])} role={'status'} title={`${job.name}, in frostysuite in your Videos folder`}>
                        <GlassIcon name={'check'} />
                        <div className={styles['result']}>{job.kind === 'clip' ? 'Clip saved' : 'Picture saved'}</div>
                        <Button className={styles['tool']} title={'Show in folder'} onClick={() => showSaved(job.name)}><GlassIcon name={'folder'} /></Button>
                    </div>
                    :
                    null
            }
            {job.step === 'failed' ? <div className={styles['text']} role={'status'}>{`${job.message}.`}</div> : null}
        </div>
    );
};

export default ClipPanel;
