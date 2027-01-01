import { useSyncExternalStore } from 'react';
import { COMPANION_URL, companion } from 'stremio/glass/companion';
import { PlayerSession, getPlayerSession, subscribePlayerSession } from 'stremio/glass/player/session';
import createFollower, { FollowStatus, Shared } from './follow';
import showLayer from './layer';
import { clearPointers, removePointer, sendPointer, showPointer, stopPointer } from './pointers';
import createPosition from './position';
import openSocket, { LinkSocket } from './socket';

// Phone remote and watch together. Lives outside React, because the menu that shows it comes and goes.
// Nothing here runs before the person switches one of them on.

export type What = 'phone' | 'together';
export type LinkAddress = { kind: 'home' | 'private' | 'anywhere', address: string, url: string, qr: { size: number, path: string } | null };
export type Door = { code: string, links: LinkAddress[] } | null;
// The color is a small number, the same on every screen. Older copies of the companion don't send it.
export type Friend = { id: number, name: string, color?: number, busy: boolean };
export type Chat = { n: number, id: number, name: string, color?: number, text: string, mine: boolean };
export type Reaction = { id: number, name: string, e: number };
export type Joined = {
    connected: boolean,
    // Whether the host's companion knows chat and pointers.
    can: boolean,
    paused: boolean,
    status: FollowStatus,
    film: Pick<Shared, 'title' | 'subtitle' | 'type' | 'metaId' | 'videoId' | 'durationMs'> | null,
};

export type LinkState = {
    phone: Door,
    together: Door,
    phones: number,
    friends: Friend[],
    joined: Joined | null,
    // A link that was opened and waits for a yes.
    invite: { url: string, from: string } | null,
    reactions: Reaction[],
    // Whether the companion on this PC knows chat and pointers.
    can: boolean,
    // Whether it can make a link that works over the internet.
    canGoAnywhere: boolean,
    chats: Chat[],
    // The ones that are over the picture right now.
    bubbles: Chat[],
    // My own pointer is shown to the others.
    pointing: boolean,
    notice: string | null,
};

const REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];
const LONGEST_CHAT = 300;
const KEPT_CHATS = 50;
const BUBBLE = 8000;
// The id of the person whose film it is.
const HOST = 0;
const COLORS = ['#9adcff', '#ffb36b', '#a8f0a0', '#ff9ecb', '#d0b3ff', '#ffe27a', '#7df0dc', '#ff9a8f', '#b9c7ff', '#dff58a', '#e6c3a5', '#f3a6ff', '#8fb8ff'];
const TICK = 100;
const nothingToDo = () => undefined;
const REPORT = 2000;
const NAME_KEY = 'glass-link-name';
const ENDED: Record<string, string> = {
    wrong: 'That link is not valid any more. Ask for a new one.',
    wait: 'Too many wrong tries. Wait ten minutes.',
    full: 'Too many people are connected already.',
    off: 'The host has ended it.',
};
const CLOSED: Record<string, string> = {
    gone: 'The connection closed because the app was away.',
    idle: 'The connection closed because nothing played for a long time.',
    guessing: 'Somebody tried to guess the code, so the connection was closed. Start again for a new code.',
};

let state: LinkState = { phone: null, together: null, phones: 0, friends: [], joined: null, invite: null, reactions: [], can: false, canGoAnywhere: false, chats: [], bubbles: [], pointing: false, notice: null };
const listeners = new Set<() => void>();

const set = (changes: Partial<LinkState>) => {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
    // The layer over the picture is only made once there is something to connect.
    if (state.phone || state.together || state.joined || state.invite || state.notice) showLayer();
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getLink = () => state;
const useLink = () => useSyncExternalStore(subscribe, getLink);

let noticeTimer: ReturnType<typeof setTimeout>;
const notify = (notice: string, time = 5000) => {
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => set({ notice: null }), time);
    set({ notice });
};

let reactionId = 0;
const showReaction = (name: string, e: number) => {
    if (REACTIONS[e] === undefined) return;
    const id = ++reactionId;
    set({ reactions: [...state.reactions.slice(-11), { id, name, e }] });
    setTimeout(() => set({ reactions: state.reactions.filter((reaction) => reaction.id !== id) }), 3000);
};

// What everybody shares: who did what, chat and pointers.

const colorOf = ({ id, color }: { id: number, color?: number }) => COLORS[(color ?? id) % COLORS.length];

type Deed = 'play' | 'pause' | 'seek' | 'speed';

const DEEDS: Record<Deed, string> = { play: 'pressed play', pause: 'paused', seek: 'moved to another moment', speed: 'changed the speed' };
const noteDeed = (mine: boolean, name: string, what: Deed) => {
    if (DEEDS[what] === undefined) return;
    if (!mine) notify(`${name} ${DEEDS[what]}`);
    // Only what surprises: that it was not just for this screen.
    else if (what === 'play' || what === 'pause') notify(`You ${DEEDS[what]} for everybody`, 2500);
};

// My id among the others. The host has a fixed one, a friend gets a new one with every connection.
let me = HOST;

// The other end may be somebody's PC far away, so nothing it sends is taken as it comes.
const readName = (name: unknown) => String(name ?? '').slice(0, 24);
const readColor = (color: unknown) => Number.isSafeInteger(color) && (color as number) >= 0 ? color as number : undefined;

const readChat = (message: any): Chat | null => {
    if (!Number.isSafeInteger(message?.n) || !Number.isSafeInteger(message.id) || typeof message.text !== 'string') return null;
    const { n, id } = message;
    const text = [...message.text].slice(0, LONGEST_CHAT).join('');
    return { n, id, name: readName(message.name), color: readColor(message.color), text, mine: id === me || state.chats.some((chat) => chat.mine && chat.n === n && chat.text === text) };
};

const addChat = (message: any) => {
    const chat = readChat(message);
    if (chat === null || state.chats.some(({ n }) => n === chat.n)) return;
    set({ chats: [...state.chats, chat].slice(-KEPT_CHATS), bubbles: [...state.bubbles, chat].slice(-4) });
    setTimeout(() => set({ bubbles: state.bubbles.filter((bubble) => bubble !== chat) }), BUBBLE);
};

// Everything that is still known, after joining or after the line was gone.
const setChats = (list: unknown) => {
    if (Array.isArray(list)) set({ chats: list.slice(-KEPT_CHATS).map(readChat).filter((chat) => chat !== null) });
};

const onPoint = ({ id, name, color, x, y }: any) => {
    if (!samePicture() || !Number.isSafeInteger(id) || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
    showPointer({ id, name: readName(name), color: colorOf({ id, color: readColor(color) }), x, y });
};

// Pointing only means something while the same picture is on.
const samePicture = () => state.joined === null || state.joined.status === 'together' || state.joined.status === 'catching';

const onShared = (message: any) => {
    switch (message.t) {
        case 'react': showReaction(message.name, message.e); break;
        case 'chat': addChat(message); break;
        case 'chats': setChats(message.list); break;
        case 'point': onPoint(message); break;
        case 'away': removePointer(message.id); break;
    }
};

// Friends ask the host's companion, the host's app tells its own.
const tell = (kind: string, details: object = {}) => {
    if (state.joined !== null) return friendSocket?.send({ do: kind, ...details }) ?? false;
    return app?.send({ t: kind, ...details }) ?? false;
};

const endParty = () => {
    stopPointer();
    clearPointers();
    set({ chats: [], bubbles: [], pointing: false });
};

// A little stricter than the companion, which silently drops what is too much.
const chatTimes: number[] = [];
const sendChat = (text: string) => {
    const plain = text.replace(/\s+/g, ' ').trim().slice(0, LONGEST_CHAT);
    if (plain === '') return false;
    const now = performance.now();
    while (chatTimes.length > 0 && now - chatTimes[0] > 10000) chatTimes.shift();
    if (chatTimes.length >= 4) {
        notify('That was a lot at once. Wait a moment.');
        return false;
    }
    if (!tell('chat', { text: plain })) {
        notify('Not connected right now, so it was not sent.');
        return false;
    }
    chatTimes.push(now);
    return true;
};

const setPointing = (pointing: boolean) => {
    if (pointing) {
        sendPointer({
            point: (place) => {
                if (samePicture() && (state.joined !== null || state.friends.length > 0)) tell('point', place);
            },
            away: () => {
                tell('away');
            },
        });
    } else {
        stopPointer();
    }
    set({ pointing });
};

// Whether anybody is there to talk to, and whether the companion in between knows how.
const canTalk = ({ joined, together, friends, can }: LinkState) => {
    return joined !== null ? joined.connected && joined.can : together !== null && friends.length > 0 && can;
};

// The host's side: tells the companion what plays, and does what comes back.

let app: LinkSocket | null = null;
let stopHosting: () => void = nothingToDo;

const host = () => {
    if (app !== null) return;
    const position = createPosition();
    let sentAt = 0;
    let sentKey = '';
    // Taps on "10 seconds" come faster than the player reports, so they add up here.
    let going: { ms: number, until: number } | null = null;
    // What the video did last, and what a guest just asked for, to say who changed something.
    let watched: { key: string, paused: boolean, speed: number, readyAt: number | null } | null = null;
    let asked: { id: number, name: string, what: Deed, until: number } | null = null;
    let lastDeed = { id: HOST, what: '', at: -Infinity };

    const tellDeed = (id: number, name: string, what: Deed) => {
        const now = performance.now();
        // Dragging along the time line is one move, not twenty.
        const again = lastDeed.id === id && lastDeed.what === what && now - lastDeed.at < 1000;
        lastDeed = { id, what, at: now };
        if (again || state.together === null || state.friends.length === 0) return;
        app?.send({ t: 'did', id, what });
        noteDeed(id === HOST, name, what);
    };

    const watch = ({ info }: PlayerSession, read: { ms: number, jumped: boolean }) => {
        const now = performance.now();
        const key = `${info.metaId} ${info.videoId}`;
        if (watched === null || watched.key !== key) watched = { key, paused: info.paused, speed: info.speed, readyAt: null };
        if (!info.buffering) watched.readyAt ??= now;
        // While a film starts and when it ends, the player itself plays, jumps and pauses.
        const byHand = watched.readyAt !== null && now - watched.readyAt > 2000 && (info.durationMs === null || read.ms < info.durationMs - 1000);
        const changed = (what: Deed) => {
            if (asked !== null && asked.what === what && now < asked.until) {
                tellDeed(asked.id, asked.name, what);
                if (what !== 'seek') asked = null;
            } else if (byHand) {
                tellDeed(HOST, 'You', what);
            }
        };
        if (info.paused !== watched.paused) changed(info.paused ? 'pause' : 'play');
        if (info.speed !== watched.speed) changed('speed');
        if (read.jumped) changed('seek');
        watched.paused = info.paused;
        watched.speed = info.speed;
    };

    const report = () => {
        const session = getPlayerSession();
        const read = position.read();
        const now = performance.now();
        if (session === null || read === null) {
            watched = null;
            if (sentKey !== 'nothing' || now - sentAt > REPORT * 5) app?.send({ t: 'nothing' });
            else return;
            sentKey = 'nothing';
            sentAt = now;
            return;
        }
        watch(session, read);
        const { metaId, type, videoId, title, subtitle, durationMs, paused, buffering, speed, volume, muted, captionDelayMs } = session.info;
        // Only these are ever handed over. The video's address stays in the player.
        const facts = { metaId, type, videoId, title, subtitle, durationMs, paused, buffering, speed, volume, muted, captionDelayMs, hasNext: session.controls.next !== null, hasCaptions: session.info.cues !== null };
        const key = JSON.stringify(facts);
        if (key === sentKey && !read.jumped && now - sentAt < REPORT) return;
        sentKey = key;
        sentAt = now;
        app?.send({ t: 'state', ...facts, timeMs: Math.max(0, read.ms) });
    };

    const act = (from: string | null, id: number, ask: { do: string, ms: number, x: number, v: number, on: boolean }) => {
        const session = getPlayerSession();
        if (session === null) return;
        const { controls, info } = session;
        const seek = (ms: number) => {
            const to = Math.min(Math.max(0, ms), info.durationMs ?? Infinity);
            going = { ms: to, until: performance.now() + 1000 };
            controls.seek(to);
        };
        // Said once it really happens, see watch.
        const by = (what: Deed) => {
            if (from !== null) asked = { id, name: from, what, until: performance.now() + 3000 };
        };
        switch (ask.do) {
            case 'play': if (info.paused) by('play'); controls.setPaused(false); break;
            case 'pause': if (!info.paused) by('pause'); controls.setPaused(true); break;
            case 'seek': by('seek'); seek(ask.ms); break;
            case 'skip': seek((going !== null && performance.now() < going.until ? going.ms : controls.getTimeMs()) + ask.ms); break;
            case 'speed': if (info.speed !== ask.x) by('speed'); controls.setSpeed(ask.x); break;
            case 'volume': controls.setVolume(ask.v); if (info.muted && ask.v > 0) controls.setMuted(false); break;
            case 'mute': controls.setMuted(ask.on); break;
            case 'captions': controls.setCaptionDelay(info.captionDelayMs + ask.ms); break;
            case 'next': controls.next?.(); break;
        }
    };

    const socket = openSocket(`${COMPANION_URL.replace('http', 'ws')}/link/app`, {
        onOpen: () => {
            sentKey = '';
            report();
            // The companion may have been closed and opened again in between.
            companion<Doors>('/link/status').then(setDoors, nothingToDo);
        },
        onMessage: (message) => {
            if (message.t === 'do') act(message.from, message.id, message.ask);
            // As somebody's guest, the list of people comes from there.
            else if (message.t === 'people') set(state.joined === null ? { friends: message.friends, phones: message.phones } : { phones: message.phones });
            else if (message.t === 'closed') {
                if (CLOSED[message.why]) notify(CLOSED[message.why]);
                setDoors({ phone: null, together: null });
            } else if (message.t === 'replaced') {
                notify('Another window of the app took over the connection.');
                setDoors({ phone: null, together: null });
            } else if (message.t === 'doors') {
                notify('The link that works anywhere stopped. Make a new one if you still need it.');
                companion<Doors>('/link/status').then(setDoors, nothingToDo);
            } else if (state.joined === null) onShared(message);
        },
    });
    app = socket;
    const unsubscribe = subscribePlayerSession(report);
    const timer = setInterval(report, TICK);
    stopHosting = () => {
        clearInterval(timer);
        unsubscribe();
        socket.close();
        app = null;
        stopHosting = nothingToDo;
    };
};

type Doors = { phone: Door, together: Door, can?: string[], anywhere?: boolean };

// Older copies of the companion answer with an empty door for friends when only the remote is on.
const real = (door: Door | undefined): Door => Array.isArray(door?.links) && door.links.length > 0 ? door : null;

const setDoors = (doors: Doors) => {
    const { can, anywhere } = doors;
    const phone = real(doors.phone);
    const together = real(doors.together);
    // Ended, or a new link: what was said belongs to the ones before.
    if (state.joined === null && together?.code !== state.together?.code) endParty();
    if (phone === null && together === null) {
        stopHosting();
        set({ phone, together, phones: 0, friends: state.joined === null ? [] : state.friends });
        return;
    }
    set({ phone, together, can: can?.includes('chat') === true, canGoAnywhere: anywhere === true });
    host();
};

const start = async (what: What) => {
    if (what === 'together') leave();
    setDoors(await companion<Doors>('/link/start', { what }));
};

// Takes some seconds. The new link comes as one more address of the same door.
const goAnywhere = async () => setDoors(await companion<Doors>('/link/anywhere', {}));

const stop = async (what: What) => {
    try {
        setDoors(await companion<Doors>('/link/stop', { what }));
    } catch {
        // The companion is not running, so nothing is open either.
        setDoors({ phone: null, together: null });
    }
};

// After a reload the companion may still have the door open. A window that already holds it keeps it.
const refresh = async () => {
    if (app !== null) return;
    const doors = await companion<Doors & { app: boolean }>('/link/status');
    if (!doors.app) setDoors(doors);
};

// The friend's side: straight to the host's PC.

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)[\d.]+$/;

// The random names Cloudflare gives, see the companion's tunnel.rs.
const ANYWHERE = /^(?!api\.)[a-z0-9-]+\.trycloudflare\.com$/;

// Only addresses inside a home or private network or those names, so a link on a website can't send the app somewhere else.
const readInvite = (text: string) => {
    try {
        const url = new URL(text.trim());
        const near = PRIVATE.test(url.hostname) || (process.env.DEBUG && url.hostname === '127.0.0.1');
        const code = url.hash.slice(1);
        if (!/^[\w-]{12,20}$/.test(code)) return null;
        if (url.protocol === 'https:' && ANYWHERE.test(url.host)) return { url: url.href, from: 'a friend', socket: `wss://${url.host}/socket`, code };
        return url.protocol === 'http:' && near ? { url: url.href, from: url.host, socket: `ws://${url.host}/socket`, code } : null;
    } catch {
        return null;
    }
};

// Joining it would end the party of the very person who opened it.
const isOwn = (code: string) => state.together !== null && state.together.code === code;
const OWN = 'This is your own link. Send it to a friend.';

const getName = () => localStorage.getItem(NAME_KEY) ?? '';
let friendSocket: LinkSocket | null = null;
let stopFollowing: () => void = nothingToDo;

const join = (text: string, name: string) => {
    const invite = readInvite(text);
    if (invite === null) return false;
    if (isOwn(invite.code)) {
        set({ invite: null });
        notify(OWN);
        return true;
    }
    leave();
    endParty();
    if (state.together !== null) stop('together');
    try {
        localStorage.setItem(NAME_KEY, name.trim());
    } catch {
        // Then it is asked again next time.
    }

    const follower = createFollower((message) => friendSocket?.send(message), (status) => {
        if (state.joined !== null && state.joined.status !== status) set({ joined: { ...state.joined, status } });
    });
    const ping = () => friendSocket?.send({ do: 'ping', c: performance.now() });
    set({ invite: null, joined: { connected: false, can: false, paused: true, status: 'nothing', film: null } });
    const update = (changes: Partial<Joined>) => {
        if (state.joined !== null) set({ joined: { ...state.joined, ...changes } });
    };

    friendSocket = openSocket(invite.socket, {
        onOpen: () => {
            follower.reset();
            friendSocket?.send({ code: invite.code, name: name.trim().slice(0, 24) });
        },
        onLost: () => update({ connected: false }),
        onMessage: (message) => {
            if (message.t === 'hi') {
                if (message.role !== 'friend') {
                    leave();
                    notify('That link is for a phone. Ask for the one under Watch together.');
                    return;
                }
                me = message.id ?? -1;
                update({ connected: true, can: message.can?.includes('chat') === true });
                // A few quick questions first, to learn how the two clocks differ.
                [0, 150, 300, 450, 600].forEach((delay) => setTimeout(ping, delay));
            } else if (message.t === 'pong') {
                follower.pong(message);
            } else if (message.t === 'state' || message.t === 'nothing') {
                const shared: Shared | null = message.t === 'state' ? message : null;
                follower.state(shared);
                const film = shared && { title: shared.title, subtitle: shared.subtitle, type: shared.type, metaId: shared.metaId, videoId: shared.videoId, durationMs: shared.durationMs };
                if (shared !== null && shared.paused !== state.joined?.paused) update({ paused: shared.paused });
                if (JSON.stringify(film) !== JSON.stringify(state.joined?.film)) update({ film });
            } else if (message.t === 'people') {
                set({ friends: message.friends });
            } else if (message.t === 'did') {
                noteDeed(message.id === me, readName(message.name), message.what);
            } else if (message.t === 'no') {
                leave();
                notify(ENDED[message.why] ?? ENDED.off);
            } else {
                onShared(message);
            }
        },
    });
    const ticking = setInterval(follower.tick, TICK);
    const pinging = setInterval(ping, 3000);
    stopFollowing = () => {
        clearInterval(ticking);
        clearInterval(pinging);
        follower.stop();
        friendSocket?.close();
        friendSocket = null;
        stopFollowing = nothingToDo;
    };
    return true;
};

const leave = () => {
    if (state.joined === null) return;
    endParty();
    stopFollowing();
    me = HOST;
    set({ joined: null, friends: [] });
};

// Asks first: the link may come from anywhere.
const invite = async (text: string) => {
    const found = readInvite(text);
    if (found === null) return notify('That is not a link to watch together.');
    // Right after the start this window does not know yet which link is open, but the companion does.
    const doors = state.together === null ? await companion<Doors>('/link/status').catch(() => null) : null;
    if (isOwn(found.code) || doors?.together?.code === found.code) notify(OWN);
    else set({ invite: { url: found.url, from: found.from } });
};

const dismissInvite = () => set({ invite: null });

const react = (e: number) => {
    tell('react', { e });
    if (state.joined === null) showReaction('You', e);
};

// The host's player answers, and everybody follows it, the one who asked included.
const pauseAll = (paused: boolean) => {
    if (state.joined !== null) tell(paused ? 'pause' : 'play');
    else getPlayerSession()?.controls.setPaused(paused);
};

// Where the host's film is in this app.
const filmPath = (film: Joined['film']) => {
    if (film === null || film.metaId === null || film.type === null) return null;
    return `#/detail/${[film.type, film.metaId, film.videoId ?? film.metaId].map(encodeURIComponent).join('/')}`;
};

export { LONGEST_CHAT, REACTIONS, canTalk, colorOf, pauseAll, sendChat, setPointing, getLink, start, goAnywhere, stop, refresh, join, leave, invite, dismissInvite, react, readInvite, getName, filmPath };
export default useLink;
