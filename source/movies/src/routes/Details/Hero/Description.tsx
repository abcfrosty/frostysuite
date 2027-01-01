// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import styles from './Description.less';

type Props = {
    className?: string,
    text: string | null | undefined,
};

const Description = ({ className, text }: Props) => {
    const { t } = useTranslation();
    const ref = useRef<HTMLParagraphElement>(null);
    const [expanded, setExpanded] = useState(false);
    const [clamped, setClamped] = useState(false);
    const toggle = useCallback(() => setExpanded((expanded) => !expanded), []);

    useLayoutEffect(() => setExpanded(false), [text]);

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element || expanded) {
            return;
        }
        const observer = new ResizeObserver(() => setClamped(element.scrollHeight > element.clientHeight + 1));
        observer.observe(element);
        return () => observer.disconnect();
    }, [text, expanded]);

    if (typeof text !== 'string' || text.length === 0) {
        return null;
    }

    return (
        <div className={classNames(className, styles['container'])}>
            <p ref={ref} className={classNames(styles['description'], { [styles['expanded']]: expanded })}>{text}</p>
            {
                clamped || expanded ?
                    <Button className={styles['more']} role={'button'} activateOnSpace aria-expanded={expanded} onClick={toggle}>
                        {t(expanded ? 'SHOW_LESS' : 'SHOW_MORE')}
                    </Button>
                    :
                    null
            }
        </div>
    );
};

export default Description;
