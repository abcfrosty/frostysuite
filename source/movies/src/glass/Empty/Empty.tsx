import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './Empty.less';

type Props = {
    className?: string,
    icon: string,
    title: string,
    text?: string,
    // The one thing to do about it.
    action?: { label: string, href?: string, onClick?: () => void },
};

// What a screen shows when it has nothing to show. One look everywhere.
const Empty = ({ className, icon, title, text, action }: Props) => (
    <div className={classNames(className, styles['empty'])} role={'status'}>
        <div className={styles['sign']}><Icon className={styles['icon']} name={icon} /></div>
        <div className={styles['title']}>{title}</div>
        {text ? <div className={styles['text']}>{text}</div> : null}
        {action ? <Button className={styles['action']} href={action.href} role={action.href ? undefined : 'button'} onClick={action.onClick}>{action.label}</Button> : null}
    </div>
);

export default Empty;
