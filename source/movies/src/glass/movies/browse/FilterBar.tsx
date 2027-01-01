import React, { memo, useMemo, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import BottomSheet from 'stremio/components/BottomSheet';
import Button from 'stremio/components/Button';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import { decadesOf, describeLength, describeYears, fromDecades, genreOptions, SORTS, toChips, type Filters, type Seen, type Sort } from '../filters';
import { genreLabel } from '../genres';
import { topicNames } from '../topics';
import { COUNTRIES, countryName, LANGUAGES, languageName } from '../places';
import type { Named } from '../types';
import { Choices, Range } from './Choices';
import Drop from './Drop';
import NamePicker from './NamePicker';
import styles from './FilterBar.less';

type Props = {
    filters: Filters,
    hasKey: boolean,
    // "1,204 titles"
    count: string,
    children?: React.ReactNode,
    onChange: (changes: Partial<Filters>) => void,
    onClear: () => void,
};

type SectionId = 'genre' | 'not' | 'about' | 'years' | 'length' | 'rating' | 'people' | 'studio' | 'language' | 'country' | 'seen';

type Section = { id: SectionId, label: string, value: string | null, wide?: boolean, render: (close: () => void) => React.ReactNode };

const KINDS: { id: Filters['kind'], label: string }[] = [{ id: 'all', label: 'All' }, { id: 'movie', label: 'Movies' }, { id: 'series', label: 'Series' }];
const RATINGS = [6, 6.5, 7, 7.5, 8, 8.5];
const LENGTHS: [number | null, number | null, string][] = [[null, 90, 'Under 90 min'], [90, 120, '90 min to 2 h'], [120, 150, '2 h to 2 h 30 min'], [150, null, 'Over 2 h 30 min']];
const SEEN: { id: Seen, label: string }[] = [{ id: 'any', label: 'All' }, { id: 'no', label: 'Not seen yet' }, { id: 'yes', label: 'Seen' }];
const FIRST_DECADE = 1920;

const MOST_TOPICS = 8;
// Something typed that is not on the list stays there to be taken away again.
const topicsOf = (chosen: string[]) => [...chosen.filter((topic) => !topicNames.includes(topic)), ...topicNames];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const same = (a: Named, b: Named) => a.name === b.name;
const some = (values: string[]) => values.length === 0 ? null : values.length === 1 ? values[0] : `${values[0]} +${values.length - 1}`;

const useSections = (filters: Filters, hasKey: boolean, onChange: Props['onChange']): Section[] => useMemo(() => {
    const year = new Date().getFullYear();
    const decades = Array.from({ length: Math.floor((year - FIRST_DECADE) / 10) + 1 }, (_, index) => Math.floor(year / 10) * 10 - index * 10);
    const toggle = (list: string[], id: string) => list.includes(id) ? list.filter((other) => other !== id) : [...list, id];
    const people = (field: 'cast' | 'directors', placeholder: string) => (
        <NamePicker
            what={'person'}
            placeholder={placeholder}
            chosen={filters[field]}
            onAdd={(person) => onChange({ [field]: [...filters[field].filter((other) => !same(other, person)), person] })}
            onRemove={(person) => onChange({ [field]: filters[field].filter((other) => !same(other, person)) })}
        />
    );
    return [
        {
            id: 'genre', label: 'Genre', value: some(filters.genres.map(genreLabel)), wide: true,
            render: () => <Choices options={genreOptions(filters.kind).map(({ id, label }) => ({ id, label, on: filters.genres.includes(id) }))} onPick={(id) => onChange({ genres: toggle(filters.genres, id), notGenres: filters.notGenres.filter((other) => other !== id) })} />,
        },
        {
            id: 'not', label: 'Without', value: filters.notGenres.length > 0 ? `No ${some(filters.notGenres.map((id) => genreLabel(id).toLowerCase()))}` : null, wide: true,
            render: () => <Choices options={genreOptions(filters.kind).map(({ id, label }) => ({ id, label, on: filters.notGenres.includes(id) }))} onPick={(id) => onChange({ notGenres: toggle(filters.notGenres, id), genres: filters.genres.filter((other) => other !== id) })} />,
        },
        {
            id: 'about', label: 'About', value: some(filters.about.map(capital)), wide: true,
            render: () => <Choices search={'Heist, zombie, road trip…'} options={topicsOf(filters.about).map((topic) => ({ id: topic, label: capital(topic), on: filters.about.includes(topic) }))} onPick={(id) => onChange({ about: toggle(filters.about, id).slice(-MOST_TOPICS) })} />,
        },
        {
            id: 'years', label: 'Year', value: describeYears(filters.from, filters.to, filters.decades),
            render: () => (
                <React.Fragment>
                    <Choices
                        options={decades.map((decade) => ({ id: `${decade}`, label: `${decade}s`, on: decadesOf(filters).includes(decade) }))}
                        onPick={(id) => onChange(fromDecades(toggle(decadesOf(filters).map(String), id).map(Number)))}
                    />
                    <Range from={filters.from} to={filters.to} min={1880} max={year + 2} unit={''} onChange={(from, to) => onChange({ from, to, decades: [] })} />
                </React.Fragment>
            ),
        },
        {
            id: 'length', label: 'Length', value: describeLength(filters.min, filters.max),
            render: () => (
                <React.Fragment>
                    <Choices
                        options={LENGTHS.map(([min, max, label], index) => ({ id: `${index}`, label, on: filters.min === min && filters.max === max }))}
                        onPick={(id) => {
                            const [min, max] = LENGTHS[Number(id)];
                            onChange(filters.min === min && filters.max === max ? { min: null, max: null } : { min, max });
                        }}
                    />
                    <Range from={filters.min} to={filters.max} min={1} max={900} unit={'minutes'} onChange={(min, max) => onChange({ min, max })} />
                </React.Fragment>
            ),
        },
        {
            id: 'rating', label: 'Rating', value: filters.rating !== null ? `★ ${filters.rating}+` : null,
            render: () => <Choices options={RATINGS.map((rating) => ({ id: `${rating}`, label: `${rating} or more`, on: filters.rating === rating }))} onPick={(id) => onChange({ rating: filters.rating === Number(id) ? null : Number(id) })} />,
        },
        {
            id: 'people', label: 'People', wide: true,
            value: some([...filters.cast, ...filters.directors, ...filters.people].map(({ name }) => name)),
            render: () => (
                <React.Fragment>
                    <div className={styles['label']}>Who is in it</div>
                    {people('cast', 'Actor')}
                    <div className={styles['label']}>Who directed it</div>
                    {people('directors', 'Director')}
                </React.Fragment>
            ),
        },
        ...(hasKey ? [{
            id: 'studio' as const, label: 'Studio', wide: true, value: filters.studio?.name ?? null,
            render: () => <NamePicker what={'studio'} placeholder={'A24, Pixar, HBO…'} chosen={filters.studio ? [filters.studio] : []} onAdd={(studio) => onChange({ studio })} onRemove={() => onChange({ studio: null })} />,
        }] : []),
        {
            id: 'language', label: 'Language', wide: true, value: filters.language !== null ? languageName(filters.language) : null,
            render: () => <Choices search={'Find a language'} options={LANGUAGES.map(({ code, name }) => ({ id: code, label: name, on: filters.language === code }))} onPick={(id) => onChange({ language: filters.language === id ? null : id })} />,
        },
        {
            id: 'country', label: 'Country', wide: true, value: filters.country !== null ? countryName(filters.country) : null,
            render: () => <Choices search={'Find a country'} options={COUNTRIES.map(({ code, name }) => ({ id: code, label: name, on: filters.country === code }))} onPick={(id) => onChange({ country: filters.country === id ? null : id })} />,
        },
        {
            id: 'seen', label: 'Seen or not', value: filters.seen !== 'any' ? SEEN.find(({ id }) => id === filters.seen)!.label : null,
            render: () => <Choices options={SEEN.map(({ id, label }) => ({ id, label, on: filters.seen === id }))} onPick={(id) => onChange({ seen: id as Seen })} />,
        },
    ];
}, [filters, hasKey, onChange]);

export const SortDrop = ({ sort, onSort }: { sort: Sort, onSort: (sort: Sort) => void }) => (
    <Drop label={'Sort by'} value={SORTS.find(({ id }) => id === sort)!.label} icon={'sort-up-down'}>
        {(close) => (
            <Choices
                options={SORTS.map(({ id, label }) => ({ id, label, on: id === sort }))}
                onPick={(id) => {
                    close();
                    onSort(id as Sort);
                }}
            />
        )}
    </Drop>
);

type ControlsProps = Pick<Props, 'filters' | 'hasKey' | 'children' | 'onChange' | 'onClear'> & {
    count?: string,
    kinds?: boolean,
    // What the screen asks in its own way.
    leaveOut?: SectionId[],
};

const NONE: SectionId[] = [];

// Everything there is to choose, as pills with a panel each. Discover, the search and "Pick for me" share it.
export const FilterControls = ({ filters, hasKey, count = '', kinds = true, leaveOut = NONE, children, onChange, onClear }: ControlsProps) => {
    const phone = useMediaQuery(`(max-width: ${screenSizes.xsmall})`);
    const [sheet, setSheet] = useState(false);
    const sections = useSections(filters, hasKey, onChange).filter(({ id }) => !leaveOut.includes(id));
    const chips = useMemo(() => toChips(filters).filter(({ id }) => id !== 'kind'), [filters]);

    return (
        <React.Fragment>
            <div className={styles['controls']}>
                {kinds ? <div className={styles['kinds']} role={'group'} aria-label={'Movies or series'}>
                    {KINDS.map(({ id, label }) => (
                        <Button key={id} className={classNames(styles['kind'], { [styles['on']]: filters.kind === id })} role={'button'} aria-pressed={filters.kind === id} onClick={() => onChange({ kind: id })}>{label}</Button>
                    ))}
                </div> : null}
                {
                    phone ?
                        <Button className={classNames(styles['pill'], { [styles['on']]: chips.length > 0 })} role={'button'} aria-haspopup={'dialog'} aria-expanded={sheet} onClick={() => setSheet(true)}>
                            <Icon className={styles['icon']} name={'filters'} />
                            <span className={styles['text']}>{chips.length > 0 ? `Filters · ${chips.length}` : 'Filters'}</span>
                        </Button>
                        :
                        sections.map(({ id, label, value, wide, render }) => <Drop key={id} label={label} value={value} wide={wide}>{render}</Drop>)
                }
                {children}
            </div>
            {
                phone ?
                    <BottomSheet className={styles['sheet']} title={'Filters'} show={sheet} onCloseRequest={() => setSheet(false)} closeOnContentClick={false}>
                        <div className={styles['sections']}>
                            {sections.map(({ id, label, render }) => (
                                <section key={id} className={styles['section']}>
                                    <div className={styles['heading']}>{label}</div>
                                    {render(() => undefined)}
                                </section>
                            ))}
                        </div>
                        <div className={styles['foot']}>
                            {chips.length > 0 ? <Button className={styles['reset']} role={'button'} onClick={onClear}>Clear all</Button> : null}
                            <Button className={styles['done']} role={'button'} onClick={() => setSheet(false)}>{count.length > 0 ? `Show ${count}` : 'Done'}</Button>
                        </div>
                    </BottomSheet>
                    :
                    null
            }
        </React.Fragment>
    );
};

const FilterBar = memo(({ filters, hasKey, count, children, onChange, onClear }: Props) => {
    const chips = useMemo(() => toChips(filters).filter(({ id }) => id !== 'kind'), [filters]);
    const phone = useMediaQuery(`(max-width: ${screenSizes.xsmall})`);
    const end = (
        <div className={styles['end']}>
            {children}
            <SortDrop sort={filters.sort} onSort={(sort) => onChange({ sort })} />
        </div>
    );
    return (
        <div className={styles['bar']}>
            <FilterControls filters={filters} hasKey={hasKey} count={count} onChange={onChange} onClear={onClear}>
                {phone ? end : null}
            </FilterControls>
            <div className={styles['active']}>
                <div className={styles['count']} role={'status'}>{count}</div>
                {chips.map(({ id, label, without }) => (
                    <Button key={id} className={styles['chip']} role={'button'} title={`Remove: ${label}`} onClick={() => onChange(without)}>
                        {label}
                        <Icon className={styles['x']} name={'close'} />
                    </Button>
                ))}
                {chips.length > 1 ? <Button className={styles['quiet']} role={'button'} onClick={onClear}>Clear all</Button> : null}
                {phone ? null : end}
            </div>
        </div>
    );
});

FilterBar.displayName = 'FilterBar';

export default FilterBar;
