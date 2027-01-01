// Core saves every search it runs, so typing "dune" also leaves "du" and "dun" behind.
// Keep the longest of each such chain.
export const getRecentSearches = (history: SearchHistory | null | undefined, max: number) => {
    const queries: string[] = [];
    (history ?? []).forEach(({ query }) => {
        const last = queries[queries.length - 1];
        if (last === undefined || !(last.startsWith(query) || query.startsWith(last))) {
            queries.push(query);
        } else if (query.length > last.length) {
            queries[queries.length - 1] = query;
        }
    });
    return Array.from(new Set(queries)).slice(0, max);
};
