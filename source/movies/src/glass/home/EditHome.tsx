import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import Hint from '../Hint';
import { DEFAULT_PREFS } from '../prefs';
import type { GlassPrefs } from '../prefs';
import { isRowOn } from './rows';
import type { RowEntry } from './rows';
import type { HomeRow } from './useHomeRows';
import styles from './EditHome.less';

type Props = {
    className?: string,
    entries: RowEntry[],
    rows: HomeRow[],
    prefs: GlassPrefs,
    onChange: (changes: Partial<GlassPrefs>) => void,
    onDone: () => void,
};

type RowProps = {
    entry: RowEntry,
    on: boolean,
    posters: string[],
    onToggle: () => void,
    onMove: (step: -1 | 1) => void,
};

const PREVIEW = 5;

const Row = ({ entry, on, posters, onToggle, onMove }: RowProps) => {
    const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id });

    // Before the app's own arrow keys, which would go on to the next button.
    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        event.stopPropagation();
        onMove(event.key === 'ArrowUp' ? -1 : 1);
    };

    return (
        <div
            ref={setNodeRef}
            className={classNames(styles['row'], { [styles['off']]: !on, [styles['dragging']]: isDragging })}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            role={'listitem'}
        >
            <button
                type={'button'}
                className={styles['handle']}
                aria-label={`Move ${entry.name}. Use the arrow keys up and down.`}
                title={'Drag, or use the arrow keys'}
                data-row={entry.id}
                {...listeners}
                onKeyDown={onKeyDown}
            >
                <Icon className={styles['icon']} name={'drag-handle'} />
            </button>
            <div className={styles['text']}>
                <div className={styles['name']}>{entry.name}</div>
                <Hint>{entry.note}</Hint>
            </div>
            <div className={styles['posters']} aria-hidden={'true'}>
                {posters.map((poster) => <img key={poster} className={styles['poster']} src={poster} alt={''} loading={'lazy'} decoding={'async'} draggable={false} />)}
            </div>
            <Button className={classNames(styles['toggle'], { [styles['on']]: on })} role={'switch'} aria-checked={on} aria-label={`Show ${entry.name}`} title={on ? 'Shown' : 'Hidden'} activateOnSpace onClick={onToggle}>
                <Icon className={styles['icon']} name={on ? 'eye' : 'eye-off'} />
            </Button>
        </div>
    );
};

const EditHome = ({ className, entries, rows, prefs, onChange, onDone }: Props) => {
    const { home, spotlight } = prefs;
    const ref = useRef<HTMLDivElement>(null);
    const [moved, setMoved] = useState('');
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
    const ids = useMemo(() => entries.map(({ id }) => id), [entries]);

    const posters = useMemo(() => new Map(entries.map(({ id }) => [
        id,
        rows.filter((row) => row.id === id)
            .flatMap(({ items }) => items.map(({ poster }) => poster))
            .filter((poster): poster is string => typeof poster === 'string' && poster.length > 0)
            .slice(0, PREVIEW),
    ])), [entries, rows]);

    useEffect(() => {
        ref.current?.scrollIntoView({ block: 'start' });
        ref.current?.querySelector<HTMLElement>('[data-row]')?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented) onDone();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [onDone]);

    const move = (from: number, to: number) => {
        if (from < 0 || to < 0 || from === to || to >= ids.length) return;
        onChange({ home: { ...home, order: arrayMove(ids, from, to) } });
        setMoved(`${entries[from].name} is now number ${to + 1} of ${ids.length}`);
    };

    const onKeyMove = (index: number, step: -1 | 1) => {
        move(index, index + step);
        // The moved row is put in anew by React, which takes the focus away.
        requestAnimationFrame(() => {
            const handle = ref.current?.querySelector<HTMLElement>(`[data-row="${window.CSS.escape(ids[index])}"]`);
            handle?.focus({ preventScroll: true });
            handle?.scrollIntoView({ block: 'nearest' });
        });
    };

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (over) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    };

    const toggle = (entry: RowEntry) => {
        const list = entry.addon ? 'shown' : 'hidden';
        const has = home[list].includes(entry.id);
        onChange({ home: { ...home, [list]: has ? home[list].filter((id) => id !== entry.id) : [...home[list], entry.id] } });
    };

    return (
        // Rows of Home are laid out late, with a guessed height. This has to be there in full to scroll to it.
        <div ref={ref} style={{ contentVisibility: 'visible' }} className={classNames(className, styles['edit-home'])} role={'region'} aria-label={'Edit Home'}>
            <div className={styles['bar']}>
                <div className={styles['title']}>
                    Edit Home
                    <Hint>A row only shows up when there is something in it. Rows of add-ons you install are at the end, switched off.</Hint>
                </div>
                <Button className={styles['quiet']} role={'button'} onClick={() => onChange({ home: DEFAULT_PREFS.home, spotlight: DEFAULT_PREFS.spotlight })}>Start over</Button>
                <Button className={styles['done']} role={'button'} onClick={onDone}>Done</Button>
            </div>
            <div className={classNames(styles['row'], styles['fixed'], { [styles['off']]: !spotlight })}>
                <div className={styles['handle']}><Icon className={styles['icon']} name={'lock'} /></div>
                <div className={styles['text']}>
                    <div className={styles['name']}>Spotlight</div>
                    <Hint>The big picture on top</Hint>
                </div>
                <Button className={classNames(styles['toggle'], { [styles['on']]: spotlight })} role={'switch'} aria-checked={spotlight} aria-label={'Show Spotlight'} title={spotlight ? 'Shown' : 'Hidden'} activateOnSpace onClick={() => onChange({ spotlight: !spotlight })}>
                    <Icon className={styles['icon']} name={spotlight ? 'eye' : 'eye-off'} />
                </Button>
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
                <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                    <div className={styles['list']} role={'list'}>
                        {entries.map((entry, index) => (
                            <Row
                                key={entry.id}
                                entry={entry}
                                on={isRowOn(entry, home)}
                                posters={posters.get(entry.id) ?? []}
                                onToggle={() => toggle(entry)}
                                onMove={(step) => onKeyMove(index, step)}
                            />
                        ))}
                    </div>
                </SortableContext>
            </DndContext>
            <div className={styles['spoken']} aria-live={'polite'}>{moved}</div>
        </div>
    );
};

export default EditHome;
