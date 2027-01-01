import { useEffect, useMemo, useRef, useState } from 'react';
import { isStarted } from './library';
import type { StoredItem } from './library';
import type { HomeTitle } from './kept';

// The library is read again right after somebody comes back to Home. That still counts as arriving.
const ARRIVING = 1500;
const LEFT = 1000;

const toTitle = ({ _id, type, name, poster }: StoredItem): HomeTitle => ({
    id: _id,
    type: type as HomeTitle['type'],
    name,
    year: null,
    poster: poster ?? null,
    rating: null,
    runtime: null,
    genres: [],
});

export const getSaved = (library: StoredItem[]): HomeTitle[] => library
    .filter((item) => !item.removed && !item.temp && ['movie', 'series'].includes(item.type) && !isStarted(item))
    .sort((a, b) => (b._ctime ?? '').localeCompare(a._ctime ?? ''))
    .map(toTitle);

// What somebody put in the library and did not start yet. A title kept with a middle click on Home
// moves to this row on the next visit, so it doesn't vanish from under the mouse.
const useSaved = (person: string | null, library: StoredItem[], active: boolean): HomeTitle[] => {
    const [shown, setShown] = useState({ person, library });
    const arrived = useRef(0);

    useEffect(() => {
        if (active) arrived.current = performance.now();
    }, [active]);

    useEffect(() => {
        const update = () => setShown({ person, library });
        if (shown.person !== person || (active && performance.now() - arrived.current < ARRIVING)) {
            update();
        } else if (!active) {
            // The screen that opens instead goes first.
            const timeout = window.setTimeout(update, LEFT);
            return () => window.clearTimeout(timeout);
        }
    }, [person, library, active, shown.person]);

    return useMemo(() => getSaved(shown.library), [shown.library]);
};

export default useSaved;
