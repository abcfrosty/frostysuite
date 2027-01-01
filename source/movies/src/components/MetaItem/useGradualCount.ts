import { startTransition, useEffect, useState } from 'react';

const FIRST_SCREEN = 32;

// A page of a hundred cards in one go freezes the screen. The first screenful comes at once,
// the rest in small steps that make way for clicks and scrolling.
const useGradualCount = (total: number, listKey: unknown) => {
    const [grown, setGrown] = useState({ listKey, count: FIRST_SCREEN });
    const count = grown.listKey === listKey ? grown.count : FIRST_SCREEN;

    useEffect(() => {
        if (count >= total) return;
        startTransition(() => setGrown({ listKey, count: total }));
    }, [count, total, listKey]);

    return Math.min(count, total);
};

export default useGradualCount;
