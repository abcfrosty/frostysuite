import { genreLabel } from '../movies';
import { formatDay, formatTime, listNames, plural } from './format';
import type { Summary } from './summary';

// Draws the year as a picture to keep or to share: 1080 by 1350, as phones show pictures best.
const WIDTH = 1080;
const HEIGHT = 1350;
const EDGE = 80;
const FONT = 'PlusJakartaSans';
const TEXT = 'rgba(255, 255, 255, 0.96)';
const SOFT = 'rgba(255, 255, 255, 0.62)';

const loadPicture = (src: string) => new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    // Not every service lets its posters be drawn. The picture is made to work without them.
    image.onerror = () => resolve(null);
    image.src = src;
});

const makePicture = async (summary: Summary, year: number, accent: string): Promise<Blob> => {
    const posters = (await Promise.all(summary.posters.slice(0, 7).map(loadPicture))).filter((image) => image !== null);
    await Promise.all([500, 700, 800].map((weight) => document.fonts.load(`${weight} 40px ${FONT}`).catch(() => undefined)));

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d')!;

    const write = (text: string, x: number, y: number, size: number, { weight = 500, color = TEXT, max = WIDTH - 2 * EDGE, align = 'left' as CanvasTextAlign } = {}) => {
        context.font = `${weight} ${size}px ${FONT}, sans-serif`;
        context.fillStyle = color;
        context.textAlign = align;
        let shown = text;
        while (context.measureText(shown).width > max && shown.length > 1) {
            shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
        }
        context.fillText(shown, x, y);
    };
    const box = (x: number, y: number, width: number, height: number, radius: number) => {
        context.beginPath();
        context.roundRect(x, y, width, height, radius);
    };

    context.fillStyle = '#08090b';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    const glow = context.createRadialGradient(WIDTH * 0.85, -60, 0, WIDTH * 0.85, -60, 1000);
    glow.addColorStop(0, accent);
    glow.addColorStop(1, 'transparent');
    context.globalAlpha = 0.32;
    context.fillStyle = glow;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.globalAlpha = 1;

    write('My year in movies', EDGE, 132, 38, { weight: 600, color: SOFT });
    write(String(year), WIDTH - EDGE, 132, 38, { weight: 700, align: 'right' });

    const time = formatTime(summary.minutes);
    const [, number = time, unit = ''] = /^([\d.,\s\u202f]+)\s(\D+)$/.exec(time) ?? [];
    write(number, EDGE - 6, 360, number.length > 7 ? 130 : 220, { weight: 800 });
    write(unit, EDGE, 430, 52, { weight: 600, color: accent });

    let y = 530;
    const facts = [
        [summary.films, plural(summary.films, 'film', 'films')],
        [summary.episodes, plural(summary.episodes, 'episode', 'episodes')],
        [summary.shows, plural(summary.shows, 'show', 'shows')],
    ] as const;
    const shown = facts.filter(([count]) => count > 0);
    const gap = 20;
    const width = (WIDTH - 2 * EDGE - gap * (shown.length - 1)) / Math.max(1, shown.length);
    shown.forEach(([count, label], index) => {
        const x = EDGE + index * (width + gap);
        box(x, y, width, 150, 32);
        context.fillStyle = 'rgba(255, 255, 255, 0.08)';
        context.fill();
        write(count.toLocaleString(), x + 32, y + 78, 56, { weight: 700, max: width - 64 });
        write(label, x + 32, y + 118, 28, { color: SOFT, max: width - 64 });
    });
    if (shown.length > 0) y += 150 + 64;

    if (posters.length >= 5) {
        const posterGap = 14;
        const posterWidth = (WIDTH - 2 * EDGE - posterGap * (posters.length - 1)) / posters.length;
        const posterHeight = posterWidth * 1.5;
        posters.forEach((image, index) => {
            context.save();
            box(EDGE + index * (posterWidth + posterGap), y - 20, posterWidth, posterHeight, 14);
            context.clip();
            context.drawImage(image, EDGE + index * (posterWidth + posterGap), y - 20, posterWidth, posterHeight);
            context.restore();
        });
        y += posterHeight + 36;
    }

    // What fits below, the most telling first.
    const rows: [string, string][] = [];
    const [first] = summary.best;
    if (first?.rating) rows.push(['Best rated', `${first.name}, ${first.rating} of 5`]);
    if (summary.genres.length > 0) rows.push(['Mostly', listNames(summary.genres.slice(0, 3).map(({ name }) => genreLabel(name)))]);
    if (summary.longest) rows.push(['Longest day', `${formatDay(summary.longest.day)}, ${formatTime(summary.longest.minutes)}`]);
    if (summary.people.length > 0) rows.push(['Seen most', listNames(summary.people.slice(0, 2).map(({ name }) => name))]);
    const space = Math.min(130, (HEIGHT - EDGE - y) / Math.max(1, rows.length));
    rows.slice(0, Math.floor((HEIGHT - EDGE - y + 20) / 96)).forEach(([label, value], index) => {
        const top = y + index * space;
        write(label, EDGE, top + 26, 28, { color: SOFT });
        write(value, EDGE, top + 72, 42, { weight: 600 });
    });

    return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The picture could not be made.')), 'image/png'));
};

export const savePicture = async (summary: Summary, year: number, accent: string) => {
    const address = URL.createObjectURL(await makePicture(summary, year, accent));
    const link = document.createElement('a');
    link.href = address;
    link.download = `My year in movies ${year}.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(address), 60000);
};

export default makePicture;
