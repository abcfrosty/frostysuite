import { useMemo } from 'react';
import type { HomePrefs } from '../prefs';
import { getStarted } from './library';
import type { StoredItem } from './library';
import type { HomeTitle, Lists } from './kept';
import { ROWS, isRowOn, sortRows, withoutRepeats } from './rows';
import type { RowEntry } from './rows';
import { toCard, toSpotlight } from './cards';
import usePicks from './usePicks';
import useLetterboxd, { findFilm } from '../letterboxd/store';
import useSaved from './useSaved';

type Item = { id?: string, _id?: string, posterShape?: string | null, poster?: string | null };

type HomeRow = {
    // Rows of one kind can come more than once, like two times "Because you watched".
    key: string,
    id: string,
    title: string,
    items: Item[],
    pending: boolean,
    // Where a row of an add-on is in the core's list.
    index?: number,
};

type AddonRow = RowEntry & { index: number };

type Options = {
    person: string | null,
    library: StoredItem[],
    active: boolean,
    online: boolean,
    prefs: HomePrefs,
    spotlight: boolean,
    // The rows whose content comes from the core: what was started, new episodes, downloads, live TV.
    own: Record<string, Item[]>,
    addonRows: AddonRow[],
};

const SPOTLIGHT = 6;
const GOOD = 6.8;

const pickSpotlight = ({ week = [], rated = [], because = [], watchlist = [] }: Partial<Lists>, known: Set<string>) => {
    const good = (titles: HomeTitle[]) => titles.filter(({ id, rating, overview, background }) => (
        !known.has(id) && (rating ?? 0) >= GOOD && overview && background
    ));
    const sources = [good(week), good(watchlist), good(rated), good(because[0]?.items ?? [])];
    const picks = new Map<string, HomeTitle>();
    for (let round = 0; round < SPOTLIGHT && picks.size < SPOTLIGHT; round++) {
        sources.forEach((source) => {
            const next = source.find(({ id }) => !picks.has(id));
            if (next && picks.size < SPOTLIGHT) picks.set(next.id, next);
        });
    }
    return [...picks.values()];
};

const useHomeRows = ({ person, library, active, online, prefs, spotlight, own, addonRows }: Options) => {
    const { lists: picks, pending } = usePicks(person, library, active, online);
    const kept = useSaved(person, library, active);
    const lists = useMemo(() => kept.length > 0 ? { ...picks, watchlist: [...kept, ...picks.watchlist ?? []] } : picks, [picks, kept]);

    const known = useMemo(() => {
        const { ids } = getStarted(library);
        return new Set([...ids, ...Object.values(own).flat().map((item) => item._id ?? item.id ?? '')]);
    }, [library, own]);
    const saved = useMemo(() => new Set(library.filter(({ removed, temp }) => !removed && !temp).map(({ _id }) => _id)), [library]);

    // The picks were chosen before the newest entry in the diary came in.
    const { films } = useLetterboxd();
    const seen = useMemo(() => {
        const titles = films.length > 0 ? [...lists.week ?? [], ...lists.rated ?? [], ...lists.short ?? [], ...lists.watchlist ?? [], ...(lists.because ?? []).flatMap(({ items }) => items)] : [];
        return new Set([...known, ...titles.filter(({ type, name, year }) => type === 'movie' && findFilm(name, year)?.watched).map(({ id }) => id)]);
    }, [known, films, lists]);

    // Two lists that show the same would fight over a title, so the Spotlight waits for the first ones.
    const featured = useMemo(() => {
        if (!spotlight || pending.has('week') || pending.has('rated')) return [];
        return pickSpotlight(lists, seen);
    }, [spotlight, lists, pending, seen]);

    const entries = useMemo(() => sortRows([...ROWS.map((row) => ({ ...row, addon: false })), ...addonRows], prefs.order), [prefs.order, addonRows]);

    const rows = useMemo(() => {
        const found = entries.filter((entry) => isRowOn(entry, prefs)).flatMap(({ id, name }): (HomeRow & { titles?: HomeTitle[] })[] => {
            const row = { key: id, id, title: name, items: [], pending: false };
            const index = addonRows.find((addon) => addon.id === id)?.index;
            if (index !== undefined) return [{ ...row, index }];
            if (own[id]) return [{ ...row, items: own[id] }];
            if (id === 'because') {
                return lists.because || !pending.has('because') ?
                    (lists.because ?? []).map((because) => ({ ...row, key: `because:${because.id}`, title: `Because you watched ${because.name}`, titles: because.items }))
                    :
                    [{ ...row, pending: true }];
            }
            const list = lists[id as keyof Lists] as HomeTitle[] | undefined;
            return [{ ...row, titles: list, pending: list === undefined && pending.has(id as keyof Lists) }];
        });
        const unique = withoutRepeats(found.map(({ titles }) => titles ?? []), [...seen, ...featured.map(({ id }) => id)]);
        return found
            .map(({ titles, ...row }, index): HomeRow => titles ?
                { ...row, items: unique[index].map((title) => toCard(title, row.id === 'week' ? 'type' : row.id === 'short' ? 'length' : 'genre')) }
                :
                row
            )
            .filter(({ items, pending, index }) => items.length > 0 || pending || index !== undefined);
    }, [entries, prefs, own, addonRows, lists, pending, seen, featured]);

    const spotlightItems = useMemo(() => featured.map((title) => toSpotlight(title, saved.has(title.id))), [featured, saved]);

    return { rows, entries, spotlightItems, spotlightPending: spotlight && (pending.has('week') || pending.has('rated')) };
};

export type { AddonRow, HomeRow };
export default useHomeRows;
