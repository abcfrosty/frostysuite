import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { getPlayerSession } from 'stremio/glass/player/session';
import { openIfNeeded, setupLater } from 'stremio/glass/setup/store';
import { ChatOverlay } from './Chat';
import { setPointerPlace } from './pointers';
import useLink, { REACTIONS, canTalk, dismissInvite, filmPath, getName, join } from './link';
import styles from './LinkLayer.less';

// Over the picture: who is loading, what somebody did, reactions, and the question before joining.
const LinkLayer = () => {
    const link = useLink();
    const { friends, joined, invite, reactions, notice } = link;
    const loading = friends.filter(({ busy }) => busy).map(({ name }) => name);
    const film = joined !== null && joined.status === 'elsewhere' ? joined.film : null;
    const path = filmPath(film);
    const [closed, setClosed] = useState<string | null>(null);

    // Gone once the person is on their way to the title.
    const [place, setPlace] = useState(window.location.hash);
    useEffect(() => {
        const update = () => setPlace(window.location.hash);
        window.addEventListener('hashchange', update);
        return () => window.removeEventListener('hashchange', update);
    }, []);

    const open = useCallback(() => {
        if (path === null) return;
        window.location.hash = path;
        setClosed(path);
    }, [path]);

    // Whoever just said yes to a friend's link wants to see the title. Only a film that already plays is left alone.
    const wants = useRef(false);
    const onJoin = () => {
        wants.current = true;
        join(invite!.url, getName());
        // Everybody watches with sources of their own, so somebody new needs them now.
        openIfNeeded();
    };
    const asked = invite !== null;
    useEffect(() => {
        setupLater(asked);
        return () => setupLater(false);
    }, [asked]);
    useEffect(() => {
        if (path === null || !wants.current) return;
        wants.current = false;
        if (getPlayerSession() === null) open();
    }, [path, open]);

    const arriving = path === null || closed === path || place.startsWith('#/player') && joined?.film?.videoId === null || place === path;

    return (
        <div className={styles['link-layer']}>
            <div ref={setPointerPlace} className={styles['pointers']} aria-hidden={true} />
            <ChatOverlay canWrite={canTalk(link)} />
            <div className={styles['pills']}>
                {
                    invite !== null &&
                        <div className={classNames(styles['pill'], styles['wide'])} role={'dialog'} aria-label={'Watch together'}>
                            <span>Watch together with {invite.from}?</span>
                            <button className={styles['button']} onClick={dismissInvite}>No</button>
                            <button className={classNames(styles['button'], styles['main'])} onClick={onJoin}>Join</button>
                        </div>
                }
                {
                    film !== null && !arriving &&
                        <div className={classNames(styles['pill'], styles['wide'])}>
                            <span>The others are watching {[film.title, film.subtitle].filter(Boolean).join(', ')}</span>
                            <button className={styles['button']} onClick={() => setClosed(path)}>Not now</button>
                            <button className={classNames(styles['button'], styles['main'])} onClick={open}>Open</button>
                        </div>
                }
                {notice !== null && <div key={notice} className={styles['pill']} role={'status'}>{notice}</div>}
                {loading.length > 0 && <div className={styles['pill']}>{loading.join(', ')} {loading.length === 1 ? 'is' : 'are'} loading</div>}
                {joined !== null && !joined.connected && <div className={styles['pill']}>Looking for the host…</div>}
            </div>
            {reactions.map(({ id, name, e }) => (
                <div key={id} className={styles['reaction']} style={{ left: `${8 + id * 37 % 22}%` }}>
                    {REACTIONS[e]}
                    <span className={styles['name']}>{name}</span>
                </div>
            ))}
        </div>
    );
};

export default LinkLayer;
