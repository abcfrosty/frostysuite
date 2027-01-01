// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const BATCH_SIZE = 20;

type Props = {
    itemCount: number,
    catalogIndex?: number,
    hasMore?: boolean,
    loadingMore?: boolean,
    onLoadNextPage?: (index: number) => void,
};

const useHorizontalRow = ({ itemCount, catalogIndex, hasMore, loadingMore, onLoadNextPage }: Props) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const lastRequestedCountRef = useRef<number | null>(null);
    const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const canLoad = !!hasMore && !loadingMore && typeof onLoadNextPage === 'function' && typeof catalogIndex === 'number';

    useLayoutEffect(() => {
        lastRequestedCountRef.current = null;
    }, [itemCount, catalogIndex]);

    const loadMore = useCallback(() => {
        if (visibleCount < itemCount) {
            setVisibleCount(Math.min(visibleCount + BATCH_SIZE, itemCount));
        } else if (canLoad && lastRequestedCountRef.current !== itemCount) {
            lastRequestedCountRef.current = itemCount;
            onLoadNextPage(catalogIndex);
        }
    }, [visibleCount, itemCount, canLoad, onLoadNextPage, catalogIndex]);

    const shownCount = Math.min(visibleCount, itemCount);

    // The browser reports which end is in view, so nothing has to be measured while the row scrolls.
    useEffect(() => {
        const container = containerRef.current;
        if (!container || shownCount === 0) return;

        const [first, last] = [container.children[0], container.children[shownCount - 1]];
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(({ target, intersectionRatio, boundingClientRect }) => {
                // The whole screen is hidden, the row itself did not move.
                if (boundingClientRect.width === 0) return;
                const hidden = intersectionRatio < 0.95;
                if (target === first) setCanScrollLeft(hidden);
                if (target === last) setCanScrollRight(hidden);
            });
        }, { root: container, threshold: [0, 0.95] });
        observer.observe(first);
        observer.observe(last);
        return () => observer.disconnect();
    }, [shownCount]);

    useEffect(() => {
        const container = containerRef.current;
        if (!canScrollLeft || !container || shownCount === 0) return;

        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) loadMore();
        }, { root: container, rootMargin: '0px 125% 0px 0px' });
        observer.observe(container.children[shownCount - 1]);
        return () => observer.disconnect();
    }, [canScrollLeft, shownCount, loadMore]);

    // A page too short to scroll: load the next one once the row is on screen.
    useEffect(() => {
        const container = containerRef.current;
        if (!container || shownCount === 0 || !canLoad || canScrollRight) return;

        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)
                && container.clientWidth > 0
                && container.scrollWidth <= container.clientWidth + 1) {
                loadMore();
            }
        });
        observer.observe(container);
        return () => observer.disconnect();
    }, [shownCount, canLoad, canScrollRight, loadMore]);

    const scroll = (direction: -1 | 1) => {
        const container = containerRef.current;
        if (!container) return;
        if (direction === 1 && container.scrollWidth - container.scrollLeft - container.clientWidth <= 1) {
            loadMore();
            return;
        }
        container.scrollBy({
            left: direction * container.clientWidth * 0.8,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
    };

    return { containerRef, visibleCount, canScrollLeft, canScrollRight: canScrollRight || canLoad, scroll };
};

export default useHorizontalRow;
