import React, { forwardRef, useCallback } from 'react';
import classNames from 'classnames';
import styles from './PanelMenu.less';

type Props = {
    className?: string,
    children: React.ReactNode,
    // Its parts stand side by side where there is room.
    wide?: boolean,
};

// The glass box around a part that somebody else fills in.
const PanelMenu = forwardRef<HTMLDivElement, Props>(({ className, children, wide }, ref) => {
    const onMouseDown = useCallback((event: React.MouseEvent) => {
        // @ts-expect-error: Property 'panelMenuClosePrevented' does not exist on type 'MouseEvent'.
        event.nativeEvent.panelMenuClosePrevented = true;
    }, []);

    return (
        <div ref={ref} className={classNames(className, styles['panel-menu'], { [styles['wide']]: wide })} onMouseDown={onMouseDown}>
            {children}
        </div>
    );
});

PanelMenu.displayName = 'PanelMenu';

export default PanelMenu;
