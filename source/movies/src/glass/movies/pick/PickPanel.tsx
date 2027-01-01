import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import FocusLock from 'react-focus-lock';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useGamepad } from 'stremio/services/GamepadContext';
import GlassIcon, { type Sign } from '../../icons';
import Card from '../browse/Card';
import { FilterControls } from '../browse/FilterBar';
import useOpenTitle from '../browse/useOpenTitle';
import { fromSearchParams, isNarrowed, NO_FILTERS, toBrowseHref, toSearchParams, type Filters } from '../filters';
import { useHasTmdb } from '../key';
import type { Title } from '../types';
import { COMPANIES, findNearest, MOODS, rollWish, TIMES, wishFilters, type Pick, type Wish as AnyWish } from './engine';
import styles from './PickPanel.less';

type Wish = AnyWish & { filters: Filters, count: number };

const KEY = 'glass-pick';
const MOST_MOODS = 2;
const COUNTS = [3, 6, 12, 24];
const FIRST: Wish = { time: '120', moods: [], company: 'alone', filters: NO_FILTERS, count: 3 };

const readWish = (): Wish => {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
        return {
            time: TIMES.some(({ id }) => id === kept?.time) ? kept.time : FIRST.time,
            moods: MOODS.map(({ id }) => id).filter((id) => kept?.moods?.includes(id)).slice(0, MOST_MOODS),
            company: COMPANIES.some(({ id }) => id === kept?.company) ? kept.company : FIRST.company,
            count: COUNTS.includes(kept?.count) ? kept.count : FIRST.count,
            // Kept the way an address keeps them, so whatever is odd in there is left out.
            filters: fromSearchParams(new URLSearchParams(typeof kept?.filters === 'string' ? kept.filters : '')),
        };
    } catch {
        return FIRST;
    }
};

// A sign and one word each. The full sentence is the tooltip.
const SHORT: Record<string, [string, Sign?]> = {
    episode: ['Episode'], 90: ['1 h 30'], 120: ['2 h'], long: ['Long'], any: ['Any'],
    funny: ['Funny', 'smile'], tense: ['Tense', 'pulse'], scary: ['Scary', 'ghost'], exciting: ['Action', 'bolt'],
    moving: ['Moving', 'heart'], thoughtful: ['Clever', 'bulb'], cozy: ['Cozy', 'cup'], true: ['True', 'book'],
    alone: ['Just me', 'person'], together: ['With others', 'friends'],
};

type OptionsProps<T extends string> = { label: string, tiles?: boolean, options: { id: T, label: string }[], chosen: string[], onPick: (id: T) => void };

const Options = <T extends string>({ label, tiles, options, chosen, onPick }: OptionsProps<T>) => (
    <div className={styles['question']} role={'group'} aria-label={label}>
        <div className={styles['label']}>{label}</div>
        <div className={classNames(styles['options'], { [styles['tiles']]: tiles })}>
            {options.map(({ id, label }) => {
                const [word, sign] = SHORT[id] ?? [label];
                return (
                    <Button key={id} className={classNames(styles['option'], { [styles['on']]: chosen.includes(id) })} role={'button'} title={label} aria-label={label} aria-pressed={chosen.includes(id)} onClick={() => onPick(id)}>
                        {sign ? <GlassIcon className={styles['sign']} name={sign} /> : null}
                        {word}
                    </Button>
                );
            })}
        </div>
    </div>
);

// What was shown since the app started, so neither another mood nor opening this again brings it back.
const shown = new Set<string>();

type State = { picks: Pick[] | null, note: string | null, loading: boolean, failed: boolean };

const caption = ({ rating, year }: Title) => [rating ? `★ ${rating.toFixed(1)}` : null, year].filter(Boolean).join('  ·  ');

const PickPanel = ({ onClose }: { onClose: () => void }) => {
    const [wish, setWish] = useState(readWish);
    const [{ picks, note, loading, failed }, setState] = useState<State>({ picks: null, note: null, loading: false, failed: false });
    const round = useRef(0);
    const panelRef = useRef<HTMLDivElement>(null);
    const answerRef = useRef<HTMLDivElement>(null);
    const hasKey = useHasTmdb();
    const narrowed = isNarrowed(wish.filters);
    const gamepad = useGamepad();
    const { open, opening } = useOpenTitle(onClose);

    useEffect(() => {
        gamepad?.on('buttonB', 'glass-pick', onClose);
        return () => gamepad?.off('buttonB', 'glass-pick', onClose);
    }, [gamepad, onClose]);
    useEffect(() => {
        panelRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }, []);
    useEffect(() => () => {
        round.current = -1;
    }, []);
    // In a window of normal size the answer would begin below its edge.
    useEffect(() => {
        if (!picks && !loading && !failed) return;
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        answerRef.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    }, [picks, loading, failed]);

    const keep = (next: Wish) => {
        setWish(next);
        localStorage.setItem(KEY, JSON.stringify({ ...next, filters: toSearchParams(next.filters).toString() }));
        return next;
    };
    const forget = () => {
        round.current++;
        setState({ picks: null, note: null, loading: false, failed: false });
    };
    const change = (changes: Partial<Wish>) => {
        keep({ ...wish, ...changes });
        forget();
    };

    // With `before` the new ones come after those.
    const find = useCallback(async (wish: Wish, before: Pick[] = []) => {
        const own = ++round.current;
        setState((before) => ({ ...before, loading: true, failed: false }));
        try {
            const count = wish.count - before.length;
            const found = await findNearest(wish, shown, count);
            if (round.current !== own) return;
            found.picks.forEach(({ title }) => shown.add(title.key));
            setState((now) => ({ picks: [...before, ...found.picks], note: found.note ?? (before.length > 0 ? now.note : null), loading: false, failed: false }));
        } catch (error) {
            console.error('Nothing could be picked', error);
            if (round.current === own) setState({ picks: null, note: null, loading: false, failed: true });
        }
    }, []);

    const surprise = () => {
        forget();
        find(keep(rollWish(wish)));
    };
    const startOver = () => {
        shown.clear();
        find(wish);
    };
    const pickCount = (count: number) => {
        const next = keep({ ...wish, count });
        if (loading) find(next);
        else if (picks && count > picks.length) find(next, picks);
        else if (picks) setState((now) => ({ ...now, picks: picks.slice(0, count) }));
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
    };

    return (
        // The class name tells the gamepad navigation that this layer is on top.
        <div className={'modals-container'}>
            <FocusLock className={styles['overlay']} returnFocus={{ preventScroll: true }} lockProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Pick something for me', onKeyDown }}>
                <div className={styles['scroll']} onClick={(event) => event.target === event.currentTarget && onClose()}>
                    <div ref={panelRef} className={styles['panel']}>
                        <div className={styles['head']}>
                            <h1 className={styles['title']}>Pick something for me</h1>
                            <Button className={styles['close']} title={'Close (Esc)'} onClick={onClose}><Icon className={styles['icon']} name={'close'} /></Button>
                        </div>
                        <div className={styles['ask']}>
                            <Options label={'Time'} options={TIMES} chosen={[wish.time]} onPick={(time) => change({ time })} />
                            <Options
                                label={'Mood'}
                                tiles
                                options={MOODS}
                                chosen={wish.moods}
                                onPick={(id) => change({ moods: wish.moods.includes(id) ? wish.moods.filter((other) => other !== id) : [...wish.moods, id].slice(-MOST_MOODS) })}
                            />
                            <Options label={'Who'} options={COMPANIES} chosen={[wish.company]} onPick={(company) => change({ company })} />
                            <div className={classNames(styles['question'], styles['narrow'])} role={'group'} aria-label={'Anything else?'}>
                                <div className={styles['label']}>More</div>
                                <FilterControls filters={wish.filters} hasKey={hasKey} kinds={false} leaveOut={['length', 'seen']} onChange={(changes) => change({ filters: { ...wish.filters, ...changes } })} onClear={() => change({ filters: NO_FILTERS })}>
                                    {narrowed ? <Button className={styles['quiet']} role={'button'} onClick={() => change({ filters: NO_FILTERS })}>Clear these</Button> : null}
                                </FilterControls>
                            </div>
                        </div>
                        <div ref={answerRef} className={styles['answer']}>
                            <div className={styles['actions']}>
                                <Button className={styles['go']} role={'button'} aria-disabled={loading} onClick={() => !loading && find(wish)}>{loading ? 'Looking…' : picks ? `${wish.count} others` : `Show me ${wish.count}`}</Button>
                                <Button className={styles['roll']} role={'button'} title={'Rolls a mood and a length for you'} onClick={surprise}><GlassIcon className={styles['sign']} name={'dice'} />Surprise me</Button>
                                <div className={styles['counts']} role={'group'} aria-label={'How many'}>
                                    {COUNTS.map((count) => <Button key={count} className={classNames(styles['count'], { [styles['on']]: count === wish.count })} role={'button'} title={`${count} at once`} aria-pressed={count === wish.count} onClick={() => pickCount(count)}>{count}</Button>)}
                                </div>
                                {narrowed ? <Button className={styles['quiet']} href={toBrowseHref(wishFilters(wish))}>Same choices in Discover</Button> : null}
                            </div>
                            {note !== null && !loading ? <div className={styles['note']}>{note}</div> : null}
                            <div role={'status'} aria-busy={loading}>
                                {
                                    failed ?
                                        <div className={styles['message']}>That did not load. Check the internet connection and try again.</div>
                                        :
                                        picks && picks.length === 0 && !loading ?
                                            <div className={styles['message']}>
                                                {shown.size > 0 ? 'That was everything that fits.' : 'Nothing fits. Take one of the choices under More away.'}
                                                {shown.size > 0 ? <Button className={styles['quiet']} role={'button'} onClick={startOver}>Show them again</Button> : null}
                                            </div>
                                            :
                                            picks || loading ?
                                                <div className={classNames(styles['picks'], { [styles['stale']]: loading && picks, [styles['many']]: wish.count > 6 })}>
                                                    {
                                                        picks ?
                                                            picks.map(({ title, reason }) => (
                                                                <div key={title.key} className={styles['pick']}>
                                                                    <Card title={title} caption={caption(title)} seen={false} opening={opening === title.key} onOpen={open} />
                                                                    <div className={styles['reason']}>{reason}</div>
                                                                </div>
                                                            ))
                                                            :
                                                            Array.from({ length: wish.count }, (_, index) => <div key={index} className={styles['placeholder']} />)
                                                    }
                                                </div>
                                                :
                                                <div className={classNames(styles['picks'], styles['waiting'])} aria-hidden={true}>{[0, 1, 2].map((index) => <div key={index} className={styles['placeholder']}><Icon className={styles['mark']} name={'glasses'} /></div>)}</div>
                                }
                            </div>
                        </div>
                    </div>
                </div>
            </FocusLock>
        </div>
    );
};

export default PickPanel;
