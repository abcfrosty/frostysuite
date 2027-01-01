import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import useCompanion, { companion } from 'stremio/glass/companion';
import { phoneIsOn } from './pc';
import { randomHex, seal } from './seal';
import styles from './PhonePanel.less';

type Link = { kind: 'home' | 'private', address: string, qr: { size: number, path: string } | null };
type Status = { on: boolean, links: Link[], code: string | null, phones: { id: number, name: string }[] };

const LOOK = 2500;

// Movies on the phone: the whole app there. Shown on the PC, in the player's menu and in the settings.
// With `ready` the picture to scan is there at once, also for a phone that was set up before and is not open now.
const PhonePanel = ({ ready }: { ready?: boolean }) => {
    const running = useCompanion();
    const [status, setStatus] = useState<Status | null>(null);
    const [error, setError] = useState('');
    const [working, setWorking] = useState(false);
    const waiting = status?.code !== null && status?.code !== undefined;

    useEffect(() => {
        if (!running) return;
        const look = () => companion<Status>('/phone/status').then(setStatus, () => setStatus(null));
        look();
        if (!waiting) return;
        // Until the phone is there. Then the picture goes away by itself.
        const timer = setInterval(look, LOOK);
        return () => clearInterval(timer);
    }, [running, waiting]);

    const ask = useCallback(async (path: string, body: () => Promise<object>) => {
        setWorking(true);
        setError('');
        try {
            setStatus(await companion<Status>(path, await body()));
        } catch (error) {
            setError(error instanceof TypeError ? 'The companion does not answer. Is it still running?' : (error as Error).message);
        }
        setWorking(false);
    }, []);

    const add = useCallback(() => ask('/phone/start', async () => {
        phoneIsOn();
        const { profile } = (await window.core!.getState('ctx')) as { profile: Profile };
        const secret = randomHex(16);
        const key = profile.auth?.key;
        return { secret, login: key ? seal(secret, key) : null, skipMs: profile.settings.seekTimeDuration };
    }), [ask]);

    // Once, so it does not come back after the phone is in or everything was switched off.
    const shown = useRef(false);
    const on = status?.on;
    useEffect(() => {
        if (!ready || !on || shown.current) return;
        shown.current = true;
        if (!waiting) add();
    }, [ready, on, waiting, add]);

    if (!running || status === null) return null;
    const link = status.links[0];
    return (
        <div className={styles['phone-panel']}>
            {error !== '' && <div className={styles['text']} role={'alert'}>{error}</div>}
            {
                waiting && link !== undefined &&
                    <React.Fragment>
                        <div className={styles['scan']}>
                            {
                                link.qr !== null &&
                                    <svg className={styles['qr']} viewBox={`0 0 ${link.qr.size} ${link.qr.size}`} role={'img'} aria-label={'Picture to scan with the phone camera'} shapeRendering={'crispEdges'}>
                                        <path d={link.qr.path} fill={'#000000'} />
                                    </svg>
                            }
                            <div className={styles['typed']}>
                                <div className={styles['text']}>Scan it, or type this</div>
                                <div className={styles['value']}>{link.address}</div>
                                <div className={styles['value']}>{status.code}</div>
                            </div>
                        </div>
                        <div className={styles['text']}>It logs your phone in, so keep it to yourself.</div>
                    </React.Fragment>
            }
            <div className={styles['phones']}>
                {
                    status.on && status.phones.map(({ id, name }) => (
                        <div key={id} className={styles['phone']}>
                            {name}
                            <Button className={styles['round']} title={`Remove ${name}`} disabled={working} onClick={() => ask('/phone/forget', async () => ({ id }))}>
                                <Icon className={styles['icon']} name={'close'} />
                            </Button>
                        </div>
                    ))
                }
                {
                    !waiting &&
                        <Button className={classNames(styles['add'], { [styles['first']]: status.phones.length === 0 })} title={'The whole app on your phone, in the same Wi-Fi'} disabled={working} onClick={add}>
                            <Icon className={styles['icon']} name={'add'} />
                            {status.phones.length === 0 ? 'Movies on my phone' : 'Show the QR code'}
                        </Button>
                }
                {
                    status.on &&
                        <Button className={classNames(styles['round'], styles['off'])} title={'Switch off'} disabled={working} onClick={() => ask('/phone/stop', async () => ({}))}>
                            <svg className={styles['icon']} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'} strokeWidth={2} strokeLinecap={'round'}><path d={'M12 3v9M6.5 6.5a8 8 0 1 0 11 0'} /></svg>
                        </Button>
                }
            </div>
        </div>
    );
};

export default PhonePanel;
