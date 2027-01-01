import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';
import { getInterfaceScale } from 'stremio/common/interfaceScale';
import styles from './styles.less';

const EDGE = 12;

type Props = {
    // Where on the page the time is, and the top of the timeline.
    x: number,
    y: number,
    label: string,
    // The picture, when there is one.
    children?: React.ReactNode,
    dragging: boolean,
    large: boolean,
    body: HTMLElement,
};

// The time and the picture above the timeline.
const SeekPop = ({ x, y, label, children, dragging, large, body }: Props) => {
    const ref = useRef<HTMLDivElement>(null);

    // Stays inside the window, also after the picture arrives and makes it wider.
    useLayoutEffect(() => {
        const element = ref.current;
        if (element === null) return;

        const place = () => {
            const view = body.ownerDocument.documentElement.clientWidth / getInterfaceScale();
            const half = element.offsetWidth / 2;
            const center = large ? view / 2 : x;
            element.style.left = `${Math.min(Math.max(center, EDGE + half), Math.max(view - EDGE - half, EDGE + half))}px`;
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(element);
        return () => observer.disconnect();
    }, [x, large, body]);

    return createPortal(
        <div ref={ref} className={classNames(styles['seek-pop'], { [styles['dragging']]: dragging })} style={{ top: `${y}px` }}>
            {children}
            <div className={styles['seek-time']}>{label}</div>
            {large ? <div className={styles['seek-hint']}>Fine steps. Move back down for big ones.</div> : null}
        </div>,
        body
    );
};

export default SeekPop;
