import React, { useEffect, useLayoutEffect, useRef } from 'react';
import classNames from 'classnames';
import { getInterfaceRect } from 'stremio/common/interfaceScale';
import { useClock } from 'stremio/glass/player/clock';
import type { Clock } from 'stremio/glass/player/clock';
import GlassIcon from 'stremio/glass/icons';
import type { Sign } from 'stremio/glass/icons';
import { grab, setPicture } from './filmWindow';
import useGlassPrefs, { getGlassPrefs } from '../prefs';
import styles from './SmallPlayer.less';

type Props = {
    // The player itself. It is made small here, so the film never has to start anew.
    frameRef: React.RefObject<HTMLDivElement>,
    // In a window of its own over other programs, not in a corner of the app.
    pinned: boolean,
    // The film lies behind the page.
    native: boolean,
    ratio: number,
    paused: boolean | null,
    clock: Clock,
    duration: number | null,
    hidden: boolean,
    onPlayPause: () => void,
    onExpand: () => void,
    onClose: () => void,
};

const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
// Less than this is a click by an unsteady hand.
const MOVED = 5;
const ROUND = 16;

const SmallButton = ({ sign, label, className, onClick }: { sign: Sign, label: string, className: string, onClick: () => void }) => (
    <button
        className={classNames(styles['button'], className)}
        title={label}
        aria-label={label}
        tabIndex={-1}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
            event.stopPropagation();
            onClick();
        }}
        onDoubleClick={(event) => event.stopPropagation()}
    >
        <GlassIcon className={styles['sign']} name={sign} />
    </button>
);

// Cuts the other screens open where the small picture is, and has the film put there.
const showFilmAt = (frame: HTMLElement) => {
    const screens = document.querySelector<HTMLElement>('.screens');
    if (screens === null) return;
    const { x, y, width, height } = getInterfaceRect(frame);
    const [r, w, h] = [Math.min(ROUND, height / 2), width - 2 * ROUND, height - 2 * ROUND];
    const corner = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
    screens.style.clipPath = `path(evenodd, 'M0 0H${screens.offsetWidth}V${screens.offsetHeight}H0ZM${x + r} ${y}h${w}${corner(r, r)}v${h}${corner(-r, r)}h${-w}${corner(-r, -r)}v${-h}${corner(r, -r)}z')`;
    const box = frame.getBoundingClientRect();
    const [left, top] = [Math.floor(box.left * devicePixelRatio), Math.floor(box.top * devicePixelRatio)];
    setPicture({ x: left, y: top, width: Math.ceil(box.right * devicePixelRatio) - left, height: Math.ceil(box.bottom * devicePixelRatio) - top });
};

const SmallPlayer = ({ frameRef, pinned, native, ratio, paused, clock, duration, hidden, onPlayPause, onExpand, onClose }: Props) => {
    const [{ miniCorner }, setPrefs] = useGlassPrefs();
    const held = useRef<{ x: number, y: number, left: number, top: number, moved: boolean } | null>(null);
    const done = useClock(clock, ({ time }) => time !== null && duration ? Math.min(1, time / duration) : 0);
    const behind = native && !pinned;

    useLayoutEffect(() => {
        const frame = frameRef.current;
        if (frame === null || pinned) return;
        frame.dataset.corner = miniCorner;
        frame.style.setProperty('--film-ratio', String(ratio));
        const place = () => {
            // Captions are made for the whole window.
            frame.style.setProperty('--captions-zoom', String(frame.offsetHeight / Math.min(window.innerWidth, window.innerHeight)));
            if (behind) showFilmAt(frame);
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(frame);
        window.addEventListener('resize', place);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', place);
        };
    }, [frameRef, pinned, behind, ratio, miniCorner]);

    useEffect(() => {
        if (!behind) return;
        return () => {
            document.querySelector<HTMLElement>('.screens')?.style.removeProperty('clip-path');
            setPicture(null);
        };
    }, [behind]);

    const onPointerDown = (event: React.PointerEvent) => {
        if (event.button !== 0 || frameRef.current === null) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const { x, y } = getInterfaceRect(frameRef.current);
        held.current = { x: event.screenX, y: event.screenY, left: x, top: y, moved: false };
        if (pinned) grab();
    };

    const onPointerMove = (event: React.PointerEvent) => {
        const from = held.current;
        const frame = frameRef.current;
        if (from === null || frame === null) return;
        const [dx, dy] = [event.screenX - from.x, event.screenY - from.y];
        from.moved ||= Math.hypot(dx, dy) > MOVED;
        if (!from.moved || pinned) return;
        Object.assign(frame.style, { inset: 'auto', left: `${from.left + dx}px`, top: `${from.top + dy}px` });
        if (behind) showFilmAt(frame);
    };

    // Let go anywhere, it goes into the nearest corner.
    const onPointerUp = () => {
        const frame = frameRef.current;
        if (pinned || frame === null || held.current?.moved !== true) return;
        const { left, top, width, height } = frame.getBoundingClientRect();
        const corner = `${top + height / 2 < window.innerHeight / 2 ? 'top' : 'bottom'} ${left + width / 2 < window.innerWidth / 2 ? 'left' : 'right'}` as const;
        Object.assign(frame.style, { inset: '', left: '', top: '' });
        if (corner !== getGlassPrefs().miniCorner) setPrefs({ miniCorner: corner });
        else if (behind) showFilmAt(frame);
    };

    const onClick = () => {
        const moved = held.current?.moved;
        held.current = null;
        if (moved) return;
        if (pinned) onPlayPause();
        else onExpand();
    };

    return (
        <div
            className={classNames(styles['small-player'], { [styles['pinned']]: pinned, [styles['hidden']]: hidden })}
            title={pinned ? undefined : 'Back to the film'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onClick={onClick}
            onDoubleClick={pinned ? onExpand : undefined}
            onContextMenu={(event) => event.preventDefault()}
        >
            {paused !== null && <SmallButton className={styles['play']} sign={paused ? 'play' : 'pause'} label={paused ? 'Play' : 'Pause'} onClick={onPlayPause} />}
            {
                pinned ?
                    <SmallButton className={styles['corner']} sign={'resize'} label={'Back to Movies'} onClick={onExpand} />
                    :
                    <SmallButton className={styles['corner']} sign={'close'} label={'Close'} onClick={onClose} />
            }
            <div className={styles['line']}><div className={styles['done']} style={{ transform: `scaleX(${done})` }} /></div>
            {
                pinned && SIDES.map(([x, y]) => (
                    <div
                        key={`${x} ${y}`}
                        className={styles['side']}
                        data-x={x}
                        data-y={y}
                        onPointerDown={(event) => {
                            event.stopPropagation();
                            if (event.button !== 0) return;
                            event.currentTarget.setPointerCapture(event.pointerId);
                            grab(x, y);
                        }}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                    />
                ))
            }
        </div>
    );
};

export default SmallPlayer;
