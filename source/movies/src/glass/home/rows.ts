import type { HomePrefs } from '../prefs';

// The rows Home knows, in the order they come without any changes.
export const ROWS = [
    { id: 'continue', name: 'Continue watching', note: 'What you started. One click plays on.' },
    { id: 'episodes', name: 'New episodes', note: 'Of the shows you follow' },
    { id: 'downloads', name: 'Downloads', note: 'Only while you are offline' },
    { id: 'live', name: 'Live TV', note: 'Channels you watched' },
    { id: 'watchlist', name: 'Your watchlist', note: 'What you kept for later, here and on Letterboxd' },
    { id: 'because', name: 'Because you watched', note: 'Picked from the last things you watched' },
    { id: 'week', name: 'Big this week', note: 'Movies and shows many people watch' },
    { id: 'rated', name: 'Highly rated, not seen yet', note: 'Another mix every day' },
    { id: 'short', name: 'Short films for a late evening', note: '95 minutes or less' },
] as const;

export type RowId = typeof ROWS[number]['id'];

// `addon` marks a row of an add-on. Those stay off until somebody switches them on.
export type RowEntry = { id: string, name: string, note: string, addon: boolean };

export const isRowOn = ({ id, addon }: RowEntry, { hidden, shown }: HomePrefs) => addon ? shown.includes(id) : !hidden.includes(id);

// Rows that came after somebody made their own order go where they would be without one.
export const sortRows = (rows: RowEntry[], order: string[]): RowEntry[] => {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const sorted = order.map((id) => byId.get(id)).filter((row) => row !== undefined);
    rows.forEach((row, index) => {
        if (sorted.includes(row)) return;
        const before = rows.slice(0, index).reverse().find((other) => sorted.includes(other));
        sorted.splice(before ? sorted.indexOf(before) + 1 : 0, 0, row);
    });
    return sorted;
};

type Item = { id: string };

// A title is shown once on the whole page: the first row that has it keeps it.
export const withoutRepeats = <T extends Item>(lists: T[][], taken: Iterable<string>): T[][] => {
    const used = new Set(taken);
    return lists.map((list) => list.filter(({ id }) => {
        if (used.has(id)) return false;
        used.add(id);
        return true;
    }));
};
