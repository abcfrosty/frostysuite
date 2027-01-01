import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import useCompanion from '../companion';
import Hint from '../Hint';
import { connectFeed, disconnectFeed, refreshFeed } from './feed';
import readExport, { countFilms } from './readExport';
import useLetterboxd, { changeLetterboxd } from './store';
import styles from './LetterboxdPanel.less';

type Props = {
    className?: string,
};

type Message = { text: string, bad: boolean } | null;

const DROP_EVENTS = ['dragenter', 'dragover', 'dragleave', 'drop'] as const;
const MAX_SIZE = 64 * 1024 * 1024;

const when = (time: number) => new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const count = (number: number, one: string, many: string) => `${number.toLocaleString()} ${number === 1 ? one : many}`;

const toText = (error: unknown) => {
    if (error instanceof DOMException && error.name === 'TimeoutError') return 'Letterboxd took too long to answer. Try again in a moment.';
    return error instanceof Error && error.message ? error.message : 'That did not work. Try again.';
};

// The screen to connect Letterboxd. Goes in Settings, and Home opens it in a window of its own.
const LetterboxdPanel = ({ className }: Props) => {
    const { ready, data, films } = useLetterboxd();
    const running = useCompanion();
    const inputRef = useRef<HTMLInputElement>(null);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState<'feed' | 'export' | null>(null);
    const [dragging, setDragging] = useState(false);
    const [feedMessage, setFeedMessage] = useState<Message>(null);
    const [exportMessage, setExportMessage] = useState<Message>(null);
    const counts = countFilms(films);

    const doFeed = async (task: () => Promise<string>) => {
        setBusy('feed');
        setFeedMessage(null);
        try {
            setFeedMessage({ text: await task(), bad: false });
        } catch (error) {
            setFeedMessage({ text: toText(error), bad: true });
        } finally {
            setBusy(null);
        }
    };

    const onConnect = (event: React.FormEvent) => {
        event.preventDefault();
        if (busy !== null || name.trim().length === 0) return;
        doFeed(async () => {
            const found = await connectFeed(name);
            setName('');
            return found > 0 ? `Found ${count(found, 'film', 'films')} in the diary.` : 'Connected. The diary has no films in it yet.';
        });
    };

    const onRefresh = () => doFeed(async () => {
        await refreshFeed(true);
        return 'Up to date.';
    });

    const onDisconnect = () => doFeed(async () => {
        await disconnectFeed();
        return 'Disconnected. What came from the diary is gone from this PC.';
    });

    const takeFiles = useCallback(async (list: FileList | null | undefined) => {
        const files = Array.from(list ?? []);
        if (files.length === 0) return;
        setBusy('export');
        setExportMessage(null);
        try {
            if (files.some(({ size }) => size > MAX_SIZE)) throw new Error('This file is too big to be an export from Letterboxd.');
            const { films, parts } = await readExport(await Promise.all(files.map(async (file) => ({ name: file.name, buffer: await file.arrayBuffer() }))));
            await changeLetterboxd({ export: films, exportAt: Date.now() });
            const { watchlist, ratings, watched } = countFilms(films);
            const found = [
                parts.includes('watchlist') ? `${count(watchlist, 'film', 'films')} to watch` : null,
                ratings > 0 ? count(ratings, 'rating', 'ratings') : null,
                watched > 0 ? count(watched, 'watched film', 'watched films') : null,
            ].filter(Boolean).join(', ');
            setExportMessage({ text: found ? `Got ${found}.` : 'The files are from Letterboxd, but there are no films in them.', bad: false });
        } catch (error) {
            setExportMessage({ text: toText(error), bad: true });
        } finally {
            setBusy(null);
        }
    }, []);

    const onForget = async () => {
        await changeLetterboxd({ export: [], exportAt: null });
        setExportMessage({ text: 'Removed. Nothing of the export is left on this PC.', bad: false });
    };

    // The app takes every dropped file for a torrent or subtitles. While this screen is open they are for Letterboxd.
    useEffect(() => {
        let depth = 0;
        const onDrag = (event: DragEvent) => {
            if (!event.dataTransfer?.types.includes('Files')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (event.type === 'dragenter') depth++;
            if (event.type === 'dragleave') depth = Math.max(0, depth - 1);
            if (event.type === 'drop') {
                depth = 0;
                takeFiles(event.dataTransfer.files);
            }
            setDragging(depth > 0);
        };
        DROP_EVENTS.forEach((name) => window.addEventListener(name, onDrag, true));
        return () => DROP_EVENTS.forEach((name) => window.removeEventListener(name, onDrag, true));
    }, [takeFiles]);

    const renderMessage = (message: Message) => (
        <div className={classNames(styles['message'], { [styles['bad']]: message?.bad, [styles['none']]: !message })} role={'status'}>{message?.text}</div>
    );

    return (
        <div className={classNames(className, styles['panel'])}>
            <section className={styles['way']}>
                <div className={styles['head']}>
                    <div className={styles['name']}>
                        Diary
                        <Hint>Your last 50 or so films with your stars, read again a few times a day. No password, but the diary has to be public. Your watchlist and older films are only in the export.</Hint>
                    </div>
                    {data.user !== null ? <div className={styles['state']}>Connected</div> : null}
                </div>
                {
                    data.user !== null ?
                        <div className={styles['line']}>
                            <div className={styles['fact']}>
                                <strong>{data.user}</strong>
                                {data.feedAt !== null ? `, read ${when(data.feedAt)}` : null}
                            </div>
                            <Button className={styles['button']} role={'button'} disabled={busy !== null} onClick={onRefresh}>Read again</Button>
                            <Button className={styles['quiet']} role={'button'} disabled={busy !== null} onClick={onDisconnect}>Disconnect</Button>
                        </div>
                        :
                        <form className={styles['line']} onSubmit={onConnect}>
                            <input
                                className={styles['input']}
                                value={name}
                                placeholder={'Your Letterboxd name'}
                                aria-label={'Your Letterboxd name'}
                                autoComplete={'off'}
                                autoCapitalize={'off'}
                                spellCheck={false}
                                maxLength={120}
                                onChange={(event) => setName(event.target.value)}
                            />
                            <button type={'submit'} className={classNames(styles['button'], styles['main'])} disabled={busy !== null || !ready || name.trim().length === 0}>
                                {busy === 'feed' ? 'Reading' : 'Connect'}
                            </button>
                        </form>
                }
                {!running && feedMessage === null ? <div className={styles['message']}>Needs the companion, which is not running. The export works without it.</div> : renderMessage(feedMessage)}
            </section>

            <section className={classNames(styles['way'], { [styles['dragging']]: dragging })}>
                <div className={styles['head']}>
                    <div className={styles['name']}>
                        Everything, from an export
                        <Hint>Your watchlist, all ratings and the whole diary, as they are on that day. On letterboxd.com: Settings, Data, Export your data. It all stays on this PC, only names of films are looked up.</Hint>
                    </div>
                    {data.exportAt !== null && data.export.length > 0 ? <div className={styles['state']}>{when(data.exportAt)}</div> : null}
                </div>
                <div className={styles['line']}>
                    <Button className={classNames(styles['drop'])} role={'button'} disabled={busy !== null} onClick={() => inputRef.current?.click()}>
                        <Icon className={styles['icon']} name={'local-import'} />
                        {busy === 'export' ? 'Reading the file' : dragging ? 'Let go' : 'Drop the zip, or choose it'}
                    </Button>
                    {data.export.length > 0 ? <Button className={styles['quiet']} role={'button'} disabled={busy !== null} onClick={onForget}>Remove</Button> : null}
                    <input
                        ref={inputRef}
                        className={styles['file']}
                        type={'file'}
                        accept={'.zip,.csv'}
                        multiple
                        tabIndex={-1}
                        aria-hidden={'true'}
                        onChange={(event) => {
                            takeFiles(event.target.files).finally(() => {
                                if (inputRef.current) inputRef.current.value = '';
                            });
                        }}
                    />
                </div>
                {renderMessage(exportMessage)}
            </section>

            {
                films.length > 0 ?
                    <div className={styles['counts']}>
                        {([[counts.watchlist, 'to watch'], [counts.ratings, 'rated'], [counts.watched, 'watched']] as const).map(([number, label]) => (
                            <div key={label} className={styles['count']}>
                                <div className={styles['number']}>{number.toLocaleString()}</div>
                                <div className={styles['label']}>{label}</div>
                            </div>
                        ))}
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default LetterboxdPanel;
