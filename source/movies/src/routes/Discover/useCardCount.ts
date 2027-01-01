import { startTransition, useEffect, useState } from 'react';

const ROW = 6;
const FIRST_SCREEN = 18;

// How many cards of a catalog are drawn. A few more each frame until the screen is full, so opening
// the page never stands still, then the rest in steps that make way for clicks and scrolling.
const useCardCount = (total: number, listKey: unknown) => {
    const [grown, setGrown] = useState({ listKey, count: ROW });
    const count = grown.listKey === listKey ? grown.count : ROW;

    useEffect(() => {
        if (count >= total) return;
        const frame = requestAnimationFrame(() => {
            if (count < FIRST_SCREEN) setGrown({ listKey, count: count + ROW });
            else startTransition(() => setGrown({ listKey, count: total }));
        });
        return () => cancelAnimationFrame(frame);
    }, [count, total, listKey]);

    return Math.min(count, total);
};

export default useCardCount;
