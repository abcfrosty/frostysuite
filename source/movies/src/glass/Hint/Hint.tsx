import React from 'react';
import classNames from 'classnames';
import GlassIcon from '../icons';
import styles from './Hint.less';

// An explanation that stays out of the way: a small sign, the words show while the mouse is on it.
// The words open below the nearest positioned box around it.
const Hint = ({ className, children }: { className?: string, children: React.ReactNode }) => (
    <span className={classNames(className, styles['hint'])} role={'note'}>
        <GlassIcon className={styles['icon']} name={'info'} />
        <span className={styles['bubble']}>{children}</span>
    </span>
);

export default Hint;
