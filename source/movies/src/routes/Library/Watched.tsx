import React, { useMemo } from 'react';
import classNames from 'classnames';
import { useNavigate, useParams } from 'react-router';
import { useSearchParams } from 'react-router-dom';
import { useNotifications, useProfile, useTranslate, withCoreSuspender } from 'stremio/common';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { Chips, LibItem, MainNavBars, MultiselectMenu } from 'stremio/components';
import useGradualCount from 'stremio/components/MetaItem/useGradualCount';
import Empty from 'stremio/glass/Empty';
import useStoredLibrary from 'stremio/glass/home/useLibrary';
import { formatWatched, getWatched, hrefOf } from 'stremio/glass/watched';
import Tabs from './Tabs';
import styles from './styles.less';

const ALL = 'all';
const KINDS = ['movie', 'series', 'tv', 'channel', 'other'];
const SORTS = [
    { value: 'recent', label: 'Last watched' },
    { value: 'name', label: 'A to Z' },
];

const Watched = () => {
    const params = useParams();
    const [query] = useSearchParams();
    const navigate = useNavigate();
    const translate = useTranslate();
    const notifications = useNotifications();
    const person = useProfile().auth?.user?._id ?? null;
    const library = useStoredLibrary(person, useRouteActive());
    const watched = useMemo(() => getWatched(library), [library]);

    const kinds = useMemo(() => {
        const found = [...new Set(watched.map(({ type }) => type))];
        const place = (type: string) => KINDS.includes(type) ? KINDS.indexOf(type) : KINDS.length;
        return found.sort((a, b) => place(a) - place(b));
    }, [watched]);
    // The kind of the watchlist may not be among what was watched.
    const kind = params.type && kinds.includes(params.type) ? params.type : ALL;
    const sort = query.get('sort') === 'name' ? 'name' : 'recent';

    const shown = useMemo(() => {
        const some = kind === ALL ? watched : watched.filter(({ type }) => type === kind);
        return sort === 'name' ? [...some].sort((a, b) => a.name.localeCompare(b.name)) : some;
    }, [watched, kind, sort]);
    const count = useGradualCount(shown.length, `${kind} ${sort}`);

    const go = (kind: string, sort: string) => navigate(`/library${kind === ALL ? '' : `/${encodeURIComponent(kind)}`}?show=watched${sort === 'name' ? '&sort=name' : ''}`, { replace: true });
    const labelOf = (type: string) => KINDS.includes(type) ? translate.string(`TYPE_${type}_PL`) : translate.stringWithPrefix(type, 'TYPE_');

    return (
        <MainNavBars className={styles['library-container']} route={'library'}>
            <div className={styles['library-content']}>
                <div className={styles['selectable-inputs-container']}>
                    <Tabs selected={'watched'} type={params.type} />
                    {
                        kinds.length > 1 ?
                            <div className={styles['type-chips']}>
                                <Chips
                                    type={'chip'}
                                    options={[{ value: ALL, label: translate.string('TYPE_ALL') }, ...kinds.map((type) => ({ value: type, label: labelOf(type) }))]}
                                    selected={[kind]}
                                    onSelect={(value: string) => go(value, sort)}
                                />
                            </div>
                            :
                            null
                    }
                    {
                        watched.length > 1 ?
                            <MultiselectMenu className={styles['sort-select']} options={SORTS} value={sort} onSelect={(value: string) => go(kind, value)} />
                            :
                            null
                    }
                </div>
                {
                    shown.length === 0 ?
                        <Empty icon={'eye'} title={'Nothing watched yet'} text={'What you watch to the end comes here by itself.'} />
                        :
                        <div key={`${kind} ${sort}`} className={classNames(styles['meta-items-container'], 'animation-fade-in')}>
                            {shown.slice(0, count).map((item) => (
                                <LibItem
                                    key={item._id}
                                    _id={item._id}
                                    className={styles['meta-item']}
                                    type={item.type}
                                    name={item.name}
                                    poster={item.poster}
                                    posterShape={item.posterShape}
                                    caption={formatWatched(item.state.lastWatched)}
                                    deepLinks={{ metaDetailsVideos: hrefOf(item) }}
                                    notifications={notifications}
                                    watched={true}
                                    watchedBadge={false}
                                />
                            ))}
                        </div>
                }
            </div>
        </MainNavBars>
    );
};

const WatchedFallback = () => <MainNavBars className={styles['library-container']} route={'library'} />;

export default withCoreSuspender(Watched, WatchedFallback);
