import React, { useEffect, useState } from 'react';
import classNames from 'classnames';
import FocusLock from 'react-focus-lock';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { usePlatform } from 'stremio/common/Platform';
import useProfile from 'stremio/common/useProfile';
import Hint from '../Hint';
import { getPlainComet, hasComet, needsSetup } from './needed';
import { addWith, connectTorbox, goOn, startOver, useSetup } from './store';
import styles from './SetupPanel.less';

const PLANS = 'https://torbox.app/pricing';

const SetupPanel = ({ onClose }: { onClose: () => void }) => {
    const platform = usePlatform();
    const profile = useProfile();
    const { step, code, page, problem } = useSetup();
    const [typed, setTyped] = useState('');
    const [asking, setAsking] = useState(false);
    // Somebody who has Comet without a key only comes here to add one.
    const upgrading = getPlainComet(profile) !== null && step !== 'done';
    const ready = !needsSetup(profile) && !upgrading;
    const busy = step === 'checking' || step === 'asking' || (step === 'adding' && problem === '');
    const empty = typed.trim() === '';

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

    const onSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        if (!busy && !(upgrading && empty)) addWith(typed);
    };

    // Right below the button it is about.
    const trouble = problem !== '' ? <div className={styles['problem']} role={'alert'}>{problem}</div> : null;

    const body = ready ?
        <React.Fragment>
            <p className={styles['text']}>{hasComet(profile) ? 'Comet is added. Press play on any movie or show.' : 'You have sources already.'}</p>
            <Button className={classNames(styles['button'], styles['main'])} role={'button'} data-autofocus={true} onClick={onClose}>Start watching</Button>
        </React.Fragment>
        : step === 'waiting' ?
            <React.Fragment>
                <p className={styles['text']}>Allow this code on the TorBox page that opened. The rest happens by itself.</p>
                <div className={styles['code']} aria-label={`Code ${code}`}>{code}</div>
                {trouble}
                <div className={styles['links']}>
                    <Button className={styles['link']} role={'button'} onClick={() => platform.openExternal(page)}>Open the page again</Button>
                    <Button className={styles['link']} role={'button'} onClick={startOver}>Back</Button>
                </div>
            </React.Fragment>
            : step === 'free' ?
                <React.Fragment>
                    <p className={styles['text']}>This TorBox account is on the Free plan, and that one doesn&apos;t work with Comet.</p>
                    <Button className={classNames(styles['button'], styles['main'])} role={'button'} onClick={() => platform.openExternal(PLANS)}>See TorBox plans</Button>
                    {trouble}
                    <div className={styles['links']}>
                        <Button className={styles['link']} role={'button'} disabled={asking} onClick={again}>Check again</Button>
                        <Button className={styles['link']} role={'button'} onClick={startOver}>Back</Button>
                    </div>
                </React.Fragment>
                :
                <form className={styles['form']} onSubmit={onSubmit}>
                    <p className={styles['text']}>{upgrading ? 'Movies then start right away instead of loading from other people.' : 'Comet finds the sources for every movie and show.'}</p>
                    <div className={styles['field']}>
                        <input
                            className={styles['input']}
                            type={'password'}
                            value={typed}
                            placeholder={upgrading ? 'TorBox key' : 'TorBox key, if you have one'}
                            aria-label={'TorBox key'}
                            autoComplete={'off'}
                            spellCheck={false}
                            data-autofocus={true}
                            disabled={busy}
                            onChange={({ target }) => setTyped(target.value)}
                        />
                        <Hint>TorBox makes movies start fast. The key is on torbox.app, under Settings. Comet&apos;s server gets it, because it looks things up for you.</Hint>
                    </div>
                    <button className={classNames(styles['button'], styles['main'])} type={'submit'} disabled={busy || (upgrading && empty)}>
                        {step === 'checking' ? 'Checking the key' : busy && step === 'adding' ? 'Adding Comet' : upgrading ? 'Add the key' : empty ? 'Add without a key' : 'Add Comet'}
                    </button>
                    {trouble}
                    {empty && !upgrading && trouble === null ? <p className={styles['small']}>Without a key, movies load straight from other people. That is slower, and they can see your internet address.</p> : null}
                    <div className={styles['links']}>
                        <Button className={styles['link']} role={'button'} disabled={busy} onClick={() => connectTorbox(platform.openExternal)}>Log in to TorBox instead</Button>
                        {profile.auth === null && !upgrading ? <Button className={styles['link']} title={'Your library and sources come along then'} href={'#/intro'} onClick={onClose}>I have a Stremio account</Button> : null}
                    </div>
                </form>;

    return (
        <FocusLock className={styles['overlay']} returnFocus={{ preventScroll: true }} lockProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Get ready to watch', onMouseDown: (event: React.MouseEvent) => event.target === event.currentTarget && onClose() }}>
            <div className={styles['panel']}>
                <div className={styles['head']}>
                    <h1 className={styles['title']}>{ready ? 'Ready to watch' : upgrading ? 'Add your TorBox key' : 'Add Comet and watch'}</h1>
                    <Button className={styles['close']} title={'Close (Esc)'} onClick={onClose}><Icon className={styles['icon']} name={'close'} /></Button>
                </div>
                {body}
            </div>
        </FocusLock>
    );
};

export default SetupPanel;
