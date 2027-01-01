import React, { useEffect, useState } from 'react';
import classNames from 'classnames';
import FocusLock from 'react-focus-lock';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { usePlatform } from 'stremio/common/Platform';
import useProfile from 'stremio/common/useProfile';
import GlassIcon, { type Sign } from '../icons';
import Hint from '../Hint';
import { hasComet, needsSetup } from './needed';
import { connectTorbox, goOn, useSetup } from './store';
import styles from './SetupPanel.less';

const PLANS = 'https://torbox.app/pricing';

type RowProps = { sign: Sign, name: string, text: string, done: boolean, off?: boolean, hint?: string, children?: React.ReactNode };

const Row = ({ sign, name, text, done, off = false, hint, children }: RowProps) => (
    <div className={classNames(styles['row'], { [styles['done']]: done, [styles['off']]: off })}>
        <div className={styles['sign']}><GlassIcon className={styles['icon']} name={done ? 'check' : sign} /></div>
        <div className={styles['words']}>
            <div className={styles['name']}>{name}{hint ? <Hint>{hint}</Hint> : null}</div>
            <div className={styles['text']}>{text}</div>
        </div>
        {children}
    </div>
);

const SetupPanel = ({ onClose }: { onClose: () => void }) => {
    const platform = usePlatform();
    const profile = useProfile();
    const { step, code, page, problem } = useSetup();
    const [asking, setAsking] = useState(false);
    const ready = !needsSetup(profile);
    const loggedIn = profile.auth !== null;
    const connected = ready || step === 'adding' || step === 'done';
    const connect = () => connectTorbox(platform.openExternal);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
        };
        document.addEventListener('keydown', onKeyDown, true);
        return () => document.removeEventListener('keydown', onKeyDown, true);
    }, [onClose]);

    const again = async () => {
        setAsking(true);
        await goOn();
        setAsking(false);
    };

    return (
        <FocusLock className={styles['overlay']} returnFocus={{ preventScroll: true }} lockProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Get ready to watch', onMouseDown: (event: React.MouseEvent) => event.target === event.currentTarget && onClose() }}>
            <div className={styles['panel']}>
                <div className={styles['head']}>
                    <h1 className={styles['title']}>{ready ? 'Ready to watch' : 'Get ready to watch'}</h1>
                    <Button className={styles['close']} title={'Close (Esc)'} onClick={onClose}><Icon className={styles['icon']} name={'close'} /></Button>
                </div>
                <Row sign={'person'} name={'Stremio'} text={loggedIn ? 'You are logged in' : 'Keeps your library and where you stopped'} done={loggedIn}>
                    {loggedIn ? null : <Button className={styles['button']} href={'#/intro'} onClick={onClose}>Log in</Button>}
                </Row>
                <Row sign={'bolt'} name={'TorBox'} text={connected ? 'Connected' : step === 'free' ? 'The Free plan is not enough here' : 'Gets films to you fast. From $3 a month'} done={connected}>
                    {
                        connected ? null
                            : step === 'free' ?
                                <React.Fragment>
                                    <Button className={styles['button']} role={'button'} disabled={asking} onClick={again}>Check again</Button>
                                    <Button className={classNames(styles['button'], styles['main'])} role={'button'} onClick={() => platform.openExternal(PLANS)}>See plans</Button>
                                </React.Fragment>
                                : step === 'waiting' ? null
                                    : <Button className={classNames(styles['button'], styles['main'])} role={'button'} data-autofocus={true} disabled={step === 'asking'} onClick={connect}>Connect</Button>
                    }
                </Row>
                {
                    step === 'waiting' && !connected ?
                        <div className={styles['waiting']}>
                            <div className={styles['code']} aria-label={`Code ${code}`}>{code}</div>
                            <div className={styles['text']}>Allow this on the page that opened</div>
                            <Button className={styles['button']} role={'button'} onClick={() => platform.openExternal(page)}>Open again</Button>
                        </div>
                        :
                        null
                }
                <Row
                    sign={'globe'}
                    name={'Comet'}
                    text={hasComet(profile) ? 'Added' : ready ? 'Not needed, you have another one' : step === 'adding' && problem === '' ? 'Adding it' : 'Finds the sources. Comes by itself after TorBox'}
                    done={ready}
                    off={!connected}
                    hint={'Comet looks up films on TorBox for you, so its server gets your TorBox key. You can take it away under Add-ons.'}
                >
                    {step === 'adding' && problem !== '' ? <Button className={styles['button']} role={'button'} disabled={asking} onClick={again}>Try again</Button> : null}
                </Row>
                {problem !== '' && !ready ? <div className={styles['problem']} role={'alert'}>{problem}</div> : null}
                {ready ? <Button className={classNames(styles['button'], styles['main'], styles['finish'])} role={'button'} data-autofocus={true} onClick={onClose}>Find something to watch</Button> : null}
            </div>
        </FocusLock>
    );
};

export default SetupPanel;
