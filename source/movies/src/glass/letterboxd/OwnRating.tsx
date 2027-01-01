import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useOwnRating } from './store';
import styles from './OwnRating.less';

type Props = {
    className?: string,
    name: string | null | undefined,
    // What the title says about itself, like "2019" or "2019-2022".
    releaseInfo: string | null | undefined,
};

// The stars somebody gave a title themselves, for its page. Shows nothing without a rating.
const OwnRating = ({ className, name, releaseInfo }: Props) => {
    const rating = useOwnRating(name, Number.parseInt(releaseInfo ?? '', 10) || null);
    if (rating === null) return null;
    const label = `You gave it ${rating} of 5 on Letterboxd`;

    return (
        <div className={classNames(className, styles['own-rating'])} title={label} role={'img'} aria-label={label}>
            {[1, 2, 3, 4, 5].map((star) => (
                <div key={star} className={styles['star']}>
                    <Icon className={styles['empty']} name={'star'} />
                    <div className={styles['fill']} style={{ width: `${Math.min(1, Math.max(0, rating - star + 1)) * 100}%` }}>
                        <Icon className={styles['full']} name={'star'} />
                    </div>
                </div>
            ))}
        </div>
    );
};

export default OwnRating;
