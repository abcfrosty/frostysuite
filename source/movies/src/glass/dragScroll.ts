// Hold the mouse on a row that goes on sideways and slide it, like on a phone. One pair of hands for every
// such row of the app: nothing has to be added to a row for it. Fingers do this by themselves already.

// Less than this is a click with a shaky hand.
const SLIP = 6;
// Only the last moment counts for how fast it was let go.
const RECENT = 80;
// What is left of the speed after one millisecond, and when it stands still (pixels for each millisecond).
const SLOWER = 0.996;
const STILL = 0.02;

const OWN_DRAG = 'input, textarea, select, [contenteditable="true"], [draggable="true"], [role="slider"], [data-own-drag]';

const rowAt = (target: Element | null): HTMLElement | null => {
    for (let element = target; element !== null && element !== document.documentElement; element = element.parentElement) {
        if (!(element instanceof HTMLElement) || element.scrollWidth <= element.clientWidth + 1) continue;
        if (['auto', 'scroll'].includes(getComputedStyle(element).overflowX)) return element;
    }
    return null;
};

const startDragScroll = () => {
    let held: { row: HTMLElement, x: number, y: number, left: number, zoom: number, moving: boolean, trail: { at: number, x: number }[] } | null = null;
    let gliding: (() => void) | null = null;

    const settle = (row: HTMLElement) => {
        row.style.removeProperty('scroll-snap-type');
        row.style.removeProperty('scroll-behavior');
    };

    const glide = (row: HTMLElement, speed: number) => {
        let [last, left] = [performance.now(), row.scrollLeft];
        let frame = 0;
        const stop = () => {
            cancelAnimationFrame(frame);
            gliding = null;
            settle(row);
        };
        const step = (now: number) => {
            const passed = Math.min(now - last, 50);
            last = now;
            left += speed * passed;
            speed *= Math.pow(SLOWER, passed);
            row.scrollLeft = left;
            // At either end it stops by itself.
            if (Math.abs(speed) < STILL || Math.abs(row.scrollLeft - left) > 2) stop();
            else frame = requestAnimationFrame(step);
        };
        gliding = stop;
        frame = requestAnimationFrame(step);
    };

    const onPointerDown = (event: PointerEvent) => {
        gliding?.();
        held = null;
        if (event.pointerType !== 'mouse' || event.button !== 0 || !(event.target instanceof Element) || event.target.closest(OWN_DRAG)) return;
        const row = rowAt(event.target);
        if (row === null) return;
        const box = row.getBoundingClientRect();
        // The scrollbar of a row is moved as always.
        if (event.clientY > box.top + (row.clientTop + row.clientHeight) * (box.height / row.offsetHeight)) return;
        held = { row, x: event.clientX, y: event.clientY, left: row.scrollLeft, zoom: box.width / row.offsetWidth || 1, moving: false, trail: [] };
    };

    const end = () => {
        if (held === null) return;
        const { row, moving, zoom, trail } = held;
        held = null;
        if (!moving) return;
        document.documentElement.classList.remove('drag-scrolling');
        // What lies under the mouse now must not open.
        const swallow = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
        const now = performance.now();
        const recent = trail.filter(({ at }) => now - at < RECENT);
        const first = recent[0];
        const speed = first ? (first.x - trail[trail.length - 1].x) / zoom / Math.max(now - first.at, 8) : 0;
        if (Math.abs(speed) > STILL && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) glide(row, speed);
        else settle(row);
    };

    const onPointerMove = (event: PointerEvent) => {
        if (held === null) return;
        // Let go outside of the window.
        if (event.buttons % 2 === 0) {
            end();
            return;
        }
        const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
        if (!held.moving) {
            if (Math.hypot(dx, dy) < SLIP) return;
            if (Math.abs(dy) > Math.abs(dx)) {
                held = null;
                return;
            }
            held.moving = true;
            held.row.style.setProperty('scroll-snap-type', 'none');
            held.row.style.setProperty('scroll-behavior', 'auto');
            document.documentElement.classList.add('drag-scrolling');
            window.getSelection()?.removeAllRanges();
        }
        held.trail = [...held.trail.slice(-20), { at: performance.now(), x: event.clientX }];
        held.row.scrollLeft = held.left - dx / held.zoom;
        event.preventDefault();
    };

    window.addEventListener('pointerdown', onPointerDown, { capture: true });
    window.addEventListener('pointermove', onPointerMove, { capture: true });
    window.addEventListener('pointerup', end, { capture: true });
    window.addEventListener('pointercancel', end, { capture: true });
    window.addEventListener('blur', end);
    window.addEventListener('wheel', () => gliding?.(), { capture: true, passive: true });
};

export default startDragScroll;
