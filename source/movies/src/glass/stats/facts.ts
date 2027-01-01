import { cinemeta } from '../movies';
import { readBox, writeBox } from '../home/box';
import { matchFilm } from '../home/picks';
import type { YearTitle } from './collect';
import type { Facts } from './summary';

type Entry = { at: number, facts: Facts | null };

const BOX = 'facts';
const RETRY = 14 * 24 * 3600 * 1000;
const PARALLEL = 5;

const ask = async (title: YearTitle): Promise<Facts | null> => {
    const id = title.id ?? (title.film ? (await matchFilm(title.film))?.id : null);
    const meta = id ? await cinemeta.getMeta(title.kind, id) : null;
    return meta && id ? { id, genres: meta.genres, directors: meta.directors, cast: meta.cast, runtime: meta.runtime, poster: meta.poster } : null;
};

// Genres, people and lengths of the titles. Asked once for each and kept, because they hardly change.
const findFacts = async (titles: YearTitle[], onProgress: (facts: Map<string, Facts>, left: number) => void, signal: AbortSignal) => {
    const kept = await readBox<Record<string, Entry>>(BOX) ?? {};
    const facts = new Map<string, Facts>();
    const open: YearTitle[] = [];
    titles.forEach((title) => {
        const entry = kept[title.key];
        if (entry?.facts) facts.set(title.key, entry.facts);
        else if (!entry || Date.now() - entry.at > RETRY) open.push(title);
    });
    let left = open.length;
    const queue = [...open];
    if (signal.aborted) return;
    onProgress(new Map(facts), left);

    let told = Date.now();
    const work = async () => {
        for (let title = queue.shift(); title && !signal.aborted; title = queue.shift()) {
            try {
                const found = await ask(title);
                kept[title.key] = { at: Date.now(), facts: found };
                if (found) facts.set(title.key, found);
            } catch {
                // Not kept, so the next visit asks again.
            }
            left--;
            // The numbers on the page count up in steps, not with every single title.
            if (!signal.aborted && Date.now() - told > 700 && left > 0) {
                told = Date.now();
                onProgress(new Map(facts), left);
            }
        }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    if (open.length > 0) await writeBox(BOX, kept);
    if (!signal.aborted) onProgress(new Map(facts), 0);
};

export default findFacts;
