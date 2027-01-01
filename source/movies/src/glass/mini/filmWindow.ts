import { useEffect, useSyncExternalStore } from 'react';
import { COMPANION_URL } from '../companion';
import openSocket, { LinkSocket } from '../link/socket';

// In the Windows app the film lies behind the page, in the player's own window. The companion moves it into a
// corner, or makes the whole window small and keeps it on top. Both end by themselves when this connection does.

export type Box = { x: number, y: number, width: number, height: number };
type FilmWindow = {
    // The companion is there and can do it.
    ready: boolean,
    pinned: boolean,
};

let filmWindow: FilmWindow = { ready: false, pinned: false };
let socket: LinkSocket | null = null;
let picture: Box | null = null;
const listeners = new Set<() => void>();

const update = (changes: Partial<FilmWindow>) => {
    filmWindow = { ...filmWindow, ...changes };
    listeners.forEach((listener) => listener());
};

const open = () => {
    socket = openSocket(`${COMPANION_URL.replace('http', 'ws')}/mini/hold`, {
        // Said every time, also when it is the whole window. The companion keeps the corner of the film before, which
        // hung up without a word about it, and one that was away missed what changed meanwhile.
        onOpen: () => socket?.send({ do: 'picture', place: picture }),
        onMessage: ({ pinned }) => update({ ready: true, pinned }),
        onLost: () => update({ ready: false }),
    });
};

const close = () => {
    if (filmWindow.pinned) socket?.send({ do: 'back', quiet: true });
    socket?.close();
    socket = null;
    update({ ready: false, pinned: false });
};

// In pixels of the window, null for all of it.
const setPicture = (box: Box | null) => {
    if (box?.x === picture?.x && box?.y === picture?.y && box?.width === picture?.width && box?.height === picture?.height) return;
    picture = box;
    socket?.send({ do: 'picture', place: box });
};

const pin = (ratio: number) => socket?.send({ do: 'pin', ratio });
// False when the companion is away. It puts the window back as soon as it is started again.
const unpin = () => socket?.send({ do: 'back' }) === true;
const isPinned = () => filmWindow.pinned;
// The window follows the mouse until its button is let go: as a whole, or only the side x, y (-1, 0 or 1).
const grab = (x = 0, y = 0) => socket?.send({ do: 'grab', x, y });

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const useFilmWindow = (native: boolean) => {
    useEffect(() => {
        if (!native) return;
        open();
        return close;
    }, [native]);
    return useSyncExternalStore(subscribe, () => filmWindow);
};

export { grab, isPinned, pin, setPicture, unpin };
export default useFilmWindow;
