import React, { useEffect, useState } from 'react';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { useHasTmdb } from '../key';
import { findPerson } from '../resolve';
import { searchPeople, searchStudios } from '../tmdb';
import type { Named } from '../types';
import styles from './FilterBar.less';

type Found = Named & { photo?: string | null, detail?: string };

type Props = {
    what: 'person' | 'studio',
    placeholder: string,
    chosen: Named[],
    onAdd: (named: Named) => void,
    onRemove: (named: Named) => void,
};

const PAUSE = 250;
const MOST = 7;
const JOBS: Record<string, string> = { Acting: 'Actor', Directing: 'Director', Writing: 'Writer', Production: 'Producer' };

const search = async (what: Props['what'], text: string, key: boolean): Promise<Found[]> => {
    if (what === 'studio') return (await searchStudios(text)).slice(0, MOST);
    if (key) {
        return (await searchPeople(text)).slice(0, MOST).map(({ id, name, photo, job, knownFor }) => ({
            id, name, photo, detail: [job ? JOBS[job] ?? job : null, knownFor[0]].filter(Boolean).join(' · '),
        }));
    }
    const person = await findPerson(text);
    return person ? [person] : [];
};

const NamePicker = ({ what, placeholder, chosen, onAdd, onRemove }: Props) => {
    const key = useHasTmdb();
    const [text, setText] = useState('');
    const [found, setFound] = useState<{ text: string, items: Found[] } | null>(null);
    const typed = text.trim();

    useEffect(() => {
        if (typed.length < 2) {
            setFound(null);
            return;
        }
        let alive = true;
        const timer = setTimeout(() => {
            search(what, typed, key).catch(() => []).then((items) => alive && setFound({ text: typed, items }));
        }, key ? PAUSE : PAUSE * 2);
        return () => {
            alive = false;
            clearTimeout(timer);
        };
    }, [what, typed, key]);

    const add = (named: Named) => {
        onAdd({ id: named.id, name: named.name });
        setText('');
    };

    return (
        <div className={styles['names']}>
            <input
                className={styles['input']}
                placeholder={placeholder}
                aria-label={placeholder}
                spellCheck={false}
                value={text}
                onChange={(event) => setText(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && found && found.items.length > 0) add(found.items[0]);
                }}
            />
            {
                chosen.length > 0 ?
                    <div className={styles['choices']}>
                        {chosen.map((named) => (
                            <Button key={named.name} className={classNames(styles['choice'], styles['on'])} role={'button'} title={`Remove ${named.name}`} onClick={() => onRemove(named)}>{named.name}</Button>
                        ))}
                    </div>
                    :
                    null
            }
            {
                found && typed.length > 1 ?
                    <div className={styles['found']}>
                        {found.items.map((item) => (
                            <Button key={item.id ?? item.name} className={styles['person']} role={'button'} onClick={() => add(item)}>
                                {what === 'person' && item.photo ? <img className={styles['photo']} src={item.photo} alt={''} loading={'lazy'} onError={(event) => event.currentTarget.style.visibility = 'hidden'} /> : null}
                                <span className={styles['who']}>
                                    <span>{item.name}</span>
                                    {item.detail ? <small>{item.detail}</small> : null}
                                </span>
                            </Button>
                        ))}
                        {found.items.length === 0 && found.text === typed ? <div className={styles['none']}>{`${what === 'person' ? 'Nobody' : 'No studio'} found for "${typed}".`}</div> : null}
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default NamePicker;
