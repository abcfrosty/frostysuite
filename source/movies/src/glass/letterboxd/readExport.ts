import readCsv from './csv';
import { mergeFilms, toDay, toRating, toYear } from './films';
import type { Film } from './films';
import readZip, { isZip } from './zip';

// The files that matter in the export Letterboxd makes. The rest, like the profile with the mail
// address, is never even unpacked.
type Part = 'watchlist' | 'ratings' | 'diary' | 'reviews' | 'watched' | 'likes';

type Counts = { watchlist: number, ratings: number, watched: number };

type Row = Record<string, string>;

const PARTS: Record<Part, (row: Row) => Partial<Film>> = {
    watchlist: (row) => ({ listedOn: toDay(row['date']) ?? '' }),
    ratings: (row) => ({ rating: toRating(row['rating']), ratedOn: toDay(row['date']), watched: true }),
    diary: (row) => ({
        rating: toRating(row['rating']),
        ratedOn: toDay(row['watched date']) ?? toDay(row['date']),
        watchedOn: [toDay(row['watched date']) ?? toDay(row['date'])].filter((day) => day !== undefined),
        watched: true,
    }),
    reviews: (row) => ({
        rating: toRating(row['rating']),
        ratedOn: toDay(row['watched date']) ?? toDay(row['date']),
        watchedOn: [toDay(row['watched date'])].filter((day) => day !== undefined),
        watched: true,
    }),
    watched: () => ({ watched: true }),
    likes: () => ({ liked: true }),
};

// Deleted entries are in the export too, in folders of their own.
const partOf = (path: string): Part | null => {
    const steps = path.toLowerCase().split(/[\\/]/);
    const file = steps.pop() ?? '';
    if (steps.some((step) => ['deleted', 'orphaned', 'lists', '__macosx'].includes(step))) return null;
    if (steps[steps.length - 1] === 'likes') return file === 'films.csv' ? 'likes' : null;
    // Downloaded twice, a file is called "ratings (1).csv".
    const [, name] = /^(watchlist|ratings|diary|reviews|watched)(?:[ _-]?\(?\d+\)?)?\.csv$/.exec(file) ?? [];
    return (name as Part | undefined) ?? null;
};

const readPart = (part: Part, text: string): Film[] => {
    const rows = readCsv(text);
    if (rows.length > 0 && (!('name' in rows[0]) || !('year' in rows[0]))) {
        throw new Error(`The ${part} file does not look like one from Letterboxd.`);
    }
    return rows
        .filter((row) => row['name'].length > 0)
        .map((row) => ({ name: row['name'], year: toYear(row['year']), ...PARTS[part](row) }));
};

const countFilms = (films: Film[]): Counts => ({
    watchlist: films.filter(({ listedOn, watched }) => listedOn !== undefined && !watched).length,
    ratings: films.filter(({ rating }) => rating !== undefined).length,
    watched: films.filter(({ watched }) => watched).length,
});

type ExportFile = { name: string, buffer: ArrayBuffer };

const readExport = async (files: ExportFile[]): Promise<{ films: Film[], parts: Part[] }> => {
    const texts: { part: Part, text: string }[] = [];
    for (const { name, buffer } of files) {
        if (isZip(buffer)) {
            const inside = await readZip(buffer, (path) => partOf(path) !== null);
            inside.forEach(({ path, text }) => texts.push({ part: partOf(path)!, text }));
        } else {
            const part = partOf(name);
            if (part !== null) texts.push({ part, text: new TextDecoder().decode(buffer) });
        }
    }
    if (texts.length === 0) {
        throw new Error('There is nothing from Letterboxd in this file. It should be the zip from Letterboxd, or watchlist.csv, ratings.csv or diary.csv out of it.');
    }
    return {
        films: mergeFilms(...texts.map(({ part, text }) => readPart(part, text))),
        parts: [...new Set(texts.map(({ part }) => part))],
    };
};

export type { Counts, ExportFile, Part };
export { countFilms };
export default readExport;
