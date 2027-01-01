// Copyright (C) 2017-2023 Smart code 203358507

import React, { memo } from 'react';
import classnames from 'classnames';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
import styles from './MainNavBars.less';

type Props = {
    className: string,
    route?: string,
    query?: string,
    children?: React.ReactNode,
};

// The bar itself is GlassNav, mounted once in App so it stays put between screens.
const MainNavBars = memo(({ className, route, children }: Props) => {
    const contentRef = React.useRef(null);
    useContentGamepadNavigation(contentRef, route === 'continue_watching' ? 'library' : (route ?? ''));

    return (
        <div className={classnames(className, styles['main-nav-bars-container'])}>
            <div ref={contentRef} className={styles['nav-content-container']}>{children}</div>
        </div>
    );
});

export default MainNavBars;
