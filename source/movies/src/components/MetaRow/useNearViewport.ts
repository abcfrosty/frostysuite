import { RefObject, useEffect, useState } from 'react';
import getScrollParent from 'stremio/common/getScrollParent';

// Rows get their cards one screen before they come into view, and keep them from then on.
const useNearViewport = (ref: RefObject<HTMLElement>, eager: boolean) => {
    const [near, setNear] = useState(eager);

    useEffect(() => {
        const element = ref.current;
        if (near || !element) return;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) setNear(true);
        }, { root: getScrollParent(element), rootMargin: '100% 0px' });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref, near]);

    return near;
};

export default useNearViewport;
