import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import Hint from '../Hint';
import { getTmdbKey, setTmdbKey, useHasTmdb, useTmdbKeyRefused } from './key';
import { forgetTmdb, MovieDataError, tryTmdbKey } from './request';
import TmdbNotice from './TmdbNotice';
import styles from './Tmdb.less';

type State = { kind: 'idle' | 'busy' | 'good' | 'bad', text: string };

const IDLE: State = { kind: 'idle', text: '' };
const PAGE = 'https://www.themoviedb.org/settings/api';

// The field for the person's own key, with the way to get one. For Settings and the small dialog in Discover.
const TmdbKey = ({ onSaved }: { onSaved?: () => void }) => {
    const working = useHasTmdb();
    const refused = useTmdbKeyRefused();
    const [text, setText] = useState('');
    const [state, setState] = useState<State>(IDLE);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const check = async (key: string, save: boolean) => {
        if (key.length === 0 || state.kind === 'busy') return;
        setState({ kind: 'busy', text: 'Asking TMDB…' });
        try {
            await tryTmdbKey(key);
            if (save || refused) setTmdbKey(key);
            if (!alive.current) return;
            setText('');
            setState({ kind: 'good', text: 'TMDB accepts the key. Everything is on.' });
            if (save) onSaved?.();
        } catch (error) {
            if (!alive.current) return;
            const problem = error instanceof MovieDataError ? error.problem : 'other';
            setState({
                kind: 'bad',
                text: problem === 'key' ? 'TMDB does not know this key. Copy it again, without spaces around it.'
                    : problem === 'offline' ? 'TMDB does not answer. Check the internet connection and try again.'
                        : 'TMDB has a problem right now. Try again in a few minutes.',
            });
        }
    };

    const remove = async () => {
        setTmdbKey('');
        await forgetTmdb();
        setState({ kind: 'idle', text: 'The key and everything kept from TMDB are gone from this PC.' });
    };

    const saved = working || refused;
    return (
        <div className={styles['tmdb']}>
            <div className={styles['text']}>
                Better search, full casts, studios and languages.
                <Hint>TMDB is the movie database many apps use. The key is free, stays on this PC and is only sent to TMDB.</Hint>
            </div>
            {
                saved ?
                    <div className={styles['row']}>
                        <div className={classNames(styles['status'], { [styles['bad']]: refused })}>{refused ? 'TMDB no longer accepts your key.' : 'Your key is in use.'}</div>
                        <Button className={styles['button']} role={'button'} disabled={state.kind === 'busy'} onClick={() => check(getTmdbKey(), false)}>Check</Button>
                        <Button className={styles['button']} role={'button'} onClick={remove}>Remove</Button>
                    </div>
                    :
                    null
            }
            {
                !working ?
                    <React.Fragment>
                        <ol className={styles['steps']}>
                            <li>Open <a className={styles['link']} href={PAGE} target={'_blank'} rel={'noreferrer'}>themoviedb.org/settings/api</a>, sign in (free)</li>
                            <li>Ask for a &quot;Developer&quot; key, for your own use</li>
                            <li title={'The longer "Read Access Token" works too'}>Copy the &quot;API Key&quot; and paste it here</li>
                        </ol>
                        <form
                            className={styles['row']}
                            onSubmit={(event) => {
                                event.preventDefault();
                                check(text.trim(), true);
                            }}
                        >
                            <input
                                className={styles['input']}
                                type={'password'}
                                name={'tmdb-key'}
                                autoComplete={'off'}
                                spellCheck={false}
                                placeholder={'Paste your key'}
                                aria-label={'TMDB key'}
                                value={text}
                                onChange={(event) => {
                                    setText(event.currentTarget.value);
                                    setState(IDLE);
                                }}
                            />
                            <Button className={classNames(styles['button'], styles['main'])} role={'button'} disabled={text.trim().length === 0 || state.kind === 'busy'} onClick={() => check(text.trim(), true)}>Check and save</Button>
                        </form>
                    </React.Fragment>
                    :
                    null
            }
            <div className={classNames(styles['result'], styles[state.kind])} role={'status'}>{state.text}</div>
            <TmdbNotice />
        </div>
    );
};

export default TmdbKey;
