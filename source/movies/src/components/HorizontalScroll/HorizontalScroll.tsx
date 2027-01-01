// Copyright (C) 2017-2024 Smart code 203358507

import React, { useRef, useEffect, useState } from 'react';
import classNames from 'classnames';
import styles from './HorizontalScroll.less';

const SCROLL_THRESHOLD = 1;

type Props = {
    className: string,
    children: React.ReactNode,
};

const HorizontalScroll = ({ className, children }: Props) => {
    const ref = useRef<HTMLDivElement>(null);
    const [scrollPosition, setScrollPosition] = useState('none');

    useEffect(() => {
        const element = ref.current;
        if (!element) return;

        const update = () => {
            const { scrollLeft, scrollWidth, offsetWidth } = element;
            const atStart = scrollLeft <= SCROLL_THRESHOLD;
            const atEnd = scrollLeft + offsetWidth + SCROLL_THRESHOLD >= scrollWidth;
            setScrollPosition(atStart && atEnd ? 'none' : atStart ? 'left' : atEnd ? 'right' : 'center');
        };

        const resizeObserver = new ResizeObserver(update);
        resizeObserver.observe(element);
        const mutationObserver = new MutationObserver(update);
        mutationObserver.observe(element, { childList: true, subtree: true, characterData: true });
        element.addEventListener('scroll', update, { passive: true });
        update();
        return () => {
            resizeObserver.disconnect();
            mutationObserver.disconnect();
            element.removeEventListener('scroll', update);
        };
    }, []);

    return (
        <div ref={ref} className={classNames(styles['horizontal-scroll'], className, styles[scrollPosition])}>
            {children}
        </div>
    );
};

export default HorizontalScroll;
