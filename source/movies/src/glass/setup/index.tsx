import React, { useEffect } from 'react';
import { useProfile } from 'stremio/common';
import Button from 'stremio/components/Button';
import Icon from '@stremio/stremio-icons/react';
import useGlassPrefs, { getGlassPrefs, setGlassPrefs } from '../prefs';
import GlassIcon from '../icons';
import { needsSetup } from './needed';
import { openSetup } from './store';
import styles from './SetupCard.less';

// Long enough for Home to be there first, so it does not jump at anybody.
const CALM = 1200;

// On Home for somebody who has nothing that finds films yet. Everybody else never sees it.
const SetupCard = ({ active }: { active: boolean }) => {
    const profile = useProfile();
    const [{ setupSeen, setupHidden }] = useGlassPrefs();
    const needed = needsSetup(profile);
    const first = needed && active && !setupSeen && profile.auth !== null;

    // Once by itself, right after the first login. After that it is only the card.
    useEffect(() => {
        if (!first) return;
        const timer = setTimeout(() => {
            if (getGlassPrefs().setupSeen) return;
            setGlassPrefs({ setupSeen: true });
            openSetup();
        }, CALM);
        return () => clearTimeout(timer);
    }, [first]);

    if (!needed || setupHidden) return null;
    return (
        <div className={styles['card']}>
            <Button className={styles['open']} role={'button'} onClick={openSetup}>
                <GlassIcon className={styles['icon']} name={'bolt'} />
                <span className={styles['question']}>One thing left before you can watch</span>
                <span className={styles['answer']}>Set it up</span>
            </Button>
            <Button className={styles['hide']} title={'Hide. It stays in Settings, under Connections'} role={'button'} onClick={() => setGlassPrefs({ setupHidden: true })}>
                <Icon className={styles['icon']} name={'close'} />
            </Button>
        </div>
    );
};

export { hasComet, needsSetup } from './needed';
export { openSetup } from './store';
export default SetupCard;
