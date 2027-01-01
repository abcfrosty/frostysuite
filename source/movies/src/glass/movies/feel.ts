// What a film does to you, in the words people use for it: "something that wrecks me", "i wanna laugh".

export type Feel = 'sad' | 'stay' | 'twist' | 'happy' | 'funny' | 'tense' | 'scary' | 'cozy' | 'inspire' | 'love' | 'dark' | 'awe' | 'nostalgia';

type Entry = {
    id: Feel,
    label: string,
    // What to say about a film when nothing better is known.
    word: string,
    // To find more with: words TMDB uses for it, and the genres it comes in (any of them) or never does.
    keywords: string[],
    genres: string[],
    not: string[],
    // After "make me", "i want to be", "something" and the like.
    states: string,
    // Clear without anything around them.
    phrases: string,
};

export const FEELS: Entry[] = [
    {
        id: 'sad', label: 'Very sad', word: 'Sad',
        keywords: ['tearjerker', 'grief', 'tragedy', 'loss of loved one', 'terminal illness', 'tragic love', 'heartbreak', 'death of child', 'dying and death', 'melancholy'],
        genres: ['drama'], not: ['horror', 'comedy', 'action', 'reality', 'documentary'],
        states: 'sad|sadder|sadness|cry|sob|weep|bawl|depressed|depressing|heartbroken|heartbreaking|devastated|devastating|emotional|miserable|tragic|broken|hurt|gut-?wrenching|tear-?jerker|tears|shit to cry to',
        phrases: 'tear-?jerkers?|(?:good|ugly) cry|ugly cry|bawl my eyes out|cry my eyes out|breaks? my heart|(?:wrecks?|destroys?|ruins?|breaks?|devastates?) (?:me|us)|rips? my heart out|in my feels|(?:i|we)(?:\'?ll| will| would)? (?:end up )?(?:cry|crying|sob|sobbing)|heart-?breaking|gut-?wrenching|heart-?wrenching|soul-?crushing',
    },
    {
        id: 'stay', label: 'Stays with you', word: 'Stays with you',
        keywords: ['philosophical', 'existentialism', 'meaning of life', 'thought-provoking', 'mortality', 'self-discovery', 'loneliness', 'memory'],
        genres: ['drama', 'scifi', 'mystery'], not: ['horror', 'family', 'reality', 'action'],
        states: 'think|thinking|haunted|haunting|deep(?! (?:sea|space|blue|water|state|web))|meaningful|profound|question everything|question my life|philosophical|thoughtful|thought-?provoking',
        phrases: '(?:think|thinking) about (?:it |this |that |them )?(?:for|all|after|the next|every|a lot|days|weeks|forever)(?: (?:a|the|few|couple|many|of|long|some))*(?: (?:days|day|weeks|week|months|years|time|while|after|afterwards|ever|night|life|credits|my))*|(?:sticks?|stays?|lives?|living) (?:with (?:me|you|us)|in (?:my|your) (?:head|mind)(?: rent free)?)(?: for (?:days|weeks|months|years|ever|a while|a long time))?|(?:can\'?t|cannot|never|couldn\'?t|won\'?t) (?:stop thinking|forget|get over)(?: about)?(?: it)?|thought-?provoking|chang(?:es?|ed) (?:my|your) life|haunts? me|life-?changing',
    },
    {
        id: 'twist', label: 'Bends your mind', word: 'Bends your mind',
        keywords: ['plot twist', 'nonlinear timeline', 'mind-bending', 'mindfuck', 'surrealism', 'time loop', 'unreliable narrator', 'parallel universe', 'psychological thriller'],
        genres: ['scifi', 'mystery', 'thriller'], not: ['family', 'reality', 'documentary'],
        states: 'confused|confusing|mind-?blown|trippy|mindfucked|mind-?fuck|mind-?bending|mind-?blowing|weird',
        phrases: 'mind-? ?(?:fucks?|benders?|bending|blowing)|(?:blows?|fucks? with|mess(?:es)? with|fucks?|bends?) my (?:mind|head|brain)|crazy (?:plot )?twists?|insane (?:plot )?twists?|what the fuck did i just watch|wtf did i just watch',
    },
    {
        id: 'happy', label: 'Feels good', word: 'Feels good',
        keywords: ['feel-good', 'feelgood', 'uplifting', 'friendship', 'cheerful', 'optimism', 'joy'],
        genres: ['comedy', 'family', 'music'], not: ['horror', 'war', 'crime', 'thriller', 'reality'],
        states: 'happy|happier|joyful|smile|uplifted|uplifting|cheerful|feel-?good',
        phrases: 'makes? (?:me|us) feel (?:so |really |a bit |a little )?(?:good|better|alive)|feel-? ?good|cheers? (?:me|us) up|lifts? (?:my|our) (?:mood|spirits)|puts? (?:me|us) in a good mood|picks? me up|brightens? my day|uplifting',
    },
    {
        id: 'funny', label: 'Makes you laugh', word: 'Very funny',
        keywords: ['satire', 'parody', 'slapstick comedy', 'buddy comedy', 'dark comedy', 'absurdism', 'hilarious'],
        genres: ['comedy'], not: ['horror', 'war', 'reality', 'family'],
        states: 'laugh|laughing|laughs|piss myself|die laughing',
        phrases: '(?:cracks?) (?:me|us) up|laugh my ass off|laugh out loud|(?:good|big) laugh|piss myself(?: laughing)?|dying of laughter|die laughing',
    },
    {
        id: 'tense', label: 'On edge', word: 'Keeps you on edge',
        keywords: ['suspense', 'intense', 'survival', 'race against time', 'hostage', 'cat and mouse', 'paranoia'],
        genres: ['thriller', 'crime'], not: ['family', 'animation', 'comedy', 'reality'],
        states: 'stressed|stressful|anxious|nervous|tense|intense|sweat|gripping|gripped|on edge|nail-?biting',
        phrases: '(?:on )?(?:the )?edge of (?:my|your) seat|stress(?:es)? (?:me|us) out|heart (?:racing|pounding)|gives? me anxiety|nail-?biting|adrenaline(?: rush)?|keeps? me on edge',
    },
    {
        id: 'scary', label: 'Scares you', word: 'Scary',
        keywords: ['jump scare', 'supernatural horror', 'haunted house', 'demonic possession', 'psychological horror', 'terror'],
        genres: ['horror'], not: ['comedy', 'family'],
        states: 'scared|terrified|terrifying|afraid|creeped out|freaked out|scared shitless|shit myself|scream|screaming|nightmares',
        phrases: '(?:scares?|terrif(?:y|ies)|freaks?|creeps?) (?:the (?:shit|fuck|hell|crap) out of )?(?:me|us)(?: (?:shitless|out|to death))?|gives? me nightmares|(?:can\'?t|won\'?t|not) (?:be able to )?sleep(?: after| tonight)*|shit my pants',
    },
    {
        id: 'cozy', label: 'Cozy', word: 'Warm and easy',
        keywords: ['cozy', 'heartwarming', 'slice of life', 'wholesome', 'small town', 'family relationships', 'gentle'],
        genres: ['family', 'comedy', 'animation', 'romance'], not: ['horror', 'war', 'crime', 'thriller', 'reality'],
        states: 'cozy|cosy|comfy|comforted|comforting|warm|relaxed|relaxing|calm|calming|chill|wholesome|peaceful|soothing|heart-?warming',
        phrases: 'turn (?:my|our) brains? off|rainy day|comfort (?:movies?|films?|shows?|watch)|heart-?warming|warms? my heart|under a blanket|wind down|(?:fall|falling) asleep to|hug',
    },
    {
        id: 'inspire', label: 'Inspires you', word: 'Gets you going',
        keywords: ['inspirational', 'underdog', 'overcoming adversity', 'based on true story', 'perseverance', 'triumph', 'hope'],
        genres: ['drama', 'biography', 'sport'], not: ['horror', 'reality'],
        states: 'inspired|inspiring|inspirational|motivated|motivating|motivational|hopeful|pumped|hyped|unstoppable|empowered',
        phrases: 'get off my ass|chase my dreams|gives? me (?:hope|motivation)|believe in myself|change my ways|inspires? me|motivates? me',
    },
    {
        id: 'love', label: 'Falls in love', word: 'A love story',
        keywords: ['falling in love', 'love', 'romance', 'soulmates', 'forbidden love', 'first love', 'star crossed lovers'],
        genres: ['romance'], not: ['horror', 'reality'],
        states: 'in love|butterflies|lovey dovey|fall in love|swoon|romantic',
        phrases: '(?:fall|falling) in love|believe in love|butterflies|hopeless romantic|makes? me want a (?:girlfriend|boyfriend)',
    },
    {
        id: 'dark', label: 'Dark', word: 'Dark',
        keywords: ['disturbing', 'nihilism', 'psychological', 'moral ambiguity', 'bleak', 'violence', 'obsession'],
        genres: ['crime', 'thriller', 'horror', 'drama'], not: ['family', 'comedy', 'animation', 'reality'],
        states: 'disturbed|disturbing|uncomfortable|unsettled|unsettling|fucked up|messed up|dark|darker|bleak|hopeless|traumatized|traumatised|empty|empty inside|gritty|twisted',
        phrases: '(?:fucked|messed) up|fucks? (?:me|us) up|mess(?:es)? (?:me|us) up|traumati[sz]es? me|disturbing|unsettling',
    },
    {
        id: 'awe', label: 'Blows you away', word: 'Looks incredible',
        keywords: ['epic', 'visually stunning', 'spectacle', 'breathtaking', 'outer space', 'exploration', 'fantasy world'],
        genres: ['adventure', 'scifi', 'fantasy'], not: ['horror', 'comedy', 'reality'],
        states: 'blown away|amazed|epic|goosebumps|chills|speechless|beautiful|stunning|breathtaking',
        phrases: 'blows? (?:me|us) away|visually (?:stunning|beautiful|insane|amazing|incredible)|goosebumps|gives? me chills|breathtaking|jaw-?dropping|looks? (?:insane|incredible|beautiful|gorgeous)|beautiful (?:visuals|to look at|shots|cinematography)',
    },
    {
        id: 'nostalgia', label: 'Takes you back', word: 'Takes you back',
        keywords: ['nostalgic', 'nostalgia', 'coming of age', 'childhood', 'growing up', 'childhood friends', 'summer'],
        genres: ['drama', 'comedy', 'family', 'adventure'], not: ['horror', 'war', 'reality'],
        states: 'nostalgic|nostalgia|like a kid(?: again)?|like a child(?: again)?',
        phrases: 'like a kid again|(?:my|our) childhood|miss (?:being|my) (?:a kid|young|childhood)|nostalgic|good old days|takes? me back',
    },
];

const byId = new Map<string, Entry>(FEELS.map((entry) => [entry.id, entry]));

export const getFeel = (id: string) => byId.get(id);
export const isFeel = (id: string): id is Feel => byId.has(id);

const MORE = '(?:(?:so|very|really|rlly|extremely|extremley|extremly|super|insanely|incredibly|absolutely|completely|fucking|fuckin|hella|mad|all|kinda|kind of|a little|a bit|a lot|lil|more|just|truly|genuinely|actually|even|damn|too|like|a|good|the|deeply|pretty|feeling|feel|be) )*';
const WANT = '(?:(?:i|we) )?(?:just )?(?:really )?(?:want|wanna|wana|need|gotta|trying|tryna|would like|i\'?d like|would love)(?: (?:me|us))?(?: something| some shit| sum| smth| a (?:movie|film|show))?(?: (?:that|thats|that\'s|to|will|would))*(?: (?:be|feel|get|have|end up))*(?: left)?';
const MAKE = '(?:make|makes|making|made|leave|leaves|leaving|get|gets|got|have|has|keep|keeps) (?:me|us|you|u|someone|people)(?: (?:be|feel|wanna|want to))*';
const MOOD = '(?:in (?:a|the) mood (?:for|to)|feel like|down for)(?: something)?(?: that\'?s)?';
const THING = '(?:something|sumn|smth|anything|some shit|shit|stuff|a (?:movie|film|show)|movies?|films?|shows?)(?: (?:that|which|thats|that\'s|is|are|will|would|be|can|it))*';
type Patterns = { id: Feel, strong: RegExp, weak: RegExp, bare: RegExp };

const PATTERNS: Patterns[] = FEELS.map(({ id, states, phrases }) => ({
    id,
    strong: new RegExp(`^(?:(?:(?:${WANT}|${MAKE}|${MOOD}) ${MORE}(?:${states})|${phrases})(?: (?:as (?:fuck|hell)|af|inside|so much|a lot|too))*)(?= |$)`),
    // "something sad": also how films are called, so this alone proves nothing.
    weak: new RegExp(`^${THING} ${MORE}(?:${states})(?= |$)`),
    bare: new RegExp(`^${MORE}(?:${states})(?: as (?:fuck|hell)| af)?(?= |$)`),
}));

export type FoundFeel = { id: Feel, length: number, weak: boolean };

const countWords = (text: string) => text.split(' ').length;
const LONGEST = 22;

// Reads a feeling at the start of these words. The longest reading is what was meant.
export const readFeel = (words: string[]): FoundFeel | null => {
    const text = words.slice(0, LONGEST).join(' ');
    let best: FoundFeel | null = null;
    PATTERNS.forEach(({ id, strong, weak }) => {
        const [clear, loose] = [strong.exec(text), weak.exec(text)];
        const found = clear ?? loose;
        if (!found || found[0].length === 0) return;
        const length = countWords(found[0].trim());
        if (best === null || length > best.length || length === best.length && best.weak && clear !== null) best = { id, length, weak: clear === null };
    });
    return best;
};

// "sad" in front of "movies", or right after another one: "sad and haunting".
export const readState = (words: string[]): FoundFeel | null => {
    const text = words.slice(0, LONGEST).join(' ');
    for (const { id, bare } of PATTERNS) {
        const found = bare.exec(text);
        if (found) return { id, length: countWords(found[0].trim()), weak: true };
    }
    return null;
};
