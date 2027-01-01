type Catalog = AddonManifestCatalog & { extra?: { name: string, isRequired?: boolean, options?: string[] }[], extraRequired?: string[] };
export type AddonCatalog = { href: string, name: string, type: string, addon: string, id: string, transportUrl: string };

// The lists of add-ons somebody installed. The ones that come with Stremio are not worth a place:
// Cinemeta is what the Discover page is made of, the others are YouTube channels and public domain films.
export const getAddonCatalogs = (addons: Addon[] | null | undefined): AddonCatalog[] => (addons ?? [])
    .filter(({ flags }) => !flags?.official && !flags?.protected)
    .flatMap(({ manifest, transportUrl }) => ((manifest.catalogs ?? []) as Catalog[])
        // A list that only answers to a search can't be opened by itself.
        .filter(({ extra, extraRequired }) => !(extra ?? []).some(({ name, isRequired }) => isRequired && name === 'search') && !(extraRequired ?? []).includes('search'))
        .map((catalog) => {
            const needed = (catalog.extra ?? []).filter(({ isRequired, options }) => isRequired && options?.length);
            const search = new URLSearchParams(needed.map(({ name, options }) => [name, options![0]])).toString();
            return {
                href: `#/discover/${[transportUrl, catalog.type, catalog.id].map(encodeURIComponent).join('/')}${search ? `?${search}` : ''}`,
                name: catalog.name ?? catalog.id,
                type: catalog.type,
                addon: manifest.name,
                id: catalog.id,
                transportUrl,
            };
        }));
