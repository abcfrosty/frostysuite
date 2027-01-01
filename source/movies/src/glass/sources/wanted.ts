// Add-ons look sources up by name and then send "Toy Story 4" for "Toy Story". This compares what a release calls itself
// with the title that is open. Only what is plainly something else counts as other, a doubt just ranks lower.

type Wanted = { movie: boolean, title: string, year: number | null, season: number | null, episode: number | null };

type Verdict = 'other' | 'unsure' | null;

const NUMBERS: Record<string, string> = {
    one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
    ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9',
};
const ARTICLES = new Set(['the', 'a', 'an']);
const BEFORE_A_NUMBER = new Set(['part', 'pt', 'chapter', 'vol', 'volume', 'episode']);
const EPISODE = /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]{0,3}e(\d{1,4})(?:[ ._-]{0,3}(?:-|e)[ ._-]{0,2}e?(\d{1,4})(?!\d|p))?/i;
const FILE_ENDING = /\.(?:mkv|mp4|avi|m4v|webm|mov|wmv|mpg|mpeg|m2ts|ts|iso|flv)$/i;
const YEAR = /^(?:19|20)\d{2}$/;
const SEQUEL = /^(?:[2-9]|1\d|20)$/;
// What can stand right behind the title of the right film.
const AFTER_A_TITLE = /^(?:\d|\d{3,4}[pi]|4k|8k|uhd|hd|fhd|sd|\d{1,2}bit|hdr\w*|dv|dovi|sdr|imax|web\w*|blu|bluray|bd\w*|br\w*|dvd\w*|hdtv|hdrip|remux|remaster\w*|restored|criterion|extended|unrated|uncut|uncensored|theatrical|director\w*|final|special|ultimate|collector\w*|anniversary|edition|cut|proper|repack|rerip|internal|limited|multi|dual|dubbed|dub|sub\w*|[xh]26[45]|x|h|hevc|avc|av1|xvid|divx|aac\w*|ac3|ddp?\w*|dts\w*|truehd|atmos|flac|open|matte|3d|amzn|nf|dsnp|hmax|max|atvp|hulu|pcok|itunes|complete|eng?|english|ger\w*|fre\w*|french|vff?|vostfr|truefrench|ita\w*|spa\w*|esp|lat\w*|rus\w*|jpn|japanese|kor\w*|hin\w*|hindi|por\w*|pol\w*|nordic|cam|hdcam|ts|hdts|telesync)$/;

const toWords = (text: string) => text
    .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’`]/g, '')
    .split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0)
    .map((word) => NUMBERS[word] ?? word);

const withoutArticle = (words: string[]) => words.length > 1 && ARTICLES.has(words[0]) ? words.slice(1) : words;

const find = (words: string[], title: string[]) => {
    for (let start = 0; start + title.length <= words.length; start++) {
        if (title.every((word, index) => words[start + index] === word)) {
            return start;
        }
    }
    return -1;
};

const judgeMovie = (release: string, wanted: Wanted): Verdict => {
    if (EPISODE.test(release)) {
        return 'other';
    }
    const title = withoutArticle(toWords(wanted.title));
    const words = toWords(release.replace(FILE_ENDING, ''));
    const start = title.length > 0 ? find(words, title) : -1;
    const rest = start === -1 ? words : [...words.slice(0, start), ...words.slice(start + title.length)];
    const years = rest.filter((word) => YEAR.test(word)).map(Number);
    const { year } = wanted;
    const behind = start === -1 ? [] : words.slice(start + title.length);

    if (year !== null && years.length > 0) {
        if (years.includes(year)) {
            return null;
        }
        // A film can be a year older at a festival. Right behind the exact title, two years are fine as well.
        const nearest = Math.min(...years.map((other) => Math.abs(other - year)));
        if (nearest > (start !== -1 && YEAR.test(behind[0] ?? '') ? 2 : 1)) {
            return 'other';
        }
    }
    if (start === -1) {
        // The same name with another number: "Toy Story 3" for "Toy Story 4".
        const own = title[title.length - 1];
        if (title.length > 1 && SEQUEL.test(own)) {
            const base = title.slice(0, -1);
            const at = find(words, base);
            if (at !== -1 && SEQUEL.test(words[at + base.length] ?? '')) {
                return 'other';
            }
        }
        // Often only the name in another language.
        return years.length > 0 || title.length === 0 ? null : 'unsure';
    }
    const number = BEFORE_A_NUMBER.has(behind[0] ?? '') ? behind[1] : behind[0];
    if (SEQUEL.test(number ?? '') && !/^\d+$/.test(title[title.length - 1])) {
        // "Film.2.0.1080p" and "Film 5.1" are about the sound, a sequel is followed by something else.
        const after = behind[behind.indexOf(number!) + 1] ?? '';
        if (!/^[01]$/.test(after)) {
            return 'other';
        }
    }
    return years.length > 0 || behind.length === 0 || AFTER_A_TITLE.test(behind[0]) ? null : 'unsure';
};

// Shows are counted differently from place to place, so another number is only a doubt.
const judgeEpisode = (release: string, { season, episode }: Wanted): Verdict => {
    const match = season !== null && episode !== null ? release.match(EPISODE) : null;
    if (match === null) {
        return null;
    }
    const first = parseInt(match[2], 10);
    const last = match[3] !== undefined ? Math.max(first, parseInt(match[3], 10)) : first;
    return parseInt(match[1], 10) === season && episode! >= first && episode! <= last ? null : 'unsure';
};

// The name of the file counts first. One that says nothing, like "movie.mkv", leaves it to the name of the whole release.
const judge = (names: string[], wanted: Wanted): Verdict => {
    let verdict: Verdict = null;
    for (const name of names) {
        verdict = wanted.movie ? judgeMovie(name, wanted) : judgeEpisode(name, wanted);
        if (verdict !== 'unsure') {
            return verdict;
        }
    }
    return verdict;
};

type Title = { type: string, name: string, releaseInfo?: string | null };

const toWanted = (title: Title | null | undefined, video?: { season?: number | null, episode?: number | null } | null): Wanted | null => {
    if (!title || typeof title.name !== 'string' || (title.type !== 'movie' && title.type !== 'series')) {
        return null;
    }
    const year = title.releaseInfo?.match(/(?:19|20)\d{2}/)?.[0];
    return {
        movie: title.type === 'movie',
        title: title.name,
        year: year ? Number(year) : null,
        season: video?.season ?? null,
        episode: video?.episode ?? null,
    };
};

export type { Verdict, Wanted };
export { judge, toWanted };
