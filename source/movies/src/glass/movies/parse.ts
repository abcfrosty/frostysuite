import { getFeel, readFeel, readState, type FoundFeel } from './feel';
import { describeLength, describeYears, fromDecades, type Filters, type Sort } from './filters';
import { genreLabel } from './genres';
import { COUNTRIES, countryName, LANGUAGES, languageName } from './places';
import { distance } from './text';
import { longestTopic, topicOf } from './topics';

// Reads a search the way a person wrote it: "90s thriller with brad pitt". Written by hand, no service.
//
// It only says what the words could mean. Whether "1917" is a year or a film is decided afterwards by
// looking for a film of that name: an exact title always wins over anything understood here.

export type Role = 'cast' | 'director' | 'any';

export type Understood = {
    id: string,
    label: string,
    // The words it came from, as places in the text, to take them out again.
    start: number,
    end: number,
};

export type Parsed = {
    text: string,
    filters: Partial<Filters>,
    people: { name: string, role: Role }[],
    like: string | null,
    about: string[],
    // Words nothing was made of. Could be a name, a title or both.
    rest: string,
    understood: Understood[],
    // True when every word has a place, so this is a description and not a title.
    complete: boolean,
    // Set when this was taken for a title but could also be a description, if `guess.rest` is somebody's name:
    // "jack black comedy".
    guess: Parsed | null,
};

type Token = { word: string, start: number, end: number };

// Weak words also appear in many titles ("War Horse", "The Truman Show"): on their own they prove nothing.
type Find = {
    length: number,
    id: string,
    label: string,
    weak?: boolean,
    apply?: (parsed: Parsed) => void,
};

const FILLER = new Set('a an the some any me i i\'m im we us my our to of and or is are was it its it\'s that which who one ones show find give watch watching want wanna need please good great nice cool really very something anything stuff kind sort with from in by for on at featuring where when about but also so just maybe tonight please see'.split(' '));
const NOUNS: Record<string, 'movie' | 'series' | 'all'> = {
    movie: 'movie', movies: 'movie', film: 'movie', films: 'movie', flick: 'movie', flicks: 'movie',
    series: 'series', show: 'series', shows: 'series', tv: 'series', sitcom: 'series', sitcoms: 'series', miniseries: 'series',
    something: 'all', anything: 'all', stuff: 'all', one: 'all', ones: 'all', titles: 'all',
};
// What people say around what they mean when they just talk. Only skipped next to a feeling, since titles are made of such words too.
const CHATTER = new Set(('shit shits fuck fucking fuckin bro bruh g yk ykwim lol lmao pls plz idk like or be feel feels feeling make makes would will could can should more less so much just if then than this these those they them he she you your u people ppl someone somebody everyone ' +
    'have has had been get gets end ending night today right now rn am im ive i\'ve i\'ll ill i\'d id because cuz cause super extremely extremley extremly hella mad kinda kinds sorta lot lots bit little days time while after day mood recommend suggest know think not too no yes hard crazy insane dont don\'t cant can\'t ' +
    'literally honestly basically actually truly well all every everything single way into up out off over vibe vibes thing things kill wanna tryna gonna gotta sum smth sumn there here how what why new lately again alone myself as at do does did ok okay hey yo man dude possible come comes ass idc whatever honest life picks options nothing old story stories good bad watch movie movies film films').split(' '));
const ARTICLES = new Set(['a', 'an', 'the']);
const SELDOM = new Set(['prime', 'auction', 'faction', 'grime', 'clime', 'factions', 'crimea', 'dramas', 'spots', 'spore', 'spirit', 'short', 'shirt', 'mister', 'horrors', 'weston', 'musician', 'eastern', 'finding', 'forward', 'planet']);

const GENRE_WORDS: Record<string, string[]> = {
    'action': ['action'], 'adventure': ['adventure'], 'adventures': ['adventure'],
    'animation': ['animation'], 'animated': ['animation'], 'animations': ['animation'], 'cartoon': ['animation'], 'cartoons': ['animation'],
    'biography': ['biography'], 'biographies': ['biography'], 'biopic': ['biography'], 'biopics': ['biography'], 'biographical': ['biography'],
    'comedy': ['comedy'], 'comedies': ['comedy'], 'funny': ['comedy'], 'hilarious': ['comedy'],
    'crime': ['crime'], 'documentary': ['documentary'], 'documentaries': ['documentary'], 'docs': ['documentary'], 'docuseries': ['documentary'],
    'drama': ['drama'], 'dramas': ['drama'], 'dramatic': ['drama'], 'dramedy': ['drama', 'comedy'],
    'family': ['family'], 'family friendly': ['family'], 'for kids': ['family'], 'for the kids': ['family'], 'for children': ['family'], 'for the whole family': ['family'],
    'fantasy': ['fantasy'], 'historical': ['history'], 'history': ['history'],
    'horror': ['horror'], 'horrors': ['horror'], 'scary': ['horror'], 'creepy': ['horror'], 'spooky': ['horror'],
    'musical': ['music'], 'musicals': ['music'],
    'mystery': ['mystery'], 'mysteries': ['mystery'], 'whodunit': ['mystery'], 'whodunits': ['mystery'], 'whodunnit': ['mystery'],
    'romance': ['romance'], 'romances': ['romance'], 'romantic': ['romance'], 'love story': ['romance'], 'love stories': ['romance'],
    'romcom': ['romance', 'comedy'], 'romcoms': ['romance', 'comedy'], 'rom com': ['romance', 'comedy'], 'rom-com': ['romance', 'comedy'], 'rom coms': ['romance', 'comedy'], 'rom-coms': ['romance', 'comedy'],
    'sci-fi': ['scifi'], 'scifi': ['scifi'], 'sci fi': ['scifi'], 'science fiction': ['scifi'], 'sf': ['scifi'],
    'sport': ['sport'], 'sports': ['sport'],
    'thriller': ['thriller'], 'thrillers': ['thriller'], 'suspense': ['thriller'], 'suspenseful': ['thriller'],
    'war': ['war'], 'western': ['western'], 'westerns': ['western'], 'reality': ['reality'], 'reality tv': ['reality'],
};
const FUZZY_GENRES = Object.keys(GENRE_WORDS).filter((word) => word.length >= 5 && !word.includes(' '));

const SORT_WORDS: Record<string, Sort> = {
    'best': 'rating', 'top': 'rating', 'top rated': 'rating', 'best rated': 'rating', 'highest rated': 'rating', 'highly rated': 'rating', 'greatest': 'rating', 'good': 'rating', 'great': 'rating',
    'newest': 'newest', 'latest': 'newest', 'most recent': 'newest',
    'popular': 'popular', 'most popular': 'popular', 'longest': 'longest', 'shortest': 'shortest',
};
const SORT_LABEL: Record<Sort, string> = { rating: 'Best first', newest: 'Newest first', popular: 'Popular first', longest: 'Longest first', shortest: 'Shortest first' };

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, half: 0.5 };
const DECADES: Record<string, number> = { twenties: 1920, thirties: 1930, forties: 1940, fifties: 1950, sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 };

const PLACES = new Map<string, { language?: string, country?: string }>([
    ...LANGUAGES.flatMap(({ code, words }) => words.map((word) => [word, { language: code }] as const)),
    ...COUNTRIES.flatMap(({ code, words }) => words.map((word) => [word, { country: code }] as const)),
]);

const LATELY = 8;
const SHORT = 90;
const LONG = 150;
const AROUND = 12;

const tokenize = (text: string): Token[] => (
    [...text.matchAll(/[^\s,;!?"()]+|,/g)].map((match) => ({
        word: match[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, '\'').replace(/[.:]+$/, '') || match[0],
        start: match.index,
        end: match.index + match[0].length,
    }))
);

const decadeOf = (word: string, year: number): number | null => {
    if (word in DECADES) return DECADES[word];
    const match = word.match(/^'?(\d{2}|\d{4})'?s$/);
    if (!match) return null;
    const value = Number(match[1]);
    if (value % 10 !== 0) return null;
    if (match[1].length === 4) return value >= 1880 && value <= year ? value : null;
    return value + (value <= year % 100 ? 2000 : 1900);
};

export const parse = (text: string, now = new Date()): Parsed => {
    const thisYear = now.getFullYear();
    const tokens = tokenize(text);
    const words = tokens.map(({ word }) => word);
    const at = (index: number) => words[index] ?? '';
    const phrase = (index: number, length: number) => index + length <= words.length ? words.slice(index, index + length).join(' ') : '';
    const yearOf = (word: string) => /^(19|20)\d\d$/.test(word) && Number(word) >= 1900 && Number(word) <= thisYear + 2 ? Number(word) : null;
    const genreAt = (index: number): number => [4, 3, 2, 1].find((length) => phrase(index, length) in GENRE_WORDS) ?? 0;
    const isNoun = (word: string) => word in NOUNS;

    const years = (from: number | null, to: number | null, length: number, weak = false): Find => ({
        length, weak, id: 'years', label: describeYears(from, to)!, apply: ({ filters }) => Object.assign(filters, { from, to }),
    });

    // "90s", "early 2000s", "from 2010 to 2015", "after 1999", "the last five years"
    const findYears = (index: number): Find | null => {
        let i = index;
        if (['from', 'in', 'during', 'of'].includes(at(i))) i++;
        if (at(i) === 'the' && i + 1 < words.length) i++;
        const lead = i - index;
        const part = ['early', 'late', 'mid'].includes(at(i)) ? at(i) : null;
        const split = at(i).match(/^(early|late|mid)-(.+)$/);
        const decade = decadeOf(split ? split[2] : at(part ? i + 1 : i), thisYear);
        if (decade !== null) {
            const when = split ? split[1] : part;
            const [from, to] = when === 'early' ? [decade, decade + 4] : when === 'late' ? [decade + 5, decade + 9] : when === 'mid' ? [decade + 3, decade + 7] : [decade, decade + 9];
            const next = (part || split ? ['and', 'or', 'to', '-'] : ['to', '-']).includes(at(i + (part ? 2 : 1))) ? decadeOf(at(i + (part ? 3 : 2)), thisYear) : null;
            if (next !== null && next > decade) return years(from, next + 9, lead + (part ? 4 : 3));
            // "80s and 2010s" are those two and nothing between them.
            const named = [decade];
            let end = i + 1;
            while (when === null) {
                const step = ['and', 'or'].includes(at(end)) ? 1 : 0;
                const other = decadeOf(at(end + step), thisYear);
                if (other === null) break;
                named.push(other);
                end += step + 1;
            }
            if (named.length > 1) {
                const all = fromDecades(named);
                return { length: end - index, weak: false, id: 'years', label: describeYears(all.from, all.to, all.decades)!, apply: ({ filters }) => Object.assign(filters, all) };
            }
            return years(from, to, lead + (part ? 2 : 1));
        }
        const range = at(i).match(/^(\d{4})[-–](\d{4})$/);
        if (range && yearOf(range[1]) && yearOf(range[2]) && range[1] < range[2]) return years(Number(range[1]), Number(range[2]), lead + 1);
        const first = yearOf(at(i));
        if (first !== null && ['to', 'until', 'till', '-', '–'].includes(at(i + 1))) {
            const last = yearOf(at(i + 2));
            if (last !== null && last > first) return years(first, last, lead + 3);
        }
        if (at(i) === 'between' && ['and', 'to'].includes(at(i + 2))) {
            const [from, to] = [yearOf(at(i + 1)), yearOf(at(i + 3))];
            if (from !== null && to !== null && from < to) return years(from, to, lead + 4);
        }
        const marked = ['since', 'after', 'before', 'until', 'around'].includes(at(i)) ? at(i) : null;
        if (marked) {
            const skip = at(i + 1) === 'the' ? 2 : 1;
            const year = yearOf(at(i + skip)) ?? decadeOf(at(i + skip), thisYear);
            if (year === null) return null;
            const whole = yearOf(at(i + skip)) === null ? 9 : 0;
            const length = lead + skip + 1;
            if (marked === 'since') return years(year, null, length);
            if (marked === 'after') return years(year + whole + 1, null, length);
            if (marked === 'around') return years(year - 2, year + whole + 2, length);
            return years(null, marked === 'before' ? year - 1 : year + whole, length);
        }
        if (phrase(i, 2) === 'this year') return years(thisYear, thisYear, lead + 2);
        if (phrase(i, 2) === 'last year') return years(thisYear - 1, thisYear - 1, lead + 2);
        if (['last', 'past'].includes(at(i)) && ['years', 'year'].includes(at(i + 2))) {
            const count = Number(at(i + 1)) || NUMBERS[at(i + 1)] || (at(i + 1) === 'few' ? 4 : 0);
            if (count >= 1 && count <= 100) return years(thisYear - count, null, lead + 3);
        }
        // A bare number is just as often a title: "2012", "1917", "Blade Runner 2049".
        if (first !== null) return years(first, first, lead + 1, lead === 0);
        return null;
    };

    const length = (min: number | null, max: number | null, count: number, weak = false): Find => ({
        length: count, weak, id: 'length', label: describeLength(min, max)!, apply: ({ filters }) => Object.assign(filters, { min, max }),
    });

    // "90 min", "2h", "1h30", "2 hours", "an hour and a half", "two and a half hours"
    const minutesAt = (index: number): [number, number] | null => {
        const joined = at(index).match(/^(\d+)(?:h|hr|hrs|hours?)(\d{1,2})?(?:m|min)?$/);
        if (joined) return [Number(joined[1]) * 60 + Number(joined[2] ?? 0), 1];
        const short = at(index).match(/^(\d+)-?(?:m|min|mins|minutes?)$/);
        if (short) return [Number(short[1]), 1];
        const dashed = at(index).match(/^(\d+(?:\.\d+)?|one|two|three|four)-(hour|minute)s?$/);
        if (dashed) return [(Number(dashed[1]) || NUMBERS[dashed[1]]) * (dashed[2] === 'hour' ? 60 : 1), 1];
        if (/^(an|one) hour and a half$/.test(phrase(index, 5))) return [90, 5];
        if (/^hours?$/.test(at(index + 4)) && phrase(index + 1, 3) === 'and a half') return [((Number(at(index)) || NUMBERS[at(index)] || 0) + 0.5) * 60, 5];
        const amount = /^(an|a)$/.test(at(index)) && at(index + 1) === 'hour' ? 1 : /^\d+(\.\d+)?$/.test(at(index)) ? Number(at(index)) : NUMBERS[at(index)] ?? 0;
        if (amount > 0 && /^(hours?|hrs?|h)$/.test(at(index + 1))) {
            const more = phrase(index + 2, 3) === 'and a half' ? [30, 3] : /^\d{1,2}$/.test(at(index + 2)) && /^min/.test(at(index + 3)) ? [Number(at(index + 2)), 2] : [0, 0];
            return [amount * 60 + more[0], 2 + more[1]];
        }
        if (amount > 0 && /^(min|mins|minutes?)$/.test(at(index + 1))) return [amount, 2];
        return null;
    };

    const findLength = (index: number): Find | null => {
        const marks: [string, 'max' | 'min' | 'around'][] = [
            ['no longer than', 'max'], ['not longer than', 'max'], ['shorter than', 'max'], ['less than', 'max'], ['at most', 'max'], ['up to', 'max'], ['under', 'max'], ['below', 'max'], ['within', 'max'], ['max', 'max'],
            ['longer than', 'min'], ['more than', 'min'], ['at least', 'min'], ['over', 'min'], ['above', 'min'],
            ['around', 'around'], ['about', 'around'], ['roughly', 'around'],
        ];
        for (const [mark, side] of marks) {
            const size = mark.split(' ').length;
            if (phrase(index, size) !== mark) continue;
            const found = minutesAt(index + size);
            if (!found || found[0] < 5 || found[0] > 600) continue;
            const count = size + found[1] + (at(index + size + found[1]) === 'long' ? 1 : 0);
            if (side === 'max') return length(null, found[0], count);
            if (side === 'min') return length(found[0], null, count);
            return length(found[0] - AROUND, found[0] + AROUND, count);
        }
        const bare = minutesAt(index);
        if (bare && bare[0] >= 5 && bare[0] <= 300) return length(bare[0] - AROUND, bare[0] + AROUND, bare[1] + (at(index + bare[1]) === 'long' ? 1 : 0), true);
        const next = index + 1;
        if (['short', 'quick', 'long', 'lengthy'].includes(at(index)) && describesNext(next)) {
            return ['short', 'quick'].includes(at(index)) ? length(null, SHORT, 1) : length(LONG, null, 1);
        }
        return null;
    };

    // "short", "new", "best" only mean something in front of a genre, a kind or a place: "short comedies", not "Short Circuit".
    const describesNext = (index: number): boolean => {
        for (let i = index; i < words.length && i < index + 4; i++) {
            if (genreAt(i) > 0 || isNoun(at(i)) && at(i) !== 'show' && at(i) !== 'one' || at(i) === 'shows') return true;
            if (!PLACES.has(at(i)) && !findSort(i) && !findYears(i) && !['short', 'long', 'new', 'old', 'and', ',', 'of', 'the'].includes(at(i)) && topicOf(at(i)) === null) return false;
        }
        return false;
    };

    function findSort(index: number): Find | null {
        const count = [2, 1].find((size) => phrase(index, size) in SORT_WORDS);
        if (!count) return null;
        const sort = SORT_WORDS[phrase(index, count)];
        return {
            length: count,
            weak: count === 1,
            id: 'sort',
            label: SORT_LABEL[sort],
            apply: ({ filters }) => Object.assign(filters, { sort }),
        };
    }

    // "rated above 8", "over 7.5", "8+", "7 stars"
    const findRating = (index: number): Find | null => {
        const rated = (value: number, count: number): Find | null => value >= 1 && value <= 9.9 ? {
            length: count, id: 'rating', label: `Rated ${value} or more`, apply: ({ filters }) => Object.assign(filters, { rating: value }),
        } : null;
        const read = phrase(index, 6).length > 0 ? phrase(index, 6) : words.slice(index).join(' ');
        const match = read.match(/^(?:(?:with )?(?:a )?(?:rated|rating|imdb|score)(?: of)?(?: (?:above|over|at least|more than|higher than|better than|min|from))? (\d(?:\.\d)?)(?:\+|\/10)?(?: or (?:more|higher|better|above))?|(\d(?:\.\d)?)\+(?: (?:stars|rating|imdb))?|(?:above|over|at least) (\d(?:\.\d)?)(?:\/10| (?:stars|rating|imdb|on imdb)))(?= |$)/);
        return match ? rated(Number(match[1] ?? match[2] ?? match[3]), match[0].split(' ').length) : null;
    };

    // "thirller", "commedy"
    const misspelled = (word: string): string | null => {
        if (word.length < 5 || SELDOM.has(word)) return null;
        const allowed = word.length < 9 ? 1 : 2;
        return FUZZY_GENRES.find((genre) => distance(word, genre, allowed) <= allowed) ?? null;
    };

    const findGenre = (index: number): Find | null => {
        const exact = genreAt(index);
        // A misspelled word at the start counts when what follows can only follow a genre: "commedy with jack black".
        const meant = exact === 0 && index === 0 && ['with', 'by', 'starring', 'from', 'about', 'directed'].includes(at(1)) ? misspelled(at(0)) : null;
        const size = meant ? 1 : exact;
        if (size === 0) return null;
        const genres = GENRE_WORDS[meant ?? phrase(index, size)];
        const extra = /^sitcom/.test(at(index)) ? ['comedy'] : [];
        return {
            length: size,
            weak: true,
            id: `genre-${genres.join('-')}`,
            label: genres.map(genreLabel).join(' + '),
            apply: ({ filters }) => {
                filters.genres = [...new Set([...filters.genres ?? [], ...genres, ...extra])];
            },
        };
    };

    const findNot = (index: number): Find | null => {
        const lead = phrase(index, 2) === 'but not' ? 2 : ['not', 'no', 'without', 'non', 'except'].includes(at(index)) ? 1 : 0;
        const joined = at(index).match(/^non-(.+)$/);
        const skip = lead + (['a', 'any', 'too'].includes(at(index + lead)) ? 1 : 0);
        const size = joined && joined[1] in GENRE_WORDS ? 1 : lead > 0 ? genreAt(index + skip) : 0;
        if (size === 0) return null;
        const genres = GENRE_WORDS[joined ? joined[1] : phrase(index + skip, size)];
        return {
            length: joined ? 1 : skip + size,
            id: `not-${genres.join('-')}`,
            label: `No ${genres.map((id) => genreLabel(id).toLowerCase()).join(' or ')}`,
            apply: ({ filters }) => {
                filters.notGenres = [...filters.notGenres ?? [], ...genres];
            },
        };
    };

    const findKind = (index: number): Find | null => {
        const joined = phrase(index, 2);
        const two = ['tv show', 'tv shows', 'tv series', 'mini series'].includes(joined);
        const kind = two ? 'series' : NOUNS[at(index)];
        if (!kind || kind === 'all') return null;
        return {
            length: two ? 2 : 1,
            weak: true,
            id: 'kind',
            label: kind === 'movie' ? 'Movies' : 'Series',
            apply: ({ filters }) => {
                filters.kind = kind;
                if (/^sitcom/.test(at(index))) filters.genres = [...new Set([...filters.genres ?? [], 'comedy'])];
            },
        };
    };

    const findPlace = (index: number): Find | null => {
        const special = at(index) === 'anime' ? { genres: ['animation'], language: 'ja', label: 'Anime' }
            : /^k-?dramas?$/.test(at(index)) ? { genres: ['drama'], language: 'ko', kind: 'series' as const, label: 'Korean drama' } : null;
        if (special) {
            const { label, genres, ...rest } = special;
            return { length: 1, id: 'language', label, apply: ({ filters }) => Object.assign(filters, rest, { genres: [...new Set([...filters.genres ?? [], ...genres])] }) };
        }
        const marked = at(index) === 'in' && PLACES.get(at(index + 1))?.language ? 1 : 0;
        const place = PLACES.get(at(index + marked));
        if (!place) return null;
        const language = place.language !== undefined;
        return {
            length: 1 + marked + (['language', 'spoken'].includes(at(index + marked + 1)) ? 1 : 0),
            weak: marked === 0,
            id: language ? 'language' : 'country',
            label: language ? languageName(place.language!) : countryName(place.country!),
            apply: ({ filters }) => Object.assign(filters, place),
        };
    };

    const findSeen = (index: number): Find | null => {
        const match = words.slice(index).join(' ').match(/^(?:(?:that )?(?:i|we) (?:haven't|havent|have not|didn't|didnt|never) (?:yet )?(?:seen|watched?|see)(?: yet| before)?|unseen|unwatched|not seen yet)(?= |$)/);
        return match ? { length: match[0].split(' ').length, id: 'seen', label: 'Not seen yet', apply: ({ filters }) => Object.assign(filters, { seen: 'no' }) } : null;
    };

    // "new comedies" is the last few years, "old westerns" from before 1980.
    const findAge = (index: number): Find | null => {
        if (!['new', 'recent', 'old', 'older', 'classic'].includes(at(index)) || !describesNext(index + 1)) return null;
        return ['new', 'recent'].includes(at(index)) ? years(thisYear - 2, null, 1) : years(null, 1979, 1);
    };

    const feeling = ({ id, length: count, weak }: FoundFeel): Find => ({
        length: count,
        weak,
        id: `feel-${id}`,
        label: getFeel(id)!.label,
        apply: ({ filters }) => {
            filters.feels = [...new Set([...filters.feels ?? [], id])];
        },
    });

    // "make me cry", "that fucks with my head", "sad movies"
    const findFeel = (index: number): Find | null => {
        const said = readFeel(words.slice(index));
        if (said) return feeling(said);
        const state = genreAt(index) === 0 ? readState(words.slice(index)) : null;
        return state && describesNext(index + state.length) ? feeling(state) : null;
    };

    // "that people love so much": the best liked first.
    const findLoved = (index: number): Find | null => {
        const match = words.slice(index).join(' ').match(/^(?:(?:that |which )?(people|ppl|everyone|everybody|critics|the internet)(?: (?:really|just|all|actually|absolutely))* (?:l[o0]+ves?|l[o0]+ved|adores?|(?:is |are )?obsess(?:ed)?(?: with| over)?|raves? about|(?:can't|cant|can not|never) stop talking about|talks? about|recommends?)(?: (?:(?:so|os|to|too|very|really) (?:much|death)|a lot))?|highly loved|well loved|beloved|masterpieces?|must-? ?see|must-? ?watch|critically acclaimed)(?= |$)/);
        return match ? { length: match[0].split(' ').length, id: 'sort', label: 'Loved by many', weak: !['people', 'ppl'].includes(match[1]), apply: ({ filters }) => Object.assign(filters, { sort: 'rating' }) } : null;
    };

    // "kinda recent", "not too old"
    const findLately = (index: number): Find | null => {
        const match = words.slice(index).join(' ').match(/^(?:(?:(?:kinda|kind of|sorta|sort of|somewhat|pretty|fairly|relatively|semi) )+(?:recent|new|newer|modern)|(?:not|nothing) (?:(?:that|too|super|so) )?(?:old|ancient)|recent-?ish|new-?ish|(?:from |in |of )?(?:the )?(?:more )?recent years)(?= |$)/);
        if (match) return years(thisYear - LATELY, null, match[0].split(' ').length);
        return parsed.filters.feels && ['recent', 'recently', 'newer', 'modern'].includes(at(index)) ? years(thisYear - LATELY, null, 1, true) : null;
    };

    const findTopic = (index: number): Find | null => {
        for (let size = longestTopic; size > 0; size--) {
            const topic = phrase(index, size).length > 0 ? topicOf(phrase(index, size)) : null;
            if (topic === null) continue;
            return {
                length: size,
                weak: true,
                id: `about-${topic}`,
                label: `About ${topic}`,
                apply: (parsed) => {
                    if (!parsed.about.includes(topic)) parsed.about.push(topic);
                },
            };
        }
        return null;
    };

    const FINDERS = [findSeen, findFeel, findLoved, findLately, findNot, findRating, findYears, findLength, findAge, findGenre, findKind, findPlace, findTopic];
    const find = (index: number): Find | null => {
        for (const finder of FINDERS) {
            const found = finder(index);
            if (found) return found;
        }
        const sort = findSort(index);
        return sort && describesNext(index + sort.length) ? sort : null;
    };

    // "brad pitt and edward norton": as many words as there are up to the next thing that means something.
    const PERSON_END = new Set(['from', 'in', 'about', 'with', 'directed', 'by', 'where', 'that', 'starring', 'but', 'like', 'set', 'movie', 'movies', 'film', 'films', 'which', 'who', 'under', 'over', 'before', 'after', 'since']);
    const readPeople = (index: number): { names: string[], length: number } => {
        const names: string[] = [];
        let current: number[] = [];
        let i = index;
        const close = () => {
            if (current.length > 0) names.push(text.slice(tokens[current[0]].start, tokens[current[current.length - 1]].end).replace(/['’]s$/, ''));
            current = [];
        };
        for (; i < words.length; i++) {
            if (['and', '&', ',', 'or'].includes(at(i))) {
                // "with brad pitt and a dog" is no second person.
                if (current.length === 0 || i + 1 >= words.length || ARTICLES.has(at(i + 1)) || PERSON_END.has(at(i + 1)) || find(i + 1)) break;
                close();
                continue;
            }
            if (PERSON_END.has(at(i))) break;
            const found = find(i);
            // Names may hold such a word ("Jennifer Love Hewitt"), but not end the first one with it.
            if (found && current.length !== 1) break;
            if (found && (!found.weak || found.id === 'kind' || found.id.startsWith('genre') || current.length === 0)) break;
            current.push(i);
        }
        close();
        return { names, length: i - index };
    };

    const parsed: Parsed = { text, filters: {}, people: [], like: null, about: [], rest: '', understood: [], complete: false, guess: null };
    const used: (Find | 'filler' | null)[] = words.map(() => null);
    let strong = false;

    const take = (index: number, found: Find) => {
        for (let i = index; i < index + found.length; i++) used[i] = found;
        strong ||= !found.weak;
        found.apply?.(parsed);
        const known = parsed.understood.findIndex(({ id }) => id === found.id);
        const entry = { id: found.id, label: found.label, start: tokens[index].start, end: tokens[index + found.length - 1].end };
        if (known === -1) {
            parsed.understood.push(entry);
        } else {
            parsed.understood[known] = { ...entry, start: Math.min(entry.start, parsed.understood[known].start), end: Math.max(entry.end, parsed.understood[known].end) };
        }
    };

    const person = (index: number, lead: number, role: Role): number => {
        const { names, length: count } = readPeople(index + lead);
        if (names.length === 0) return 0;
        names.forEach((name) => parsed.people.push({ name, role }));
        take(index, {
            length: lead + count,
            id: `person-${names.join('-')}`,
            label: `${role === 'director' ? 'Directed by' : role === 'cast' ? 'With' : 'By or with'} ${names.join(' and ')}`,
        });
        return lead + count;
    };

    // The words before this one are all understood, and there are some.
    const follows = (index: number) => {
        for (let i = index - 1; i >= 0; i--) {
            if (used[i] === null) return isNoun(at(i));
            if (used[i] !== 'filler') return true;
            if (isNoun(at(i))) return true;
        }
        return false;
    };

    const cleanTitle = (from: number, to: number) => text.slice(tokens[from].start, tokens[to - 1].end).replace(/[.?!]+$/, '');

    for (let index = 0; index < words.length;) {
        const word = at(index);
        const opens = index === 0;

        // "…or something, like i want some…" compares with nothing.
        if (word === 'like' && /^(?:i (?:want|wanna|need|would|just|really)|i'?[dm]|(?:some|sum) shit|something (?:that|i|to)|really|super|you know|(?:that|this|these|those) (?:come|comes|coming|pop|pops|show|shows|would|exist|please|pls)) /.test(`${words.slice(index + 1, index + 4).join(' ')} `)) {
            used[index++] = 'filler';
            continue;
        }
        // "sad and haunting", "like arrival but more depressing"
        if ((parsed.filters.feels || parsed.like) && ['and', 'but', 'or', ',', 'also', 'even'].includes(at(index - 1)) && genreAt(index) === 0 && !readFeel(words.slice(index))) {
            const state = readState(words.slice(index));
            if (state) {
                take(index, feeling(state));
                index += state.length;
                continue;
            }
        }

        // "movies like arrival", "similar to inception"
        const like = ['similar to', 'just like', 'kind of like', 'sort of like', 'along the lines of', 'in the style of', 'reminds me of'].find((mark) => phrase(index, mark.split(' ').length) === mark) ?? (word === 'like' && follows(index) ? 'like' : null);
        if (like) {
            const start = index + like.split(' ').length;
            let end = start + 1;
            while (end < words.length && at(end) !== 'but' && at(end) !== ',' && !(findYears(end) && !findYears(end)!.weak) && !(findLength(end) && !findLength(end)!.weak) && !(at(end) === 'with' && end - start >= 1 && !ARTICLES.has(at(end + 1)))) end++;
            if (start < words.length) {
                parsed.like = cleanTitle(start, end);
                take(index, { length: end - index, id: 'like', label: `Like ${parsed.like}` });
                index = end;
                if (at(index) === 'but') used[index++] = 'filler';
                continue;
            }
        }

        // "directed by nolan", "starring tom hanks", "with brad pitt", "by tarantino"
        const directed = ['directed by', 'director', 'made by', 'a film by', 'from director', 'by director'].find((mark) => phrase(index, mark.split(' ').length) === mark);
        const starring = ['starring', 'featuring', 'played by', 'stars', 'actor', 'actress'].find((mark) => phrase(index, mark.split(' ').length) === mark);
        if (directed && (directed !== 'director' || opens)) {
            const count = person(index, directed.split(' ').length, 'director');
            if (count > 0) {
                index += count;
                continue;
            }
        }
        if (starring && (starring !== 'stars' || follows(index))) {
            const count = person(index, starring.split(' ').length, 'cast');
            if (count > 0) {
                index += count;
                continue;
            }
        }
        if (['with', 'by', 'from'].includes(word) && (follows(index) || opens && word !== 'from') && !ARTICLES.has(at(index + 1)) && !find(index) && !find(index + 1)) {
            const count = person(index, 1, word === 'with' ? 'cast' : word === 'by' ? 'director' : 'any');
            if (count > 0) {
                index += count;
                continue;
            }
        }

        // "movie about a heist", "that movie where he's stuck on mars": the rest is what happens in it.
        const story = ['set in', 'set on', 'set during', 'in which', 'about', 'where', 'when', 'involving', 'that takes place in', 'with', 'in', 'on', 'who', 'whose'].find((mark) => phrase(index, mark.split(' ').length) === mark);
        const known = find(index);
        // Somebody who talks about a feeling goes on talking: "in" and "with" start no story there.
        const loose = ['with', 'in', 'on', 'who', 'whose', 'when'].includes(story ?? '') && parsed.filters.feels !== undefined;
        if (story && !loose && follows(index) && !(known && !known.weak)) {
            const mark = story.split(' ').length;
            let end = index + mark;
            const parts: string[] = [];
            let run: string[] = [];
            const close = () => {
                if (run.length > 0 && run.length <= 3) parts.push(run.join(' '));
                else parts.push(...run);
                run = [];
            };
            const STORY_END = new Set(['with', 'starring', 'directed', 'by', 'featuring']);
            while (end < words.length) {
                const strongFind = [findYears, findLength, findRating, findSeen, findFeel, findLoved, findLately].map((finder) => finder(end)).find((found) => found && !found.weak);
                if (strongFind) break;
                if (end > index + mark && STORY_END.has(at(end)) && !ARTICLES.has(at(end + 1)) && !findTopic(end + 1) && words.length - end > 2) break;
                const topic = findTopic(end);
                if (topic) {
                    close();
                    parts.push(topic.id.slice('about-'.length));
                    end += topic.length;
                    continue;
                }
                const plain = at(end).replace(/'(s|re|ve|ll|d|t)$/, '');
                if (at(end) === ',' || STORY_STOP.has(plain) || plain.length < 2) close();
                else run.push(plain);
                end++;
            }
            close();
            const found = [...new Set(parts)].filter((part) => !parsed.about.includes(part));
            if (found.length > 0) {
                parsed.about.push(...found);
                take(index, { length: end - index, id: `about-${found.join('-')}`, label: `About ${found.join(', ')}`, weak: ['with', 'in', 'on', 'who', 'whose'].includes(story) });
                index = end;
                continue;
            }
        }

        if (known) {
            take(index, known);
            index += known.length;
            continue;
        }
        if (FILLER.has(word) || word === ',') used[index] = 'filler';
        index++;
    }

    // Anywhere else only next to words that were clear, since a lone odd word is more likely a title.
    if (parsed.understood.length > 0) {
        used.forEach((state, index) => {
            const meant = state === null ? misspelled(at(index)) : null;
            if (!meant) return;
            const genres = GENRE_WORDS[meant];
            take(index, {
                length: 1,
                weak: true,
                id: `genre-${genres.join('-')}`,
                label: genres.map(genreLabel).join(' + '),
                apply: ({ filters }) => {
                    filters.genres = [...new Set([...filters.genres ?? [], ...genres])];
                },
            });
        });
    }

    if (parsed.filters.feels) {
        used.forEach((state, index) => {
            if (state === null && (CHATTER.has(at(index)) || readState([at(index)]))) used[index] = 'filler';
        });
    }

    const open = used.map((state, index) => state === null ? index : -1).filter((index) => index !== -1);
    // "tarantino's movies", "nolan's best"
    parsed.rest = open.map((index) => text.slice(tokens[index].start, tokens[index].end)).join(' ').replace(/['’]s$/, '');

    if (parsed.understood.length === 0 || open.length > 0 && !strong && !isDescription(parsed, words)) {
        // Nothing solid: the whole text is a title or a name.
        const guess = parsed.understood.length > 0 && open.length > 1 ? { ...parsed, understood: parsed.understood.sort((a, b) => a.start - b.start) } : null;
        return { ...parsed, guess, filters: {}, about: [], understood: [], rest: text.trim() };
    }
    parsed.complete = open.length === 0;
    parsed.understood.sort((a, b) => a.start - b.start);
    return parsed;
};

const STORY_STOP = new Set('a an the he she it they him her his hers their them i you we us me my our your who whom whose which that this these those there and or but of to in on at by for from into onto out up down off over with without as is are was were be been being am do does did done has have had having gets get got goes go going comes come went will would can could should must may might just only very really so then than when where while why how what if because about after before again all any some no not one two guy man woman girl boy person people someone somebody something thing things movie film show series named called kind like ends end tries try trying wants want find finds takes take makes make play plays playing keep keeps lot other each every during between through set place'.split(' '));

// "tarantino movies", "brad pitt 90s": a plain word for the kind next to a name still describes something.
const isDescription = (parsed: Parsed, words: string[]) => {
    const plural = ['movies', 'films', 'flicks', 'shows', 'comedies', 'thrillers', 'dramas', 'westerns', 'musicals', 'documentaries', 'romcoms', 'mysteries', 'cartoons'];
    return parsed.understood.length > 0 && (words.some((word) => plural.includes(word)) || parsed.filters.from !== undefined && parsed.understood.every(({ id }) => id === 'years' || id === 'kind'));
};

// Takes one understood part back out of the text.
export const withoutPart = (text: string, { start, end }: Pick<Understood, 'start' | 'end'>) => (
    `${text.slice(0, start)} ${text.slice(end)}`.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '').replace(/^(?:and|with|from|in|by|but)\s+/i, '').replace(/\s+(?:and|with|from|in|by|but|the)$/i, '')
);

