import type { TroubleKind } from './diagnose';

type Text = {
    title: string,
    // What to do about it, or what it means.
    text: string,
    // One short sentence, for when another source takes over.
    short: string,
};

const getText = (kind: TroubleKind, started: boolean, addonName: string | null): Text => {
    const addon = addonName ?? 'The add-on';
    switch (kind) {
        case 'offline': return {
            title: 'You\'re offline',
            text: 'The video goes on by itself, from the same spot, when the internet is back.',
            short: 'The internet was gone.',
        };
        case 'server-down': return {
            title: 'The streaming server isn\'t running',
            text: 'This source needs Stremio\'s streaming server on this PC. Start it and try again, or choose a source that works without it.',
            short: 'The streaming server isn\'t running.',
        };
        case 'server-refuses': return {
            title: 'The streaming server doesn\'t let this app in',
            text: 'It\'s running, but it turns this app away. Choose a source that works without it, or check its address in the settings.',
            short: 'The streaming server doesn\'t let this app in.',
        };
        case 'dead': return {
            title: 'This link is dead',
            text: 'The file is no longer there. Another source should work.',
            short: started ? 'The link died.' : 'That link was dead.',
        };
        case 'refused': return {
            title: 'This link was refused',
            text: 'The site behind it doesn\'t hand out the file. Often the link is too old: choosing the source again gets a fresh one.',
            short: 'The site refused the link.',
        };
        case 'silent': return {
            title: 'This link doesn\'t answer',
            text: 'The site behind it can\'t be reached right now. Try again in a bit, or take another source.',
            short: started ? 'The link stopped answering.' : 'That link didn\'t answer.',
        };
        case 'addon-silent': return {
            title: `${addon} doesn't answer`,
            text: 'This source comes straight from the add-on, and that can\'t be reached right now. Try again in a bit, or take a source from another add-on.',
            short: `${addon} didn't answer.`,
        };
        case 'format': return {
            title: 'This file can\'t play here',
            text: 'The picture or the sound is in a format this player doesn\'t know. Another source may be in one it does, or open this one in another player.',
            short: 'That format can\'t play here.',
        };
        case 'no-play': return {
            title: 'This source doesn\'t play here',
            text: 'Either the link is dead or the file is in a format this player doesn\'t know. Another source should work.',
            short: 'That source didn\'t play.',
        };
        case 'damaged': return {
            title: 'This file is damaged',
            text: 'The video can\'t be read any further from here. Another source should work.',
            short: 'That file is damaged.',
        };
        case 'no-sharers': return {
            title: 'Nobody is sharing this file right now',
            text: 'It comes from other people\'s computers, and none of them is online. Take a source with more people.',
            short: 'Nobody was sharing that file.',
        };
        case 'stopped': return {
            title: started ? 'The video stopped loading' : 'The video doesn\'t start',
            text: 'The link answers, but no more video comes in. Try again, or take another source.',
            short: started ? 'The video stopped loading.' : 'That source never started.',
        };
        case 'too-short': return {
            title: 'This isn\'t the whole video',
            text: 'The file ends before the spot where you were. Another source should have all of it.',
            short: 'That file was too short.',
        };
        case 'elsewhere': return {
            title: 'This one opens somewhere else',
            text: 'It\'s a link to another website, not a video that plays here.',
            short: 'That was a link to another website.',
        };
        case 'youtube': return {
            title: 'YouTube doesn\'t let this video play here',
            text: 'It was removed, or its owner only allows it on YouTube itself.',
            short: 'YouTube blocked that video.',
        };
        case 'cast': return {
            title: 'The TV doesn\'t answer',
            text: 'The connection to the device you\'re casting to was lost. Try again, or connect to it once more.',
            short: 'The TV didn\'t answer.',
        };
    }
};

export default getText;
