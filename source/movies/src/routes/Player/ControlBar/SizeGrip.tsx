import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import GlassIcon from 'stremio/glass/icons';
import useGlassPrefs, { SMALLEST_BAR } from 'stremio/glass/prefs';
import styles from './SizeGrip.less';

// Less than this was a click with a shaky hand.
const SLIP = 4;
// The words for it show once, this long. Somebody who did not need them never sees them again.
const HINT = 4000;
const SEEN = 1000;

type Props = {
    className?: string,
    // Whether the bar is on screen with nothing open, so there is room to say what the grip is for.
    hint: boolean,
    bar: React.RefObject<HTMLDivElement>,
    largest: number,
    // The size it is shown at, 1 is normal.
    size: number,
    onOpen: () => void,
    onMouseDown: (event: React.MouseEvent) => void,
};

// The last button of the bar: pull it and the bar grows or shrinks right there. A click opens the slider.
const SizeGrip = ({ className, hint, bar, largest, size, onOpen, onMouseDown }: Props) => {
    const [prefs, setPrefs] = useGlassPrefs();
    const [pulling, setPulling] = useState(false);
    const from = useRef<{ x: number, y: number, height: number, size: number, moved: boolean } | null>(null);
    const set = (percent: number) => setPrefs({ barSize: Math.round(Math.min(largest, Math.max(SMALLEST_BAR, percent))), barSizeKnown: true });

    const telling = hint && !pulling && !prefs.barSizeKnown;
    useEffect(() => {
        if (!telling) return;
        const begin = Date.now();
        const known = () => setPrefs({ barSizeKnown: true });
        const timer = setTimeout(known, HINT);
        return () => {
            clearTimeout(timer);
            if (Date.now() - begin > SEEN) known();
        };
    }, [telling]);

    const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0 || bar.current === null) return;
        from.current = { x: event.clientX, y: event.clientY, height: bar.current.getBoundingClientRect().height, size, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: React.PointerEvent) => {
        const start = from.current;
        if (start === null) return;
        if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < SLIP) return;
        start.moved = true;
        setPulling(true);
        // The bar stands on the bottom edge, so its top follows the mouse.
        set(start.size * 100 * (1 + (start.y - event.clientY) / Math.max(1, start.height)));
    };
    const onPointerUp = () => {
        const start = from.current;
        from.current = null;
        setPulling(false);
        if (start === null || start.moved) return;
        setPrefs({ barSizeKnown: true });
        onOpen();
    };
    const onKeyDown = (event: React.KeyboardEvent) => {
        // Left and right always belong to the film.
        const step = event.key === 'ArrowUp' ? 5 : event.key === 'ArrowDown' ? -5 : 0;
        if (step !== 0) set(size * 100 + step);
        else if (event.key === 'Enter' || event.key === ' ') onOpen();
        else return;
        event.preventDefault();
        event.stopPropagation();
    };

    return (
        // It stays easy to grab on a tiny bar, so it does not shrink along.
        <div className={classNames(styles['place'], className)} style={{ zoom: Math.max(1, 0.8 / size) }}>
            {pulling ? <div className={styles['tip']} role={'status'}>{Math.round(size * 100)}%</div> : telling ? <div className={classNames(styles['tip'], styles['first'])}>Pull to resize</div> : null}
            <button
                type={'button'}
                className={classNames(styles['grip'], { [styles['pulling']]: pulling })}
                title={'Pull up or down to resize'}
                aria-label={'Resize the bar'}
                onMouseDown={(event) => {
                    onMouseDown(event);
                    // Like every button here: the mouse does not give it the keyboard, that stays with the film.
                    event.preventDefault();
                    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => { from.current = null; setPulling(false); }}
                onKeyDown={onKeyDown}
            >
                <GlassIcon name={'resize'} />
            </button>
        </div>
    );
};

export default SizeGrip;
