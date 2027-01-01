import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { compareBy, NO_FILTERS, type Sort } from '../filters';
import { useHasTmdb } from '../key';
import { findPerson } from '../resolve';
import { getPerson } from '../tmdb';
import type { Credit, Named, PersonDetails } from '../types';
import { countText, WallEnd } from './Browse';
import { SortDrop } from './FilterBar';
import PosterWall from './PosterWall';
import useTitles, { type List } from './useTitles';
import styles from './PersonPage.less';

export const personHref = ({ id, name }: Named) => `#/discover?${new URLSearchParams({ who: `${id ?? ''}~${name}` })}`;

type Job = { id: string, label: string, test: (credit: Credit) => boolean };

const has = (...jobs: string[]) => (credit: Credit) => credit.jobs.some((job) => jobs.includes(job));
const JOBS: Job[] = [
    { id: 'all', label: 'Everything', test: () => true },
    { id: 'acted', label: 'Acted', test: (credit) => credit.jobs.includes('Actor') && !credit.cameo },
    { id: 'directed', label: 'Directed', test: has('Director', 'Series Director') },
    { id: 'wrote', label: 'Wrote', test: has('Writer', 'Screenplay', 'Story', 'Author', 'Novel', 'Characters') },
    { id: 'created', label: 'Produced', test: has('Producer', 'Executive Producer', 'Creator') },
    { id: 'self', label: 'As themselves', test: (credit) => credit.cameo },
];

const day = (text: string) => new Date(`${text}T12:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });

const ageOf = (born: string, until: string | null) => {
    const [from, to] = [new Date(`${born}T12:00:00`), until ? new Date(`${until}T12:00:00`) : new Date()];
    const before = to.getMonth() < from.getMonth() || to.getMonth() === from.getMonth() && to.getDate() < from.getDate();
    return to.getFullYear() - from.getFullYear() - (before ? 1 : 0);
};

const LONG = 320;

const Head = ({ name, person, children }: { name: string, person: PersonDetails | null, children: React.ReactNode }) => {
    const [whole, setWhole] = useState(false);
    const text = person?.biography ?? '';
    const facts = person ? [
        person.born ? `Born ${day(person.born)}${person.died ? '' : `, ${ageOf(person.born, null)} years old`}` : null,
        person.died ? `Died ${day(person.died)}${person.born ? ` at ${ageOf(person.born, person.died)}` : ''}` : null,
        person.from,
    ].filter(Boolean) : [];
    return (
        <div className={styles['head']}>
            {person?.photo ? <img className={styles['photo']} src={person.photo} alt={''} onError={(event) => event.currentTarget.style.display = 'none'} /> : null}
            <div className={styles['about']}>
                <h1 className={styles['name']}>{name}</h1>
                {facts.length > 0 ? <div className={styles['facts']}>{facts.join('  ·  ')}</div> : null}
                {text.length > 0 ? <div className={styles['text']}>{whole || text.length <= LONG ? text : `${text.slice(0, LONG).replace(/\s+\S*$/, '')}…`}</div> : null}
                {text.length > LONG ? <Button className={styles['more']} role={'button'} aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? 'Less' : 'More'}</Button> : null}
                {children}
            </div>
        </div>
    );
};

const NONE: List = { items: [], total: null, about: false, more: false, loading: true, failed: null, note: null };
const nothing = () => undefined;

// Everything TMDB has them down for.
const WithKey = ({ id, name }: { id: number, name: string }) => {
    const [person, setPerson] = useState<PersonDetails | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const [round, setRound] = useState(0);
    const [jobId, setJobId] = useState('all');
    const [sort, setSort] = useState<Sort>('popular');

    useEffect(() => {
        let alive = true;
        setFailed(null);
        getPerson(id).then((found) => alive && setPerson(found), (error: Error) => alive && setFailed(error.message));
        return () => {
            alive = false;
        };
    }, [id, round]);

    const jobs = useMemo(() => JOBS.filter(({ id, test }) => id === 'all' || person?.credits.some(test)), [person]);
    const items = useMemo(() => {
        const job = JOBS.find(({ id }) => id === jobId)!;
        return (person?.credits ?? []).filter((credit) => job.test(credit) && (jobId !== 'all' || !credit.cameo)).sort(compareBy[sort]);
    }, [person, jobId, sort]);
    const list: List = { ...NONE, items, total: items.length, loading: person === null && failed === null, failed };

    return (
        <PosterWall listKey={`${id}|${jobId}|${sort}`} items={items} more={false} loading={list.loading} stale={false} sort={sort} onMore={nothing} end={<WallEnd list={list} onRetry={() => setRound(round + 1)} />}>
            <Head name={person?.name ?? name} person={person}>
                <div className={styles['tools']}>
                    {jobs.length > 2 ? jobs.map(({ id, label }) => (
                        <Button key={id} className={classNames(styles['job'], { [styles['on']]: id === jobId })} role={'button'} aria-pressed={id === jobId} onClick={() => setJobId(id)}>{label}</Button>
                    )) : null}
                    <SortDrop sort={sort} onSort={setSort} />
                    <div className={styles['count']}>{list.loading ? '' : countText(list)}</div>
                </div>
            </Head>
        </PosterWall>
    );
};

const WithoutKey = ({ name }: { name: string }) => {
    const [sort, setSort] = useState<Sort>('popular');
    const filters = useMemo(() => ({ ...NO_FILTERS, people: [{ id: null, name }], sort }), [name, sort]);
    const { list, key, stale, items, loadMore, retry } = useTitles(filters);
    return (
        <PosterWall listKey={key} items={items} more={list.more} loading={list.loading} stale={stale} sort={sort} onMore={loadMore} end={<WallEnd list={list} onRetry={retry} />}>
            <Head name={name} person={null}>
                <div className={styles['facts']}>The best known titles. A free TMDB key shows everything.</div>
                <div className={styles['tools']}>
                    <SortDrop sort={sort} onSort={setSort} />
                    <div className={styles['count']}>{stale ? '' : countText(list)}</div>
                </div>
            </Head>
        </PosterWall>
    );
};

const PersonPage = ({ who }: { who: string }) => {
    const hasKey = useHasTmdb();
    const cut = who.indexOf('~');
    const name = who.slice(cut + 1);
    const known = Number(who.slice(0, Math.max(cut, 0))) || null;
    const [found, setFound] = useState<number | null>(known);

    // A name from a page that knows no TMDB numbers.
    const find = useCallback(() => {
        if (hasKey && known === null) findPerson(name).then((person) => setFound(person?.id ?? null), () => setFound(null));
    }, [hasKey, known, name]);
    useEffect(find, [find]);

    return hasKey && found !== null ? <WithKey id={found} name={name} /> : <WithoutKey name={name} />;
};

export default PersonPage;
