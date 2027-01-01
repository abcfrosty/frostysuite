import React, { RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCaptionCss } from './style';
import type { CaptionStyle } from './style';
import styles from './CaptionSample.less';

const REAL_CAPTION = ':scope > div > div > div';
// Between two lines nobody wants to see the sample flash by.
const SHOW_AFTER = 1500;

type Props = {
    containerRef: RefObject<HTMLElement>,
    style: CaptionStyle,
};

// While someone edits the style and nobody speaks, a sample line stands in on the real picture.
const CaptionSample = ({ containerRef, style }: Props) => {
    const [empty, setEmpty] = useState(false);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        let timeout: ReturnType<typeof setTimeout> | null = null;
        const check = () => {
            if (container.querySelector(REAL_CAPTION)) {
                if (timeout !== null) clearTimeout(timeout);
                timeout = null;
                setEmpty(false);
            } else if (timeout === null) {
                timeout = setTimeout(() => setEmpty(true), SHOW_AFTER);
            }
        };
        const observer = new MutationObserver(check);
        observer.observe(container, { childList: true, subtree: true });
        check();
        return () => {
            observer.disconnect();
            if (timeout !== null) clearTimeout(timeout);
        };
    }, [containerRef]);

    return empty && containerRef.current ?
        createPortal(
            <div className={styles['sample']} data-caption-sample={''} style={{ bottom: `max(${style.offset}%, var(--captions-floor, 0%))` }}>
                <span className={styles['line']} style={getCaptionCss(style, 'vmin')}>This is how your captions look</span>
            </div>,
            containerRef.current
        )
        :
        null;
};

export default CaptionSample;
