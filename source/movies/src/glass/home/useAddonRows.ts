import { useEffect, useMemo } from 'react';
import useTranslate from 'stremio/common/useTranslate';
import type { AddonRow } from './useHomeRows';

type Options = {
    catalogs: CatalogsWithExtra['catalogs'],
    addons: Addon[],
    shown: string[],
    active: boolean,
    loadRange: (range: { start: number, end: number }) => void,
};

type Catalog = CatalogWithExtra & { addon: { transportUrl?: string } };

// The rows of add-ons somebody installed themselves. The ones that come with Stremio, like the
// public domain films and the YouTube channels, have no place on Home. Only rows that are switched
// on are ever loaded.
const useAddonRows = ({ catalogs, addons, shown, active, loadRange }: Options): AddonRow[] => {
    const { catalogTitle } = useTranslate();

    const rows = useMemo(() => {
        const own = new Map(addons.filter(({ flags }) => !flags?.official && !flags?.protected).map((addon) => [addon.manifest.id, addon]));
        return ((catalogs ?? []) as Catalog[]).flatMap((catalog, index) => {
            const addon = own.get(catalog.addon.manifest.id);
            return addon ? [{
                // Not the address of the add-on: that can hold a private key, and this is stored with the preferences.
                id: `addon:${addon.manifest.id}/${catalog.type}/${catalog.id}`,
                name: catalogTitle(catalog, true) || catalog.name || addon.manifest.name,
                note: `From the add-on ${addon.manifest.name}`,
                addon: true,
                index,
            }] : [];
        });
    }, [catalogs, addons, catalogTitle]);

    const wanted = rows.filter(({ id }) => shown.includes(id)).map(({ index }) => index).join();
    useEffect(() => {
        if (!active || wanted.length === 0) return;
        wanted.split(',').map(Number).forEach((index) => loadRange({ start: index, end: index }));
    }, [active, wanted, loadRange]);

    return rows;
};

export default useAddonRows;
