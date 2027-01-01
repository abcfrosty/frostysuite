import React from 'react';
import classNames from 'classnames';
import { useNavigate } from 'react-router';
import Button from 'stremio/components/Button';
import styles from './Tabs.less';

type Props = {
    selected: 'watchlist' | 'watched',
    // The kind that is picked goes along to the other side.
    type?: string | null,
};

const TABS = [
    { id: 'watchlist', label: 'Watchlist', query: '' },
    { id: 'watched', label: 'Watched', query: '?show=watched' },
] as const;

const Tabs = ({ selected, type }: Props) => {
    const navigate = useNavigate();
    return (
        <div className={styles['tabs']} role={'tablist'}>
            {TABS.map(({ id, label, query }) => (
                <Button
                    key={id}
                    className={classNames(styles['tab'], { [styles['selected']]: id === selected })}
                    role={'tab'}
                    aria-selected={id === selected}
                    onClick={() => {
                        // Both are the same page, so one press on Back leaves it.
                        if (id !== selected) navigate(`/library${type ? `/${encodeURIComponent(type)}` : ''}${query}`, { replace: true });
                    }}
                >
                    {label}
                </Button>
            ))}
        </div>
    );
};

export default Tabs;
