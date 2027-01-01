// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import styles from './Message.less';

type Props = {
    className?: string,
    label: string,
    children?: React.ReactNode,
};

const Message = ({ className, label, children }: Props) => (
    <div className={classNames(className, styles['message'])} role={'status'}>
        <div className={styles['sign']}><Icon className={styles['icon']} name={'search'} /></div>
        <div className={styles['label']}>{label}</div>
        {children}
    </div>
);

export default Message;
