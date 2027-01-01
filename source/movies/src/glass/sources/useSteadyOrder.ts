import { useCallback, useMemo, useRef, useState } from 'react';
import type { FocusEvent, PointerEvent } from 'react';
import type { Source } from './organize';
import keepOrder from './keepOrder';

// 'hover' ends when the mouse leaves. Whoever scrolled or touched the list keeps their place in it.
type Hold = 'hover' | 'used' | null;

// Holds the order of the list while someone uses it. Until then it sorts itself as results come in.
const useSteadyOrder = (ranked: Source[], resetKey: string) => {
    const [hold, setHold] = useState<{ key: string, by: Hold }>({ key: resetKey, by: null });
    const held = hold.key === resetKey && hold.by !== null;
    const shown = useRef<{ key: string, ids: string[] }>({ key: resetKey, ids: [] });

    const sources = useMemo(() => {
        return held && shown.current.key === resetKey ? keepOrder(shown.current.ids, ranked) : ranked;
    }, [held, ranked, resetKey]);
    shown.current = { key: resetKey, ids: sources.map(({ id }) => id) };

    const change = useCallback((next: (by: Hold) => Hold) => {
        setHold((hold) => {
            const by = hold.key === resetKey ? hold.by : null;
            return hold.key === resetKey && next(by) === by ? hold : { key: resetKey, by: next(by) };
        });
    }, [resetKey]);

    const release = useCallback(() => change(() => null), [change]);
    const listProps = useMemo(() => {
        const use = () => change(() => 'used');
        const hover = () => change((by) => by ?? 'hover');
        const leave = () => change((by) => by === 'hover' ? null : by);
        return {
            // The browser also reports a mouse that rests where the list appears. Only a move means someone is choosing.
            onPointerMove: (event: PointerEvent) => event.pointerType === 'mouse' && (event.movementX !== 0 || event.movementY !== 0) && hover(),
            onPointerLeave: (event: PointerEvent) => event.pointerType === 'mouse' && leave(),
            onPointerDown: use,
            onWheel: use,
            onFocus: (event: FocusEvent) => event.target.matches(':focus-visible') && hover(),
            onBlur: (event: FocusEvent) => !event.currentTarget.contains(event.relatedTarget as Node | null) && leave(),
        };
    }, [change]);

    return { sources, release, listProps, outdated: held && sources[0] !== ranked[0] };
};

export default useSteadyOrder;
