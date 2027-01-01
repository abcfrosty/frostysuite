// Comparing names the way people type them: no accents, no capitals, no punctuation.

export const normalize = (text: string) => text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// How many letters have to be changed, added, dropped or swapped. Stops counting above `max`.
export const distance = (a: string, b: string, max = 3) => {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let before: number[] = [];
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
        }
        if (Math.min(...row) > max) return max + 1;
        [before, previous] = [previous, row];
    }
    return previous[b.length];
};

// The longer a word, the more slips are forgiven. Short words have to be right: "war" is not "war" with a typo of "was".
export const slips = (length: number) => length < 5 ? 0 : length < 9 ? 1 : 2;

export const isClose = (a: string, b: string) => {
    const allowed = slips(Math.min(a.length, b.length));
    return a === b || allowed > 0 && distance(a, b, allowed) <= allowed;
};

// "Se7en", "Thir13en": digits that stand for letters.
const LETTERS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 'v' };
const spellOut = (text: string) => text.replace(/(?<=\p{L})[013457](?=\p{L})/gu, (digit) => LETTERS[digit]);

// 1 for the same name, lower the more differs, 0 for nothing alike.
export const nameScore = (query: string, name: string) => {
    const [a, b] = [normalize(query), normalize(name)];
    if (a.length === 0 || b.length === 0) return 0;
    if (a === b || a.replace(/ /g, '') === b.replace(/ /g, '')) return 1;
    const bare = (text: string) => text.replace(/^(the|a|an) /, '');
    if (bare(a) === bare(b) || spellOut(a) === spellOut(b)) return 0.97;
    if (b.startsWith(`${a} `) || bare(b).startsWith(`${bare(a)} `)) return 0.8;
    const longest = Math.max(a.length, b.length);
    const apart = distance(bare(a), bare(b), Math.ceil(longest / 3));
    const whole = apart <= Math.ceil(longest / 3) ? 1 - apart / longest : 0;
    if (b.startsWith(a)) return Math.max(0.72, whole * 0.9);
    const parts = b.split(' ');
    const typed = a.split(' ');
    const hits = typed.filter((word) => parts.some((part) => part === word || isClose(word, part) || word.length > 2 && part.startsWith(word))).length;
    return Math.max(whole * 0.9, hits / typed.length * 0.6 * Math.min(1, typed.length / parts.length + 0.4));
};
