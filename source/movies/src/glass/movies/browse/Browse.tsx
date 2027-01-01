import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import MainNavBars from 'stremio/components/MainNavBars';
import { fromSearchParams, NO_FILTERS, toSearchParams, type Filters } from '../filters';
import { useHasTmdb, useTmdbKeyRefused } from '../key';
import { openPick } from '../pick/store';
import KeyDialog from '../KeyDialog';
import type { Named } from '../types';
import AddonCatalogs from './AddonCatalogs';
import FilterBar from './FilterBar';
import PersonPage, { personHref } from './PersonPage';
import PosterWall from './PosterWall';
import useTitles, { type List } from './useTitles';
import styles from './Browse.less';

export const countText = ({ items, total, about, loading }: Pick<List, 'items' | 'total' | 'about' | 'loading'>) => {
    if (total === null) return items.length > 0 ? `${items.length.toLocaleString('en-US')}+ titles` : loading ? '' : '0 titles';
    return `${about ? 'About ' : ''}${total.toLocaleString('en-US')} ${total === 1 ? 'title' : 'titles'}`;
};

type EndProps = { list: List, onRetry: () => void, onClear?: () => void };

export const WallEnd = ({ list, onRetry, onClear }: EndProps) => {
    if (list.failed !== null) {
        return (
            <div className={styles['message']}>
                <div className={styles['title']}>That did not load</div>
                <div className={styles['text']}>{list.failed}</div>
                <Button className={styles['button']} role={'button'} onClick={onRetry}>Try again</Button>
            </div>
        );
    }
    if (list.items.length === 0 && !list.loading && !list.more) {
        return (
            <div className={styles['message']}>
                <div className={styles['title']}>Nothing fits all of that</div>
                <div className={styles['text']}>Take one of the filters away and there will be something.</div>
                {onClear ? <Button className={styles['button']} role={'button'} onClick={onClear}>Clear all filters</Button> : null}
            </div>
        );
    }
    return null;
};

const Browse = ({ filters }: { filters: Filters }) => {
    const [, setSearchParams] = useSearchParams();
    const hasKey = useHasTmdb();
    const refused = useTmdbKeyRefused();
    const [keyOpen, setKeyOpen] = useState(false);
    const { list, key, entry, stale, items, loadMore, retry } = useTitles(filters);

    const filtersRef = useRef(filters);
    filtersRef.current = filters;
    const onChange = useCallback((changes: Partial<Filters>) => {
        setSearchParams(toSearchParams({ ...filtersRef.current, ...changes }));
    }, [setSearchParams]);
    const onClear = useCallback(() => {
        setSearchParams(toSearchParams({ ...NO_FILTERS, kind: filtersRef.current.kind, sort: filtersRef.current.sort }));
    }, [setSearchParams]);
    const onScrolled = useCallback((top: number) => {
        entry.scroll = top;
    }, [entry]);

    const people: Named[] = [...filters.cast, ...filters.directors, ...filters.people];
    const count = stale ? '' : countText(list);
    return (
        <React.Fragment>
            <FilterBar filters={filters} hasKey={hasKey} count={count} onChange={onChange} onClear={onClear}>
                <AddonCatalogs />
                <Button className={styles['pick']} role={'button'} title={'Pick something for me'} onClick={() => openPick()}>
                    <Icon className={styles['icon']} name={'glasses'} />
                    <span className={styles['label']}>Pick for me</span>
                </Button>
            </FilterBar>
            <PosterWall listKey={key} items={items} more={list.more} loading={list.loading} stale={stale} sort={filters.sort} startAt={entry.scroll} onScrolled={onScrolled} onMore={loadMore} end={<WallEnd list={list} onRetry={retry} onClear={onClear} />}>
                {
                    people.length > 0 || !hasKey || list.note ?
                        <div className={styles['lines']}>
                            {people.map((person) => (
                                <Button key={person.name} className={styles['line']} href={personHref(person)}>
                                    {`Everything ${person.name} made`}
                                    <Icon className={styles['icon']} name={'chevron-forward'} />
                                </Button>
                            ))}
                            {list.note ? <div className={styles['note']}>{list.note}</div> : null}
                            {
                                !hasKey ?
                                    <Button className={styles['line']} role={'button'} aria-haspopup={'dialog'} onClick={() => setKeyOpen(true)}>
                                        {refused ? 'TMDB no longer accepts your key, so most titles are missing' : 'Many more titles with a free TMDB key'}
                                        <Icon className={styles['icon']} name={'chevron-forward'} />
                                    </Button>
                                    :
                                    null
                            }
                        </div>
                        :
                        null
                }
            </PosterWall>
            {keyOpen ? <KeyDialog onClose={() => setKeyOpen(false)} /> : null}
        </React.Fragment>
    );
};

const BrowsePage = () => {
    const [searchParams] = useSearchParams();
    const who = searchParams.get('who');
    const search = searchParams.toString();
    const filters = useMemo(() => fromSearchParams(new URLSearchParams(search)), [search]);
    return (
        <MainNavBars className={styles['page']} route={'discover'}>
            <div className={styles['content']}>
                {who ? <PersonPage key={who} who={who} /> : <Browse filters={filters} />}
            </div>
        </MainNavBars>
    );
};

export default BrowsePage;
