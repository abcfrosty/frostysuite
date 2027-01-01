import { useEffect, useRef, useState } from 'react';
import { useCore } from 'stremio/core';
import { readLibrary, setPersonId } from './library';
import type { StoredItem } from './library';

const SETTLE = 400;
const CHANGES = ['LibraryItemsPushedToStorage', 'LibraryItemsPulledFromAPI', 'LibraryPushedToStorage'];

// The library as it is on this PC. While Home is in the background a change is only noted, and read
// when somebody comes back.
const useLibrary = (person: string | null, active: boolean): StoredItem[] => {
    const core = useCore();
    const [library, setLibrary] = useState(() => {
        setPersonId(person);
        return { person, items: readLibrary() };
    });
    const changed = useRef(false);

    useEffect(() => {
        let timeout = 0;
        const read = () => {
            changed.current = false;
            setPersonId(person);
            setLibrary({ person, items: readLibrary() });
        };
        const onEvent = (name: string) => {
            if (!CHANGES.includes(name)) return;
            changed.current = true;
            window.clearTimeout(timeout);
            if (active) timeout = window.setTimeout(read, SETTLE);
        };
        if (active && (changed.current || library.person !== person)) read();
        core.on('event', onEvent);
        return () => {
            window.clearTimeout(timeout);
            core.off('event', onEvent);
        };
    }, [core, active, person, library.person]);

    return library.items;
};

export default useLibrary;
