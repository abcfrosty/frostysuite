import { getPlayerSession } from 'stremio/glass/player/session';
import styles from './LinkLayer.less';

// Where people point at the picture. Places are 0 to 1 across and down the picture itself, because everybody's
// window has another shape. Drawn without React: many small moves a second would redraw everything.

export type Point = { id: number, name: string, color: string, x: number, y: number };

type Sender = { point: (place: { x: number, y: number }) => void, away: () => void };
type Shown = Point & { element: HTMLElement, timer: ReturnType<typeof setTimeout> };

// About 15 a second.
const GAP = 66;
const STILL = 3000;
const FADE = 300;

// The part of the page the picture really covers, without the black bars around it.
const getPicture = () => {
    if (getPlayerSession() === null) return null;
    let best: { video: HTMLVideoElement, box: DOMRect } | null = null;
    for (const video of document.querySelectorAll('video')) {
        const box = video.getBoundingClientRect();
        if (video.videoWidth > 0 && box.width > 0 && (best === null || box.width * box.height > best.box.width * best.box.height)) best = { video, box };
    }
    if (best === null) return null;

    const { video, box } = best;
    const fit = getComputedStyle(video).objectFit;
    if (fit === 'fill') return { left: box.left, top: box.top, width: box.width, height: box.height };
    const [across, down] = [box.width / video.videoWidth, box.height / video.videoHeight];
    const scale = fit === 'cover' ? Math.max(across, down) : Math.min(across, down);
    const [width, height] = [video.videoWidth * scale, video.videoHeight * scale];
    return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
};

let place: HTMLElement | null = null;
const shown = new Map<number, Shown>();

const put = ({ element, x, y }: Shown, smooth: boolean) => {
    const picture = getPicture();
    element.hidden = picture === null;
    if (picture === null) return;
    element.style.transition = smooth ? '' : 'none';
    element.style.transform = `translate3d(${picture.left + x * picture.width}px, ${picture.top + y * picture.height}px, 0)`;
};

const putAll = () => shown.forEach((pointer) => put(pointer, false));

const removePointer = (id: number) => {
    const pointer = shown.get(id);
    if (pointer === undefined) return;
    clearTimeout(pointer.timer);
    shown.delete(id);
    if (shown.size === 0) window.removeEventListener('resize', putAll);
    pointer.element.classList.add(styles['leaving']);
    setTimeout(() => pointer.element.remove(), FADE);
};

const clearPointers = () => [...shown.keys()].forEach(removePointer);

const showPointer = (point: Point) => {
    if (place === null) return;
    const before = shown.get(point.id);
    let element = before?.element;
    if (element === undefined) {
        element = document.createElement('div');
        element.className = styles['pointer'];
        element.append(document.createElement('div'), document.createElement('span'));
        place.append(element);
        if (shown.size === 0) window.addEventListener('resize', putAll);
    }
    clearTimeout(before?.timer);
    element.style.color = point.color;
    if (element.lastElementChild !== null && element.lastElementChild.textContent !== point.name) element.lastElementChild.textContent = point.name;
    const pointer = { ...point, element, timer: setTimeout(() => removePointer(point.id), STILL) };
    shown.set(point.id, pointer);
    put(pointer, before !== undefined);
};

const setPointerPlace = (element: HTMLElement | null) => {
    if (element === null) clearPointers();
    place = element;
};

let stopSending: (() => void) | null = null;

const sendPointer = ({ point, away }: Sender) => {
    stopSending?.();
    let mouse = { x: NaN, y: NaN };
    let sentAt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pointing = false;

    const leave = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        if (pointing) away();
        pointing = false;
    };

    const send = () => {
        timer = null;
        const picture = getPicture();
        const x = picture === null ? -1 : (mouse.x - picture.left) / picture.width;
        const y = picture === null ? -1 : (mouse.y - picture.top) / picture.height;
        if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) {
            leave();
            return;
        }
        pointing = true;
        sentAt = performance.now();
        point({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    };

    const onMove = ({ clientX, clientY }: PointerEvent) => {
        // The browser also reports a move when something changes under a resting pointer.
        if (clientX === mouse.x && clientY === mouse.y) return;
        mouse = { x: clientX, y: clientY };
        timer ??= setTimeout(send, Math.max(0, sentAt + GAP - performance.now()));
    };

    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    stopSending = () => {
        window.removeEventListener('pointermove', onMove, { capture: true });
        document.documentElement.removeEventListener('pointerleave', leave);
        leave();
        stopSending = null;
    };
};

const stopPointer = () => stopSending?.();

export { showPointer, removePointer, clearPointers, setPointerPlace, sendPointer, stopPointer };
