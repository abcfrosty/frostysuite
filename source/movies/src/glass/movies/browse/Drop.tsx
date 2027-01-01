import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './FilterBar.less';

type Props = {
    label: string,
    // What is chosen, shown instead of the label.
    value?: string | null,
    icon?: string,
    wide?: boolean,
    children: (close: () => void) => React.ReactNode,
};

// A pill with a panel under it.
const Drop = ({ label, value = null, icon, wide = false, children }: Props) => {
    const [open, setOpen] = useState(false);
    const [right, setRight] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const byKeyboard = useRef(false);

    const close = useCallback(() => {
        setOpen(false);
        if (panelRef.current?.contains(document.activeElement)) rootRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            close();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
        };
    }, [open, close]);

    useLayoutEffect(() => {
        if (!open || !panelRef.current || !rootRef.current) return;
        setRight(rootRef.current.getBoundingClientRect().left + panelRef.current.offsetWidth > window.innerWidth - 16);
        if (byKeyboard.current) panelRef.current.querySelector<HTMLElement>('input, [tabindex="0"]')?.focus({ preventScroll: true });
    }, [open]);

    const onBlur = (event: React.FocusEvent) => {
        if (event.relatedTarget && !rootRef.current?.contains(event.relatedTarget as Node)) setOpen(false);
    };

    return (
        <div ref={rootRef} className={styles['drop']} onBlur={onBlur}>
            <Button
                className={classNames(styles['pill'], { [styles['on']]: value !== null, [styles['open']]: open })}
                role={'button'}
                aria-haspopup={'dialog'}
                aria-expanded={open}
                title={label}
                onClick={(event) => {
                    byKeyboard.current = event.detail === 0;
                    setOpen(!open);
                }}
            >
                {icon ? <Icon className={styles['icon']} name={icon} /> : null}
                <span className={styles['text']}>{value ?? label}</span>
                <Icon className={styles['caret']} name={'chevron-down'} />
            </Button>
            {
                open ?
                    <div ref={panelRef} className={classNames(styles['panel'], { [styles['right']]: right, [styles['wide']]: wide })} role={'dialog'} aria-label={label}>
                        {children(close)}
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default Drop;
