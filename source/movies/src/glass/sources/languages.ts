// Two letter code, every other code or word an add-on or release name uses for it, and countries whose flag stands for it.
const TABLE: [string, string[], string[]][] = [
    ['en', ['eng', 'english'], ['gb', 'us', 'au', 'ca', 'ie', 'nz']],
    ['fr', ['fre', 'fra', 'french', 'truefrench', 'vostfr', 'vff', 'vfq', 'vfi'], ['fr']],
    ['de', ['ger', 'deu', 'german', 'deutsch'], ['de', 'at']],
    ['es', ['spa', 'esp', 'spanish', 'latino', 'castellano', 'castilian'], ['es', 'mx', 'ar', 'co', 'cl', 'pe']],
    ['it', ['ita', 'italian'], ['it']],
    ['pt', ['por', 'portuguese', 'dublado', 'pt-br'], ['pt', 'br']],
    ['nl', ['dut', 'nld', 'dutch', 'flemish'], ['nl', 'be']],
    ['pl', ['pol', 'polish', 'lektor'], ['pl']],
    ['ru', ['rus', 'russian'], ['ru']],
    ['uk', ['ukr', 'ukrainian'], ['ua']],
    ['cs', ['cze', 'ces', 'czech'], ['cz']],
    ['sk', ['slo', 'slk', 'slovak'], ['sk']],
    ['hu', ['hun', 'hungarian'], ['hu']],
    ['ro', ['rum', 'ron', 'romanian'], ['ro']],
    ['bg', ['bul', 'bulgarian'], ['bg']],
    ['el', ['gre', 'ell', 'greek'], ['gr']],
    ['tr', ['tur', 'turkish'], ['tr']],
    ['ar', ['ara', 'arabic'], ['sa', 'ae', 'eg']],
    ['he', ['heb', 'hebrew'], ['il']],
    ['fa', ['per', 'fas', 'persian', 'farsi'], ['ir']],
    ['hi', ['hin', 'hindi'], ['in']],
    ['ta', ['tam', 'tamil'], ['lk']],
    ['te', ['tel', 'telugu'], []],
    ['ja', ['jpn', 'jap', 'japanese'], ['jp']],
    ['ko', ['kor', 'korean'], ['kr']],
    ['zh', ['chi', 'zho', 'chinese', 'mandarin', 'cantonese'], ['cn', 'tw', 'hk']],
    ['vi', ['vie', 'vietnamese'], ['vn']],
    ['th', ['tha', 'thai'], ['th']],
    ['id', ['ind', 'indonesian'], ['id']],
    ['sv', ['swe', 'swedish'], ['se']],
    ['da', ['dan', 'danish'], ['dk']],
    ['no', ['nor', 'nob', 'norwegian'], ['no']],
    ['fi', ['fin', 'finnish'], ['fi']],
];

const BY_WORD = new Map(TABLE.flatMap(([code, words]) => [code, ...words].map((word): [string, string] => [word, code])));
const BY_COUNTRY = new Map(TABLE.flatMap(([code, , countries]) => countries.map((country): [string, string] => [country, code])));

// Three letter words are only trusted in capitals: "ITA" is a language, "per" and "dan" are not.
const LONG_WORDS = TABLE.flatMap(([, words]) => words.filter((word) => word.length > 3));
const SHORT_WORDS = TABLE.flatMap(([, words]) => words.filter((word) => word.length === 3)).map((word) => word.toUpperCase());
const LONG = new RegExp(`(?<![a-z])(${LONG_WORDS.join('|')})(?![a-z])(?![ .]?subs?\\b)`, 'gi');
const SHORT = new RegExp(`(?<![A-Za-z])(${SHORT_WORDS.join('|')})(?![A-Za-z])(?![ .]?subs?\\b)`, 'g');
const FLAG = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;

const toLanguageCode = (value: string): string => BY_WORD.get(value.toLowerCase()) ?? value.toLowerCase();

// Flags are searched in everything the add-on wrote, words only where no title can be.
const findLanguages = (text: string, words: string): string[] => {
    const found = new Set<string>();
    for (const [flag] of Array.from(text.matchAll(FLAG))) {
        const country = Array.from(flag, (letter) => String.fromCharCode((letter.codePointAt(0) as number) - 0x1F1E6 + 97)).join('');
        found.add(BY_COUNTRY.get(country) ?? country);
    }
    for (const [word] of Array.from(words.matchAll(LONG))) {
        found.add(toLanguageCode(word));
    }
    for (const [word] of Array.from(words.matchAll(SHORT))) {
        found.add(toLanguageCode(word));
    }
    return Array.from(found);
};

export { findLanguages, toLanguageCode };
