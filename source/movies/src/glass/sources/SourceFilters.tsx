import React from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import type { AddonStatus } from './useSources';
import type { SourceView, View } from './useSourceView';
import styles from './SourceFilters.less';

type ChipProps = {
    label: string,
    count?: number,
    loading?: boolean,
    selected: boolean,
    onClick: () => void,
};

const Chip = ({ label, count, loading = false, selected, onClick }: ChipProps) => {
    const empty = count === 0;

    return (
        <Button
            className={classNames(styles['chip'], { [styles['selected']]: selected, [styles['empty']]: empty })}
            role={'button'}
            activateOnSpace
            aria-pressed={selected}
            disabled={empty}
            tabIndex={empty ? -1 : 0}
            title={loading ? `${label} is loading` : label}
            onClick={empty ? undefined : onClick}
        >
            <span className={styles['label']}>{label}</span>
            {loading ? <span className={styles['dot']} /> : typeof count === 'number' ? <span className={styles['count']}>{count}</span> : null}
        </Button>
    );
};

const VIEWS: { value: View, label: string, title: string }[] = [
    { value: 'ranked', label: 'Best first', title: 'Best sources first' },
    { value: 'addon', label: 'By add-on', title: 'Grouped by add-on, in the order the add-on sent them' },
];

const ViewSwitch = ({ view, onSelect }: { view: View, onSelect: (view: View) => void }) => (
    <div className={styles['views']} role={'group'} aria-label={'Order'}>
        {VIEWS.map(({ value, label, title }) => (
            <Button
                key={value}
                className={classNames(styles['view'], { [styles['selected']]: value === view })}
                role={'button'}
                activateOnSpace
                aria-pressed={value === view}
                title={title}
                onClick={() => onSelect(value)}
            >
                {label}
            </Button>
        ))}
    </div>
);

type Props = {
    view: SourceView,
    addons: AddonStatus[],
};

const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.deltaX === 0) {
        event.currentTarget.scrollLeft += event.deltaY;
    }
};

// Two rows of a fixed height that are there from the start: results that come in never push the list down.
const SourceFilters = ({ view, addons }: Props) => {
    const waiting = addons.some(({ loading }) => loading) || addons.every(({ count }) => count === 0);
    return <div className={styles['filters']}>
        <div className={styles['chips']} onWheel={onWheel}>
            <Chip label={'All'} count={view.count > 0 ? view.count : undefined} selected={view.quality === null && view.addon === null} onClick={() => { view.setQuality(null); view.setAddon(null); }} />
            {
                view.qualities.length > 1 ?
                    view.qualities.map(({ key, label, count }) => (
                        <Chip key={key} label={label} count={count} selected={view.quality === key} onClick={() => view.setQuality(view.quality === key ? null : key)} />
                    ))
                    :
                    null
            }
        </div>
        {
            addons.length > 1 ?
                <div className={styles['chips']} onWheel={onWheel}>
                    {
                        addons.filter(({ count }) => count > 0 || waiting).map(({ key, name, count, loading }) => (
                            <Chip key={key} label={name} count={loading ? undefined : count} loading={loading} selected={view.addon === key} onClick={() => view.setAddon(view.addon === key ? null : key)} />
                        ))
                    }
                </div>
                :
                null
        }
    </div>;
};

export { ViewSwitch };
export default SourceFilters;
