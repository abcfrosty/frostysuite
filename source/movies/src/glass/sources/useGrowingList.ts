import { useCallback, useRef, useState } from 'react';
import getScrollParent from 'stremio/common/getScrollParent';

const STEP = 16;

// Renders a long list bit by bit: the element that gets endRef asks for more shortly before it comes into view.
const useGrowingList = (total: number, resetKey: string, atLeast = STEP) => {
    const [state, setState] = useState({ key: resetKey, count: atLeast });
    const count = Math.max(state.key === resetKey ? state.count : STEP, atLeast);
    const observer = useRef<IntersectionObserver | null>(null);

    // Changes with the count, so the end is looked at again when it is still in view after growing.
    const endRef = useCallback((element: HTMLElement | null) => {
        observer.current?.disconnect();
        observer.current = null;
        if (element !== null) {
            observer.current = new IntersectionObserver((entries) => {
                if (entries.some(({ isIntersecting }) => isIntersecting)) {
                    setState({ key: resetKey, count: count + STEP });
                }
            }, { root: getScrollParent(element), rootMargin: '500px 0px' });
            observer.current.observe(element);
        }
    }, [count, resetKey]);

    return { count, endRef: count < total ? endRef : null };
};

export default useGrowingList;
