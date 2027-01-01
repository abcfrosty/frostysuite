import React, { useCallback, useEffect, useState } from 'react';
import usePlayerSession, { getPlayerSession } from 'stremio/glass/player/session';
import { getPlayerPath } from 'stremio/glass/mini/store';
import styles from './PhoneLayer.less';

type OnPc = { title: string, timeMs: number, paused: boolean } | null;

const LOOK = 8000;
const LOOK_AWAY = 3000;

const Glyph = ({ path }: { path: string }) => (
    <svg viewBox={'0 0 24 24'} width={22} height={22} fill={'none'} stroke={'currentColor'} strokeWidth={2} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={true}><path d={path} /></svg>
);

const SCREEN = 'M4 5h16v11H4zM9 20h6M12 16v4';
const REMOTE = 'M8 3h8v18H8zM12 7h.01M12 11h.01M10 16h4';
const PHONE = 'M7 2h10v20H7zM11 18h2';

const ask = async (path: string, body: object) => {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(await response.text() || 'The PC did not do it.');
    const { remote } = await response.json();
    location.assign(remote);
};

// The app asks its streaming server only once and then keeps what it heard. When the PC was away at that moment, it has
// to ask again now.
const askServerAgain = async () => {
    const server = (await window.core?.getState('streaming_server')) as { settings?: { type: string } | null } | undefined;
    if (server?.settings?.type === 'Err') window.core!.dispatch({ action: 'StreamingServer', args: { action: 'Reload' } } as never);
};

// Over the app on the phone: hands the film to the PC, or takes it from there.
const PhoneLayer = () => {
    const session = usePlayerSession();
    const [onPc, setOnPc] = useState<OnPc>(null);
    const [missed, setMissed] = useState(0);
    const [hidden, setHidden] = useState<string | null>(null);
    const [note, setNote] = useState('');
    const [working, setWorking] = useState(false);
    const playing = session !== null;
    const away = missed > 1;
    const paused = session?.info.paused ?? false;

    useEffect(() => {
        if (playing) return;
        const look = () => {
            if (document.hidden) return;
            fetch('/pc/now').then(async (response) => {
                // Removed on the PC. The page there says so and lets the phone in again.
                if (response.status === 401) return location.reload();
                setMissed(0);
                setOnPc(response.ok ? await response.json() : null);
                await askServerAgain();
            }).catch(() => {
                setMissed((count) => count + 1);
                setOnPc(null);
            });
        };
        look();
        const timer = setInterval(look, missed > 0 ? LOOK_AWAY : LOOK);
        document.addEventListener('visibilitychange', look);
        return () => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', look);
        };
    }, [playing, missed > 0]);

    const go = useCallback(async (work: () => Promise<void>) => {
        setWorking(true);
        setNote('');
        try {
            await work();
        } catch (error) {
            setNote(error instanceof TypeError ? 'The PC does not answer.' : (error as Error).message);
            setTimeout(() => setNote(''), 8000);
        }
        setWorking(false);
    }, []);

    const toPc = useCallback(() => go(async () => {
        const controls = getPlayerSession()?.controls;
        controls?.setPaused(true);
        await ask('/pc/play', { route: getPlayerPath() ?? location.hash.slice(1), timeMs: controls?.getTimeMs() || 0 });
    }), [go]);

    if (playing) {
        return paused || note !== '' ?
            <div className={styles['phone-layer']} data-player={true}>
                {note !== '' && <div className={styles['note']} role={'alert'}>{note}</div>}
                {paused && <button className={styles['button']} aria-label={'Play on the PC'} disabled={working} onClick={toPc}><Glyph path={SCREEN} /></button>}
            </div>
            : null;
    }

    if (away) {
        return (
            <div className={styles['phone-layer']}>
                <div className={styles['note']} role={'status'}>Your PC does not answer. Is it on, and the phone in the same Wi-Fi?</div>
            </div>
        );
    }

    if (onPc === null || hidden === onPc.title) return null;
    return (
        <div className={styles['phone-layer']}>
            {note !== '' && <div className={styles['note']} role={'alert'}>{note}</div>}
            <div className={styles['card']}>
                <div className={styles['names']}>
                    <div className={styles['hint']}>On the PC</div>
                    <div className={styles['title']}>{onPc.title || 'A film'}</div>
                </div>
                <button className={styles['button']} disabled={working} aria-label={'Remote'} onClick={() => go(() => ask('/pc/remote', {}))}><Glyph path={REMOTE} /></button>
                <button className={styles['button']} disabled={working} aria-label={'Watch here'} onClick={() => location.assign('/here')}><Glyph path={PHONE} /></button>
                <button className={styles['close']} aria-label={'Close'} onClick={() => setHidden(onPc.title)}>×</button>
            </div>
        </div>
    );
};

export default PhoneLayer;
