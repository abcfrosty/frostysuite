import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { Button } from 'stremio/components';
import useCompanion from 'stremio/glass/companion';
import GlassIcon from 'stremio/glass/icons';
import useLive, { LiveDoor, LiveState, Quality, refresh, setQuality, start, stop } from './live';
import styles from 'stremio/glass/link/LinkPanel.less';

const QUALITIES: { id: Quality, name: string, text: string }[] = [
    { id: 'best', name: 'Best', text: 'As good as the film itself, up to 1080p.' },
    { id: 'medium', name: '720p', text: 'For slow Wi-Fi or a friend far away.' },
    { id: 'small', name: '480p', text: 'For a very slow connection.' },
];

const PROBLEMS: Record<NonNullable<LiveState['problem']>, string> = {
    ffmpeg: 'ffmpeg is missing on this PC, so there is no picture.',
    address: 'What plays now can’t be shown on another device.',
    unreadable: 'The companion can’t read this film.',
    lost: 'The connection to this film broke. It keeps trying.',
};

const Address = ({ door, children }: { door: LiveDoor, children: React.ReactNode }) => {
    const [chosen, setChosen] = useState(0);
    const [copied, setCopied] = useState(false);
    const link = door.links[chosen] ?? door.links[0];

    const copy = useCallback(() => {
        navigator.clipboard.writeText(link.url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }, console.error);
    }, [link.url]);

    return (
        <React.Fragment>
            {
                door.links.length > 1 &&
                    <div className={styles['switch']}>
                        {door.links.map(({ kind, address }, index) => (
                            <Button key={address} className={classNames(styles['part'], { [styles['on']]: link.address === address })} title={address} onClick={() => setChosen(index)}>
                                <GlassIcon name={kind === 'home' ? 'wifi' : 'link'} />{kind === 'home' ? 'Same Wi-Fi' : 'Private network'}
                            </Button>
                        ))}
                    </div>
            }
            <div className={styles['scan']}>
                {
                    link.qr !== null &&
                        <svg className={styles['qr']} viewBox={`0 0 ${link.qr.size} ${link.qr.size}`} role={'img'} aria-label={'Picture to scan with a phone camera'} shapeRendering={'crispEdges'}>
                            <path d={link.qr.path} fill={'#000000'} />
                        </svg>
                }
                <div className={styles['typed']}>
                    <div className={styles['value']}>{link.address}</div>
                    <div className={styles['value']}>Code {door.code}</div>
                    <div className={styles['tools']}>
                        <Button className={classNames(styles['tool'], { [styles['on']]: copied })} title={copied ? 'Copied' : 'Copy the link'} aria-label={copied ? 'Copied' : 'Copy the link'} onClick={copy}><GlassIcon name={copied ? 'check' : 'link'} /></Button>
                        {children}
                    </div>
                </div>
            </div>
        </React.Fragment>
    );
};

// Opened by its tile in the player's menu, and that press already means: show it.
const LivePanel = () => {
    const running = useCompanion();
    const { door, ready, quality, viewers, way, pictures, problem, notice } = useLive();
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const began = useRef(false);

    const ask = useCallback(async (work: () => Promise<void>) => {
        setWorking(true);
        setError('');
        try {
            await work();
        } catch (error) {
            setError(error instanceof TypeError ? 'That did not work. Close Movies and open it again.' : (error as Error).message);
        }
        setWorking(false);
    }, []);

    useEffect(() => {
        if (running) refresh().catch(console.error);
    }, [running]);

    useEffect(() => {
        // Once for each time it is opened. Who stops it does not want it back.
        if (door !== null) began.current = true;
        if (!running || door !== null || began.current || ready !== true) return;
        began.current = true;
        ask(start);
    }, [running, door, ready, ask]);

    const trouble = error || notice || (ready === false ? 'ffmpeg is missing on this PC, so there is no picture to show.' : '') || (viewers > 0 && problem !== null ? PROBLEMS[problem] : '');
    return (
        <div className={styles['live-panel']}>
            {trouble !== '' && <div className={styles['text']} role={'alert'}>{trouble}</div>}
            {
                door === null ?
                    ready !== false && <Button className={classNames(styles['button'], styles['main'])} disabled={working} onClick={() => ask(start)}><GlassIcon name={'screen'} />{working ? 'One moment…' : 'Show it'}</Button>
                    :
                    <React.Fragment>
                        <Address door={door}><Button className={classNames(styles['tool'], styles['bad'])} title={'Stop for everybody'} aria-label={'Stop for everybody'} onClick={() => ask(stop)}><GlassIcon name={'stop'} /></Button></Address>
                        <div className={styles['switch']} role={'group'} aria-label={'Picture'}>
                            {QUALITIES.map(({ id, name, text }) => <Button key={id} className={classNames(styles['part'], { [styles['on']]: quality === id })} title={text} onClick={() => ask(() => setQuality(id))}>{name}</Button>)}
                        </div>
                        <div className={styles['hint']} role={'status'}>{viewers === 0 ? 'Scan it, or open the address in any browser. If Windows asks, press Allow.' : pictures ? 'These captions are pictures, so they only show here. Pick another one under Captions.' : way === 'processor' ? 'Your PC has to work hard for this one.' : ''}</div>
                    </React.Fragment>
            }
        </div>
    );
};

export default LivePanel;
