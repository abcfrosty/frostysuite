import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import MetaItem from 'stremio/components/MetaItem';
import { withCoreSuspender } from 'stremio/common/CoreSuspender';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import useSearchHistory from 'stremio/components/NavBar/HorizontalNavBar/SearchBar/useSearchHistory';
import type { Answer } from '../movies/answer';
import Card from '../movies/browse/Card';
import useOpenTitle from '../movies/browse/useOpenTitle';
import { toBrowseHref } from '../movies/filters';
import { withoutPart } from '../movies/parse';
import { openPick } from '../movies/pick/store';
import { EXACT } from '../movies/resolve';
import { createSeenCheck, loadSeen } from '../movies/seen';
import type { Title } from '../movies/types';
import { getRecentSearches } from './recent';
import useAddonResults from './useAddonResults';
import styles from './Search.less';

type Props = {
    text: string,
    query: string,
    // Something is chosen next to the text, which may be empty then.
    narrowed: boolean,
    answer: Answer | null,
    loading: boolean,
    // There is newer text that is about to be searched for.
    waiting: boolean,
    inputRef: React.RefObject<HTMLInputElement>,
    keyDownRef: React.MutableRefObject<((event: React.KeyboardEvent) => void) | null>,
    onPick: (text: string) => void,
    onShowAll: () => void,
    onClose: () => void,
};

const MAX_RECENT = 6;
const EXAMPLES = ['something so sad I think about it for days', '90s thriller with Brad Pitt', 'short comedies from 2010', 'movies like Arrival', 'that movie where he\'s stuck on Mars'];
const STEPS: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
};

const chunk = (ids: string[], size: number) => {
    return Array.from({ length: Math.ceil(ids.length / size) }, (_, index) => ids.slice(index * size, (index + 1) * size));
};

const captionOf = ({ year, kind, rating }: Title) => [year, kind === 'movie' ? 'Movie' : 'Series', rating ? `★ ${rating.toFixed(1)}` : null].filter(Boolean).join('  ·  ');

type Section = { id: string, title: string, items: Title[], more?: { label: string, href: string } };

const SearchResults = memo(({ text, query, narrowed, answer, loading, waiting, inputRef, keyDownRef, onPick, onShowAll, onClose }: Props) => {
    const history = useSearchHistory();
    const addons = useAddonResults(query);
    const [active, setActive] = useState<string | null>(null);
    const [isSeen, setIsSeen] = useState(createSeenCheck);
    const { open, opening } = useOpenTitle(onClose);
    const medium = useMediaQuery(`(max-width: ${screenSizes.small})`);
    const phone = useMediaQuery(`(max-width: ${screenSizes.minimum})`);
    const columns = phone ? 3 : medium ? 5 : 7;

    useEffect(() => {
        let alive = true;
        loadSeen(0).then(() => alive && setIsSeen(createSeenCheck));
        return () => {
            alive = false;
        };
    }, []);

    const recent = useMemo(() => getRecentSearches(history.items, MAX_RECENT), [history.items]);
    const described = answer?.described ?? null;
    // One row of the title itself is all that stays when a description comes below it.
    const narrow = described !== null || answer?.describing === true;

    const sections = useMemo((): Section[] => {
        if (!answer) return [];
        const found: Section[] = [];
        const titles = answer.titles.filter(({ score }) => !narrow || !answer.exact || score >= EXACT);
        const named: Section = { id: 'title', title: described ? 'Called that' : 'Titles', items: titles.slice(0, columns * (narrow ? 1 : phone ? 5 : 3)) };
        if (described) {
            const { heading, items, total, about, filters } = described;
            const number = total !== null && total > columns ? `Show ${about ? 'about ' : 'all '}${total.toLocaleString('en-US')}` : 'Open in Discover';
            found.push({ id: 'described', title: heading, items: items.slice(0, columns * 2), more: described.parts.length > 0 || narrowed ? { label: number, href: toBrowseHref(filters) } : undefined });
        }
        // An exact title always comes first.
        if (named.items.length > 0) found[answer.exact ? 'unshift' : 'push'](named);
        return found.filter(({ items }) => items.length > 0);
    }, [answer, described, narrow, narrowed, columns, phone]);
    const known = useMemo(() => new Set(sections.flatMap(({ items }) => items.map(({ imdb }) => imdb))), [sections]);
    // What add-ons find says too little about itself to be checked against the choices.
    const extra = narrowed ? [] : addons.items.filter(({ id }) => !known.has(id)).slice(0, columns);

    const idle = query.length === 0 && !narrowed;
    const rows = idle ?
        text.length > 0 ? [] : [...recent.map((_, index) => [`search-recent-${index}`]), ['search-pick', ...EXAMPLES.map((_, index) => `search-example-${index}`)]]
        :
        [
            answer?.undecided ? ['search-pick'] : [],
            answer?.person ? ['search-person'] : [],
            ...sections.flatMap(({ id, items }) => chunk(items.map((_, index) => `search-${id}-${index}`), columns)),
            extra.map((_, index) => `search-addon-${index}`),
        ].filter((row) => row.length > 0);

    useEffect(() => {
        setActive(null);
    }, [query, answer?.asked]);

    useEffect(() => {
        const input = inputRef.current;
        if (active === null) {
            input?.removeAttribute('aria-activedescendant');
        } else {
            input?.setAttribute('aria-activedescendant', active);
            document.getElementById(active)?.scrollIntoView({ block: 'nearest' });
        }
    }, [active, inputRef]);

    keyDownRef.current = (event) => {
        if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
        const row = rows.findIndex((ids) => active !== null && ids.includes(active));

        if (event.key === 'Enter' && row !== -1) {
            event.preventDefault();
            document.getElementById(active!)?.click();
            return;
        }

        const step = STEPS[event.key];
        if (!step) return;
        const [down, right] = step;
        // Left and right belong to the text cursor until a result is picked.
        if (row === -1 && right !== 0) return;
        event.preventDefault();
        if (row === -1) {
            if (down > 0) setActive(rows[0]?.[0] ?? null);
            return;
        }
        const nextRow = row + down;
        if (nextRow < 0) {
            setActive(null);
        } else if (nextRow < rows.length) {
            const column = Math.min(Math.max(rows[row].indexOf(active!) + right, 0), rows[nextRow].length - 1);
            setActive(rows[nextRow][column]);
        }
    };

    const onItemClick = useCallback((event: React.MouseEvent) => {
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onClose();
    }, [onClose]);

    const pick = () => {
        onClose();
        openPick();
    };

    const line = (id: string, icon: string, label: string, props: { onClick?: () => void, href?: string }, detail?: string) => (
        <Button key={id} {...{ id }} className={classNames(styles['recent-item'], { [styles['active']]: active === id })} {...props}>
            <Icon className={styles['icon']} name={icon} />
            {label}
            {detail ? <span className={styles['detail']}>{detail}</span> : null}
        </Button>
    );

    const working = waiting || loading || !narrowed && addons.loading || answer?.state === 'settled';
    const pulse = <div className={classNames(styles['pulse'], { [styles['on']]: working })} aria-hidden={true} />;

    if (idle) {
        if (text.length > 0) return waiting ? <div id={'glass-search-results'} className={styles['results']} aria-busy={true}><div className={styles['filters']}>{pulse}</div></div> : null;
        return (
            <div id={'glass-search-results'} className={styles['recent']}>
                {
                    recent.length > 0 ?
                        <React.Fragment>
                            <div className={styles['heading']}>
                                <div className={styles['title']}>Recent searches</div>
                                <Button className={styles['quiet']} onClick={history.clear}>Clear</Button>
                            </div>
                            {recent.map((entry, index) => line(`search-recent-${index}`, 'search', entry, { onClick: () => onPick(entry) }))}
                        </React.Fragment>
                        :
                        null
                }
                <div className={styles['heading']}>
                    <div className={styles['title']}>Just say what you want</div>
                </div>
                <div className={styles['examples']}>
                    {line('search-pick', 'glasses', 'Pick for me', { onClick: pick })}
                    {EXAMPLES.map((entry, index) => line(`search-example-${index}`, 'search', entry, { onClick: () => onPick(entry) }))}
                </div>
            </div>
        );
    }

    const nothing = answer?.state === 'done' && sections.length === 0 && extra.length === 0 && !answer.person && !answer.undecided && !loading && (narrowed || !addons.loading || addons.late);
    return (
        <div id={'glass-search-results'} className={styles['results']} aria-busy={loading}>
            <div className={styles['filters']}>
                {
                    described ?
                        described.parts.map((part) => (
                            <Button key={part.id} className={classNames(styles['chip'], styles['on'], styles['part'])} role={'button'} title={`Take out: ${part.label}`} onClick={() => onPick(withoutPart(answer!.text, part))}>
                                {part.label}
                                <Icon className={styles['x']} name={'close'} />
                            </Button>
                        ))
                        :
                        null
                }
                {pulse}
                {
                    // A list with its own way into Discover needs no second one, and nothing has none.
                    !nothing && !sections.some(({ more }) => more) ?
                        <Button className={styles['quiet']} onClick={onShowAll}>
                            All results
                            <Icon className={styles['icon']} name={'chevron-forward'} />
                        </Button>
                        :
                        null
                }
            </div>
            {described && described.unknown.length > 0 ? <div className={styles['note']}>{`Nothing found for ${described.unknown.map((name) => `"${name}"`).join(' and ')}.`}</div> : null}
            {described && described.items.length === 0 && sections.length > 0 ? <div className={styles['note']}>Nothing fits all of that. Take one part out above.</div> : null}
            {answer?.undecided ? line('search-pick', 'glasses', 'Pick something for me', { onClick: pick }) : null}
            {answer?.person ? line('search-person', 'person-outline', answer.person.name, { href: `#/discover?${new URLSearchParams({ who: `${answer.person.id ?? ''}~${answer.person.name}` })}` }, 'Everything they made') : null}
            {
                sections.map(({ id, title, items, more }) => (
                    <section key={id} className={styles['section']}>
                        <div className={styles['heading']}>
                            <div className={styles['title']}>{title}</div>
                            {more ? <Button className={styles['quiet']} href={more.href}>{more.label}<Icon className={styles['icon']} name={'chevron-forward'} /></Button> : null}
                        </div>
                        <div className={classNames(styles['grid'], styles['cards'])} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                            {items.map((item, index) => (
                                <Card
                                    key={item.key}
                                    id={`search-${id}-${index}`}
                                    title={item}
                                    caption={captionOf(item)}
                                    seen={isSeen(item)}
                                    opening={opening === item.key}
                                    selected={active === `search-${id}-${index}`}
                                    onOpen={open}
                                />
                            ))}
                        </div>
                    </section>
                ))
            }
            {
                extra.length > 0 ?
                    <section className={styles['section']}>
                        <div className={styles['heading']}>
                            <div className={styles['title']}>From your add-ons</div>
                        </div>
                        <div className={styles['grid']} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                            {extra.map((item, index) => (
                                <MetaItem
                                    key={item.id}
                                    id={`search-addon-${index}`}
                                    className={active === `search-addon-${index}` ? 'selected' : undefined}
                                    type={item.type}
                                    name={item.name}
                                    poster={item.poster}
                                    posterShape={'poster'}
                                    releaseInfo={item.releaseInfo}
                                    links={item.links}
                                    watched={item.watched}
                                    deepLinks={item.deepLinks}
                                    onClick={onItemClick}
                                />
                            ))}
                        </div>
                    </section>
                    :
                    null
            }
            {
                nothing ?
                    <div className={styles['message']}>
                        {answer.failed ? 'That did not load. Check the internet connection and try again.' : described ? 'Nothing fits all of that. Take one part out above.' : narrowed ? `Nothing called "${answer.text}" fits all of that. Take one of the choices away.` : `Nothing found for "${answer.text}".`}
                    </div>
                    :
                    null
            }
        </div>
    );
});

SearchResults.displayName = 'SearchResults';

export default withCoreSuspender(SearchResults) as unknown as typeof SearchResults;
