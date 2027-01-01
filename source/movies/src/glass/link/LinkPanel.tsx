import React, { useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { Button } from 'stremio/components';
import useCompanion, { checkCompanion } from 'stremio/glass/companion';
import usePlayerSession from 'stremio/glass/player/session';
import GlassIcon, { Sign } from 'stremio/glass/icons';
import useChat, { openChat } from 'stremio/glass/chat/chat';
import { ChatList } from './Chat';
import useLink, { Door, Friend, Joined, REACTIONS, canTalk, colorOf, filmPath, getName, goAnywhere, join, leave, pauseAll, react, readInvite, refresh, setPointing, start, stop } from './link';
import LivePanel from 'stremio/glass/live/LivePanel';
import useLive from 'stremio/glass/live/live';
import PhonePanel from 'stremio/glass/phone/PhonePanel';
import styles from './LinkPanel.less';

type View = 'friends' | 'screen' | 'phone';

const STATUS: Record<Joined['status'], string> = {
    nothing: 'Waiting for the host to start',
    elsewhere: 'Open the same title',
    catching: 'Catching up…',
    together: '',
};

const explain = (error: unknown) => error instanceof TypeError ? 'That did not work. Close Movies and open it again.' : (error as Error).message;

// The player listens for keys everywhere, so typing stays in here.
const keepKeys = (event: React.KeyboardEvent) => event.stopPropagation();

// Says what it does when the mouse rests on it.
type ToolProps = { sign: Sign, text: string, on?: boolean, main?: boolean, bad?: boolean, disabled?: boolean, onClick: () => void };
const Tool = ({ sign, text, on, main, bad, disabled, onClick }: ToolProps) => (
    <Button className={classNames(styles['tool'], { [styles['on']]: on, [styles['main']]: main, [styles['bad']]: bad })} title={text} aria-label={text} aria-pressed={on} disabled={disabled} onClick={onClick}>
        <GlassIcon name={sign} />
    </Button>
);

const useCopy = (url: string) => {
    const [copied, setCopied] = useState<boolean | null>(false);
    const copy = useCallback(() => {
        navigator.clipboard.writeText(url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }, () => setCopied(null));
    }, [url]);
    return [copied, copy] as const;
};

const ByHand = ({ url }: { url: string }) => <div className={styles['text']}>Copying did not work. Mark it and press Ctrl and C: <span className={styles['value']}>{url}</span></div>;

const Faces = ({ friends, children }: { friends: Friend[], children?: React.ReactNode }) => (
    <div className={styles['faces']}>
        {friends.map(({ id, name, color, busy }) => (
            <div key={id} className={classNames(styles['face'], { [styles['busy']]: busy })} title={busy ? `${name} is loading` : name}>
                <i style={{ backgroundColor: colorOf({ id, color }) }}>{name.trim().slice(0, 1).toUpperCase() || '?'}</i>
                <span>{name}</span>
            </div>
        ))}
        {children}
    </div>
);

// Everybody is here: one row of things to press, and the chat.
const Room = ({ paused, children }: { paused: boolean | null, children?: React.ReactNode }) => {
    const link = useLink();
    return (
        <React.Fragment>
            <div className={styles['tools']}>
                {paused !== null && <Tool sign={paused ? 'play' : 'pause'} text={paused ? 'Play for everybody' : 'Pause for everybody'} main={true} onClick={() => pauseAll(!paused)} />}
                {/* An older companion in between knows neither. */}
                {canTalk(link) && <Tool sign={'pointer'} text={link.pointing ? 'Hide my pointer from the others' : 'Show the others where I point'} on={link.pointing} onClick={() => setPointing(!link.pointing)} />}
                <div className={styles['reactions']}>
                    {REACTIONS.map((reaction, index) => <Button key={reaction} className={styles['reaction']} title={'Send to everybody'} onClick={() => react(index)}>{reaction}</Button>)}
                </div>
                {children}
            </div>
            {canTalk(link) && <ChatList />}
        </React.Fragment>
    );
};

// Where the link for friends works: at home, or anywhere. The second one is made when it is picked.
const Invite = ({ door, small }: { door: NonNullable<Door>, small: boolean }) => {
    const { canGoAnywhere } = useLink();
    const [chosen, setChosen] = useState(0);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const link = door.links[chosen] ?? door.links[0];
    const anywhere = door.links.findIndex(({ kind }) => kind === 'anywhere');
    const [copied, copy] = useCopy(link.url);

    useEffect(() => {
        // Just asked for, so that is the one to copy.
        setChosen(Math.max(0, anywhere));
    }, [anywhere]);

    const pickAnywhere = useCallback(async () => {
        if (anywhere !== -1) return setChosen(anywhere);
        setWorking(true);
        setError('');
        try {
            await goAnywhere();
        } catch (error) {
            setError(explain(error));
        }
        setWorking(false);
    }, [anywhere]);

    if (small) {
        return (
            <React.Fragment>
                <Button className={styles['face']} title={`Copy the link for ${link.kind === 'anywhere' ? 'friends anywhere' : 'friends in your network'}`} onClick={copy}><i className={styles['plus']}><GlassIcon name={copied ? 'check' : 'add'} /></i><span>{copied ? 'Copied' : 'Invite'}</span></Button>
                {copied === null && <ByHand url={link.url} />}
            </React.Fragment>
        );
    }
    return (
        <React.Fragment>
            {(door.links.length > 1 || canGoAnywhere) && <div className={styles['switch']} role={'group'} aria-label={'Where the link works'}>
                {door.links.map(({ kind, address }, index) => kind !== 'anywhere' && (
                    <Button key={address} className={classNames(styles['part'], { [styles['on']]: link.address === address })} title={address} onClick={() => setChosen(index)}><GlassIcon name={kind === 'home' ? 'wifi' : 'link'} />{kind === 'home' ? 'Same Wi-Fi' : 'Private network'}</Button>
                ))}
                {(anywhere !== -1 || canGoAnywhere) && <Button className={classNames(styles['part'], { [styles['on']]: link.kind === 'anywhere' })} title={'Works over the internet and hides your address. Keeping in step goes through Cloudflare, the film does not.'} disabled={working} onClick={pickAnywhere}><GlassIcon name={'globe'} />{working ? 'One moment…' : 'Anywhere'}</Button>}
            </div>}
            <Button className={classNames(styles['button'], styles['main'])} disabled={working} onClick={copy}><GlassIcon name={copied ? 'check' : 'link'} />{copied ? 'Copied' : 'Copy link'}</Button>
            {copied === null && <ByHand url={link.url} />}
            {error !== '' && <div className={styles['text']} role={'alert'}>{error}</div>}
            <div className={styles['hint']}>Your friend opens it and presses Watch along.</div>
        </React.Fragment>
    );
};

const Friends = ({ ask, working }: { ask: (work: () => Promise<unknown>) => void, working: boolean }) => {
    const { together, friends, joined } = useLink();
    const session = usePlayerSession();
    const [address, setAddress] = useState('');
    const [name, setName] = useState(getName);
    const [wrong, setWrong] = useState(false);

    if (joined !== null) {
        const path = filmPath(joined.film);
        const status = joined.connected ? STATUS[joined.status] : 'Connecting…';
        const elsewhere = joined.connected && joined.status === 'elsewhere' && path !== null;
        return (
            <React.Fragment>
                <Faces friends={friends} />
                {elsewhere ? <Button className={classNames(styles['button'], styles['main'])} href={path}><GlassIcon name={'play'} />{joined.film?.title || status}</Button> : status !== '' && <div className={styles['text']} role={'status'}>{status}</div>}
                <Room paused={joined.connected && joined.film !== null ? joined.paused : null}><Tool sign={'leave'} text={'Leave'} bad={true} onClick={leave} /></Room>
            </React.Fragment>
        );
    }
    if (together !== null) {
        const end = <Tool sign={'leave'} text={'End it for everybody'} bad={true} onClick={() => stop('together')} />;
        return friends.length > 0 ?
            <React.Fragment>
                <Faces friends={friends}><Invite door={together} small={true} /></Faces>
                <Room paused={session === null ? null : session.info.paused}>{end}</Room>
            </React.Fragment>
            :
            <React.Fragment>
                <Invite door={together} small={false} />
                <Button className={styles['quiet']} onClick={() => stop('together')}>Cancel</Button>
            </React.Fragment>;
    }
    const enter = () => setWrong(!join(address, name));
    return (
        <React.Fragment>
            <Button className={classNames(styles['button'], styles['main'])} disabled={working} title={'Everybody plays the same title in their own app and stays in step'} onClick={() => ask(() => start('together'))}><GlassIcon name={'add'} />Invite friends</Button>
            <div className={styles['row']}>
                <input className={styles['input']} type={'text'} value={address} placeholder={'Or paste a friend\'s link'} aria-label={'Link from a friend'} spellCheck={false} onKeyDown={keepKeys} onKeyUp={keepKeys} onChange={({ target }) => { setAddress(target.value); setWrong(target.value.trim() !== '' && readInvite(target.value) === null); }} />
            </div>
            {wrong && <div className={styles['text']} role={'alert'}>Copy the whole link, with the code at the end.</div>}
            {
                readInvite(address) !== null &&
                    <div className={styles['row']}>
                        <input className={styles['input']} type={'text'} value={name} maxLength={24} placeholder={'Your name'} aria-label={'Your name'} onKeyDown={keepKeys} onKeyUp={keepKeys} onChange={({ target }) => setName(target.value)} />
                        <Button className={classNames(styles['button'], styles['main'])} onClick={enter}>Join</Button>
                    </div>
            }
        </React.Fragment>
    );
};

// The small remote for a phone that should not get the whole app.
const Remote = ({ ask, working }: { ask: (work: () => Promise<unknown>) => void, working: boolean }) => {
    const { phone, phones } = useLink();
    if (phone === null) return <Button className={styles['quiet']} title={'Play, pause, jump and volume. For a phone that should not be logged in.'} disabled={working} onClick={() => ask(() => start('phone'))}><GlassIcon name={'remote'} />Just a remote</Button>;
    const link = phone.links[0];
    return (
        <div className={styles['scan']}>
            {
                link.qr !== null &&
                    <svg className={styles['qr']} viewBox={`0 0 ${link.qr.size} ${link.qr.size}`} role={'img'} aria-label={'Picture to scan with the phone camera'} shapeRendering={'crispEdges'}>
                        <path d={link.qr.path} fill={'#000000'} />
                    </svg>
            }
            <div className={styles['typed']}>
                <div className={styles['name']}>Remote</div>
                <div className={styles['value']}>{link.address}</div>
                <div className={styles['value']}>Code {phone.code}</div>
                <div className={styles['tools']}><div className={styles['text']}>{phones === 0 ? 'Scan it' : `${phones} connected`}</div><Tool sign={'stop'} text={'Switch the remote off'} bad={true} onClick={() => stop('phone')} /></div>
            </div>
        </div>
    );
};

// Shown in a menu of the player: what to share this film with, side by side. Only what was picked opens below.
const LinkPanel = () => {
    const running = useCompanion();
    const { phone, together, phones, friends, joined } = useLink();
    const { door, viewers } = useLive();
    const chat = useChat();
    const company = together !== null || joined !== null;
    const [view, setView] = useState<View | null>(company ? 'friends' : null);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (company) setView('friends');
    }, [company]);

    useEffect(() => {
        if (running) {
            refresh().catch(console.error);
            return;
        }
        // Only while this menu is open, so it notices when the companion gets started.
        const timer = setInterval(checkCompanion, 3000);
        return () => clearInterval(timer);
    }, [running]);

    const ask = useCallback(async (work: () => Promise<unknown>) => {
        setWorking(true);
        setError('');
        try {
            await work();
        } catch (error) {
            setError(explain(error));
        }
        setWorking(false);
    }, []);

    const press = (id: View | 'discord') => {
        setError('');
        if (id === 'discord') ask(openChat);
        else setView(view === id ? null : id);
    };

    // Without a view it does its thing right away.
    const tiles: { id: View | 'discord', sign: Sign, name: string, text: string, on: boolean, count: number }[] = [
        { id: 'friends', sign: 'friends', name: 'Friends', text: 'Watch together, each on their own PC', on: company, count: friends.length },
        ...(chat.here ? [{ id: 'discord' as const, sign: 'chat' as const, name: 'Discord', text: chat.sharing ? 'Friends see the film. Press to open Discord' : 'Opens Discord beside the film, ready to share it', on: chat.sharing, count: 0 }] : []),
        { id: 'screen', sign: 'screen', name: 'TV', text: 'Show this film on a TV, tablet or any browser at home', on: door !== null, count: viewers },
        { id: 'phone', sign: 'phone', name: 'Phone', text: 'Movies on your phone, or your phone as the remote', on: phone !== null, count: phones },
    ];

    return (
        <div className={styles['link-panel']}>
            <div className={classNames(styles['tiles'], { [styles['small']]: view !== null })} role={'group'} aria-label={'Share'}>
                {tiles.map(({ id, sign, name, text, on, count }) => (
                    <Button key={id} className={classNames(styles['tile'], { [styles['open']]: view === id, [styles['on']]: on })} title={text} aria-expanded={id === 'discord' ? undefined : view === id} disabled={id === 'discord' && working} onClick={() => press(id)}>
                        <GlassIcon name={sign} />
                        <span>{name}</span>
                        {on && <b>{count > 0 ? count : ''}</b>}
                    </Button>
                ))}
            </div>
            {error !== '' && <div className={styles['text']} role={'alert'}>{error}</div>}
            {view !== null && !running && !company && door === null && <div className={styles['text']}>This part is not running. Close Movies and open it again with its icon.</div>}
            {view === 'friends' && (running || company) && <section><Friends ask={ask} working={working} /></section>}
            {view === 'screen' && (running || door !== null) && <section><LivePanel /></section>}
            {view === 'phone' && running && <section><PhonePanel ready={true} /><Remote ask={ask} working={working} /></section>}
        </div>
    );
};

export default LinkPanel;
