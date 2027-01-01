import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import classNames from 'classnames';
import { formatMinutes, type Sort } from '../filters';
import { createSeenCheck, loadSeen } from '../seen';
import type { Title } from '../types';
import Card from './Card';
import useOpenTitle from './useOpenTitle';
import styles from './PosterWall.less';

// A wall of any length. Only the rows on screen and a few around them exist, so the ten thousandth
// poster scrolls like the first.

type Props = {
    // Something that changes when this is another list, to start at the top again.
    listKey: string,
    items: Title[],
    more: boolean,
    loading: boolean,
    stale: boolean,
    sort: Sort,
    startAt?: number,
    onScrolled?: (top: number) => void,
    onMore: () => void,
    // Above and below the posters, inside what scrolls.
    children?: React.ReactNode,
    end?: React.ReactNode,
};

const AHEAD = 2;
const ROWS_LEFT = 4;
const SEEN_LOOKUPS = 150;

type Layout = { columns: number, card: number, row: number, gap: number, height: number, top: number };

const NOTHING: Layout = { columns: 0, card: 0, row: 0, gap: 0, height: 0, top: 0 };

const captionOf = ({ rating, runtime, year }: Title, sort: Sort) => {
    const byLength = sort === 'longest' || sort === 'shortest';
    return [byLength && runtime ? formatMinutes(runtime) : rating ? `★ ${rating.toFixed(1)}` : null, year].filter(Boolean).join('  ·  ');
};

type RowProps = {
    titles: (Title | null)[],
    first: number,
    top: number,
    active: number,
    opening: string | null,
    sort: Sort,
    isSeen: (title: Title) => boolean,
    onOpen: (title: Title, elsewhere: boolean) => void,
};

const Row = memo(({ titles, first, top, active, opening, sort, isSeen, onOpen }: RowProps) => (
    <div className={styles['row']} style={{ transform: `translateY(${top}px)` }}>
        {titles.map((title, column) => title ?
            <Card
                key={title.key}
                title={title}
                caption={captionOf(title, sort)}
                seen={isSeen(title)}
                opening={opening === title.key}
                index={first + column}
                tabIndex={first + column === active ? 0 : -1}
                onOpen={onOpen}
            />
            :
            <div key={`empty-${column}`} className={styles['placeholder']} />
        )}
    </div>
), (a, b) => (
    a.first === b.first && a.top === b.top && a.active === b.active && a.opening === b.opening && a.sort === b.sort && a.isSeen === b.isSeen && a.onOpen === b.onOpen &&
    a.titles.length === b.titles.length && a.titles.every((title, index) => title === b.titles[index])
));

Row.displayName = 'Row';

const PosterWall = ({ listKey, items, more, loading, stale, sort, startAt = 0, onScrolled, onMore, children, end }: Props) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState(NOTHING);
    const [firstRow, setFirstRow] = useState(0);
    const [active, setActive] = useState(0);
    const [grown, setGrown] = useState(0);
    const focusRef = useRef<number | null>(null);
    const { open, opening } = useOpenTitle();
    const [isSeen, setIsSeen] = useState(createSeenCheck);

    useEffect(() => {
        let alive = true;
        loadSeen(SEEN_LOOKUPS).then(() => alive && setIsSeen(createSeenCheck));
        return () => {
            alive = false;
        };
    }, []);

    // A few words under each poster need their place.
    const noted = items.some(({ note }) => note !== undefined);

    const measure = useCallback(() => {
        const [scroller, grid] = [scrollRef.current, gridRef.current];
        if (!scroller || !grid || grid.clientWidth === 0) return;
        const style = getComputedStyle(grid);
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const [least, gap, text] = ['--card-min', '--card-gap', '--card-text'].map((name) => parseFloat(style.getPropertyValue(name)) * rem);
        const columns = Math.max(3, Math.floor((grid.clientWidth + gap) / (least + gap)));
        const card = (grid.clientWidth - gap * (columns - 1)) / columns;
        const next: Layout = { columns, card, gap, row: card * 1.5 + text + gap, height: scroller.clientHeight, top: grid.offsetTop };
        setLayout((before) => Object.entries(next).every(([name, value]) => before[name as keyof Layout] === value) ? before : next);
    }, [noted]);

    useLayoutEffect(() => {
        measure();
        const observer = new ResizeObserver(measure);
        [scrollRef.current, gridRef.current, gridRef.current?.previousElementSibling].forEach((element) => element && observer.observe(element));
        return () => observer.disconnect();
    }, [measure]);

    const { columns, row, height, top } = layout;
    const visible = row > 0 ? Math.ceil(height / row) + 1 : 0;
    // While more is on its way there are grey cards to scroll into.
    const waiting = loading && !stale ? Math.max(columns * (items.length === 0 ? visible : 2) - (items.length % (columns || 1)), 0) : 0;
    const count = items.length + waiting;
    const rows = columns > 0 ? Math.ceil(count / columns) : 0;

    const place = useCallback(() => {
        const scroller = scrollRef.current;
        if (scroller && row > 0) setFirstRow(Math.max(0, Math.floor((scroller.scrollTop - top) / row)));
    }, [row, top]);

    const onScroll = useCallback(() => {
        place();
        onScrolled?.(scrollRef.current?.scrollTop ?? 0);
    }, [place, onScrolled]);

    const shownList = useRef<string | null>(null);
    useLayoutEffect(() => {
        const scroller = scrollRef.current;
        if (!scroller || row === 0 || stale || shownList.current === listKey) return;
        shownList.current = listKey;
        scroller.scrollTop = startAt;
        setActive(0);
        place();
    }, [listKey, stale, row, startAt, place]);

    useEffect(place, [place]);

    const lastRow = firstRow + visible;
    useEffect(() => {
        if (columns > 0 && more && !loading && !stale && lastRow + ROWS_LEFT >= Math.floor(items.length / columns)) onMore();
    }, [columns, more, loading, stale, lastRow, items.length, onMore]);

    useLayoutEffect(() => {
        if (focusRef.current === null) return;
        const card = gridRef.current?.querySelector<HTMLElement>(`[data-index="${focusRef.current}"]`);
        if (card) {
            focusRef.current = null;
            card.focus({ preventScroll: true });
        }
    });

    const onKeyDown = (event: React.KeyboardEvent) => {
        const target = (event.target as HTMLElement).closest<HTMLElement>('[data-index]');
        if (!target || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const index = Number(target.dataset.index);
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, PageUp: -columns * Math.max(visible - 2, 1), PageDown: columns * Math.max(visible - 2, 1) }[event.key];
        let next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : step !== undefined ? index + step : null;
        if (next === null) return;
        // Up from the first row leaves the wall.
        if (next < 0 && event.key === 'ArrowUp') return;
        event.preventDefault();
        event.stopPropagation();
        next = Math.min(Math.max(next, 0), items.length - 1);
        const scroller = scrollRef.current!;
        const cardTop = top + Math.floor(next / columns) * row;
        const from = cardTop < top + row ? 0 : cardTop - layout.gap;
        if (scroller.scrollTop > from) scroller.scrollTop = from;
        else if (scroller.scrollTop + height < cardTop + row) scroller.scrollTop = cardTop + row - height + layout.gap;
        focusRef.current = next;
        flushSync(() => {
            setActive(next);
            place();
        });
    };

    const onFocus = (event: React.FocusEvent) => {
        const index = Number((event.target as HTMLElement).dataset.index);
        if (Number.isInteger(index)) setActive(index);
    };

    // Opening the page draws one row a frame, first those on screen, so nothing ever stands still for it.
    const wanted = visible + AHEAD * 2;
    useEffect(() => {
        if (visible === 0 || grown >= wanted) return;
        const frame = requestAnimationFrame(() => setGrown(grown + 1));
        return () => cancelAnimationFrame(frame);
    }, [visible, grown, wanted]);
    const from = Math.max(0, firstRow - Math.min(Math.max(grown - visible - AHEAD, 0), AHEAD));
    const to = Math.min(rows, firstRow + Math.min(grown, visible + AHEAD));
    // The poster Tab leads to has to exist: when it is scrolled away, the first one on screen takes over.
    const reachable = columns > 0 && (active < from * columns || active >= to * columns) ? Math.min(firstRow * columns, Math.max(items.length - 1, 0)) : active;

    return (
        <div ref={scrollRef} className={styles['scroll']} onScroll={onScroll}>
            <div className={styles['above']}>{children}</div>
            <div
                ref={gridRef}
                className={classNames(styles['grid'], { [styles['stale']]: stale, [styles['noted']]: noted })}
                style={{ height: rows > 0 ? rows * row : undefined, '--columns': columns } as React.CSSProperties}
                aria-busy={loading}
                onKeyDown={onKeyDown}
                onFocus={onFocus}
            >
                {Array.from({ length: Math.max(to - from, 0) }, (_, offset) => {
                    const at = from + offset;
                    const first = at * columns;
                    return (
                        <Row
                            key={at}
                            titles={Array.from({ length: Math.min(columns, count - first) }, (_, column) => items[first + column] ?? null)}
                            first={first}
                            top={at * row}
                            active={reachable >= first && reachable < first + columns ? reachable : -1}
                            opening={opening}
                            sort={sort}
                            isSeen={isSeen}
                            onOpen={open}
                        />
                    );
                })}
            </div>
            {end}
        </div>
    );
};

export default PosterWall;
