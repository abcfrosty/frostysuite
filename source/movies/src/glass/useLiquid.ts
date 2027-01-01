import { RefObject, useEffect, useId } from 'react';
import useGlassPrefs from './prefs';

// Bends the picture behind a glass element at its rim, the way a thick lens does.
// Chromium only (also the engine inside Stremio's Windows app); elsewhere it stays plain frosted glass.
// Use on small floating things only: one filter per element, redrawn when its size changes.

const SUPPORTED = /Chrome\//.test(navigator.userAgent);
const SVG_NS = 'http://www.w3.org/2000/svg';

const drawMap = (width: number, height: number, radius: number, rim: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const image = context.createImageData(width, height);
    const [halfWidth, halfHeight] = [width / 2, height / 2];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const px = x + 0.5 - halfWidth;
            const py = y + 0.5 - halfHeight;
            const qx = Math.max(Math.abs(px) - (halfWidth - radius), 0);
            const qy = Math.max(Math.abs(py) - (halfHeight - radius), 0);
            const straight = Math.min(halfWidth - Math.abs(px), halfHeight - Math.abs(py));
            const corner = qx > 0 && qy > 0;
            const depth = corner ? radius - Math.hypot(qx, qy) : straight;
            const bend = depth < rim ? Math.pow(1 - Math.max(depth, 0) / rim, 2) : 0;
            const length = Math.hypot(qx, qy) || 1;
            const vertical = halfHeight - Math.abs(py) < halfWidth - Math.abs(px);
            const nx = corner ? qx / length : vertical ? 0 : 1;
            const ny = corner ? qy / length : vertical ? 1 : 0;
            const index = (y * width + x) * 4;
            image.data[index] = 128 - Math.sign(px) * nx * bend * 127;
            image.data[index + 1] = 128 - Math.sign(py) * ny * bend * 127;
            image.data[index + 2] = 128;
            image.data[index + 3] = 255;
        }
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
};

const create = (name: string, attributes: Record<string, string>) => {
    const element = document.createElementNS(SVG_NS, name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
};

const useLiquid = (ref: RefObject<HTMLElement>, strength = 36, rim = 18) => {
    const id = `liquid-${useId().replace(/:/g, '')}`;
    const [{ refraction }] = useGlassPrefs();

    useEffect(() => {
        const element = ref.current;
        if (!SUPPORTED || !refraction || !element) return;

        const svg = create('svg', { width: '0', height: '0', 'aria-hidden': 'true', style: 'position:absolute' });
        document.body.appendChild(svg);
        let size = '';
        const update = () => {
            const { offsetWidth: width, offsetHeight: height } = element;
            if (width === 0 || height === 0 || size === `${width}x${height}`) return;
            size = `${width}x${height}`;
            const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, width / 2, height / 2);
            const map = drawMap(width, height, radius, Math.min(rim, height / 2));
            if (map === null) return;
            const filter = create('filter', { id, x: '0', y: '0', width: `${width}`, height: `${height}`, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
            filter.append(
                create('feImage', { href: map, x: '0', y: '0', width: `${width}`, height: `${height}`, result: 'map', preserveAspectRatio: 'none' }),
                create('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: `${strength}`, xChannelSelector: 'R', yChannelSelector: 'G' })
            );
            svg.replaceChildren(filter);
            element.style.setProperty('--glass-lens', `url(#${id})`);
        };

        const observer = new ResizeObserver(update);
        observer.observe(element);
        update();
        return () => {
            observer.disconnect();
            svg.remove();
            element.style.removeProperty('--glass-lens');
        };
    }, [ref, id, refraction, strength, rim]);
};

export default useLiquid;
