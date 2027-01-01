import { useEffect, useMemo, useRef, useState } from 'react';
import useProfile from 'stremio/common/useProfile';
import useSearch from 'stremio/routes/Search/useSearch';

type Item = MetaItemPreviewCatalogsWithExtra;

// Every catalog is one request per search.
const MAX_CATALOGS = 8;

// After this long nobody waits for an add-on any more; what it finds is still shown when it comes.
const LATE_MS = 4000;

const isLoading = ({ content }: CatalogWithExtra) => content === null || content.type === 'Loading';

// What the add-ons somebody installed find. The ones that come with Stremio are left out: movies and
// series are found by the app itself, and nobody asked for YouTube channels or public domain films.
const useAddonResults = (query: string) => {
    const { addons } = useProfile() as Profile;
    const params = useMemo(() => new URLSearchParams(query.length > 0 ? { search: query } : {}), [query]);
    const [search, loadRange] = useSearch(params);
    const lastRef = useRef<Item[]>([]);
    const own = useMemo(() => new Set((addons as Addon[] ?? []).filter(({ flags }) => !flags?.official && !flags?.protected).map(({ manifest }) => manifest.id)), [addons]);

    // Core answers for one query at a time and names it, so an answer to older text is recognised and skipped.
    const answered = search.selected?.extra.find(([name]) => name === 'search')?.[1] ?? '';
    const current = query.length > 0 && answered === query;
    const wanted = current ? (search.catalogs ?? []).map(({ addon }, index) => own.has(addon.manifest.id) ? index : -1).filter((index) => index !== -1).slice(0, MAX_CATALOGS).join() : '';

    useEffect(() => {
        if (wanted.length > 0) wanted.split(',').map(Number).forEach((index) => loadRange({ start: index, end: index }));
    }, [query, wanted, loadRange]);

    const [late, setLate] = useState(false);
    useEffect(() => {
        setLate(false);
        const timeout = setTimeout(() => setLate(true), LATE_MS);
        return () => clearTimeout(timeout);
    }, [query]);

    const results = useMemo(() => {
        if (query.length === 0 || own.size === 0) {
            lastRef.current = [];
            return { items: lastRef.current, loading: false };
        }
        const catalogs = wanted.length > 0 ? wanted.split(',').map((index) => search.catalogs![Number(index)]).filter(Boolean) : [];
        const items = catalogs.flatMap(({ content }) => content?.type === 'Ready' ? content.content : []);
        const loading = !current || catalogs.some(isLoading);
        // Until the new answer is there the previous one stays, so nothing blinks while typing.
        if (items.length > 0 || !loading) lastRef.current = [...new Map(items.map((item) => [item.id, item])).values()];
        return { items: lastRef.current, loading };
    }, [query, own, current, wanted, search.catalogs]);
    return { ...results, late };
};

export default useAddonResults;
