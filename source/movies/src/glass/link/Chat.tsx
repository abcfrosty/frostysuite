import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { Button } from 'stremio/components';
import { getPlayerSession } from 'stremio/glass/player/session';
import useLink, { Chat, LONGEST_CHAT, colorOf, sendChat } from './link';
import styles from './Chat.less';

const AWAKE = 2500;

const Message = ({ chat }: { chat: Chat }) => (
    <React.Fragment>
        <b style={{ color: colorOf(chat) }}>{chat.mine ? 'You' : chat.name}</b> <span dir={'auto'}>{chat.text}</span>
    </React.Fragment>
);

type FieldProps = { autoFocus?: boolean, onSent?: () => void, onClose?: () => void };

const ChatField = ({ autoFocus, onSent, onClose }: FieldProps) => {
    const [text, setText] = useState('');
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (autoFocus) input.current?.focus();
    }, [autoFocus]);

    const send = useCallback(() => {
        // Stays in the field when it could not be sent.
        if (text.trim() !== '' && !sendChat(text)) return;
        setText('');
        onSent?.();
    }, [text, onSent]);

    const onKeyDown = useCallback((event: React.KeyboardEvent) => {
        // The player listens for keys everywhere, so typing stays in here.
        event.stopPropagation();
        // Enter also picks a word in Japanese or Chinese keyboards.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' && !event.repeat) send();
        if (event.key === 'Escape') onClose?.();
    }, [send, onClose]);

    return (
        <div className={styles['field']}>
            <input
                ref={input}
                type={'text'}
                dir={'auto'}
                value={text}
                maxLength={LONGEST_CHAT}
                placeholder={'Write to everybody'}
                aria-label={'Write to everybody'}
                autoComplete={'off'}
                onKeyDown={onKeyDown}
                onKeyUp={(event) => event.stopPropagation()}
                onChange={({ target }) => setText(target.value)}
                onBlur={() => text === '' && onClose?.()}
            />
            <Button className={styles['send']} disabled={text.trim() === ''} onClick={send}>Send</Button>
        </div>
    );
};

// In the menu of the player.
export const ChatList = () => {
    const { chats } = useLink();
    const list = useRef<HTMLDivElement>(null);
    const last = chats[chats.length - 1]?.n;

    useLayoutEffect(() => {
        if (list.current !== null) list.current.scrollTop = list.current.scrollHeight;
    }, [last]);

    return (
        <div className={styles['chat']}>
            {
                chats.length > 0 &&
                    <div ref={list} className={styles['list']} role={'log'} aria-label={'Chat'}>
                        {chats.map((chat) => <div key={chat.n} className={styles['message']}><Message chat={chat} /></div>)}
                    </div>
            }
            <ChatField />
        </div>
    );
};

const isPlaying = () => getPlayerSession() !== null && window.location.hash.startsWith('#/player');

// Over the picture: what was just said, and a quick way to answer.
export const ChatOverlay = ({ canWrite }: { canWrite: boolean }) => {
    const { bubbles } = useLink();
    const [typing, setTyping] = useState(false);
    const [awake, setAwake] = useState(false);

    useEffect(() => {
        if (!canWrite) return;
        let timer: ReturnType<typeof setTimeout>;
        let before = '';
        const onMove = ({ screenX, screenY }: MouseEvent) => {
            // The browser also reports a move when something changes under a resting pointer.
            const now = `${screenX},${screenY}`;
            if (now === before) return;
            before = now;
            clearTimeout(timer);
            timer = setTimeout(() => setAwake(false), AWAKE);
            setAwake(isPlaying());
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Enter' || event.repeat || event.isComposing || event.defaultPrevented) return;
            if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !isPlaying()) return;
            // On a button Enter presses that button.
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && focused.tabIndex >= 0) return;
            event.preventDefault();
            setTyping(true);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('keydown', onKeyDown);
            setAwake(false);
            setTyping(false);
        };
    }, [canWrite]);

    const close = useCallback(() => setTyping(false), []);
    // The player speeds up while the mouse is held down, but not in here.
    const keepMouse = useCallback((event: React.MouseEvent) => event.stopPropagation(), []);

    return (
        <div className={styles['overlay']} onMouseDown={keepMouse}>
            {bubbles.map((chat) => <div key={chat.n} className={styles['bubble']} role={'status'}><Message chat={chat} /></div>)}
            {
                typing ?
                    <div className={styles['quick']}><ChatField autoFocus onSent={close} onClose={close} /></div>
                    : canWrite &&
                        <button className={classNames(styles['open'], { [styles['awake']]: awake })} tabIndex={-1} title={'Write to everybody (Enter)'} onClick={() => setTyping(true)}>Chat</button>
            }
        </div>
    );
};
