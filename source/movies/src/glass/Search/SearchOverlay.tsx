import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import FocusLock from 'react-focus-lock';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { useGamepad } from 'stremio/services/GamepadContext';
import { FilterControls } from '../movies/browse/FilterBar';
import { isNarrowed, NO_FILTERS, toBrowseHref, type Filters } from '../movies/filters';
import { useHasTmdb } from '../movies/key';
import useAnswer from '../movies/useAnswer';
import { targetOf } from './target';
import SearchResults from './SearchResults';
import styles from './Search.less';

type Props = {
    initialText: string,
    // The text was typed while this was still loading, so typing goes on behind it.
    typed: boolean,
    onPlayUrl: (url: string) => void,
    onClose: () => void,
};

const DEBOUNCE_MS = 200;
const LINK = /^(https?:\/\/|magnet:)/i;
// One Latin letter finds nothing useful, one Chinese or Japanese sign can be a full title.
const SINGLE_LETTER = /^[\u0020-\u024f]$/;

const SearchOverlay = ({ initialText, typed, onPlayUrl, onClose }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const gamepad = useGamepad();
    const inputRef = useRef<HTMLInputElement>(null);
    const resultsKeyDownRef = useRef<((event: React.KeyboardEvent) => void) | null>(null);
    const [text, setText] = useState(initialText);
    const [query, setQuery] = useState(initialText.trim());
    const value = text.trim();
    const isLink = LINK.test(value);
    const wanted = isLink || SINGLE_LETTER.test(value) ? '' : value;
    const [chosen, setChosen] = useState<Filters>(NO_FILTERS);
    const narrowed = isNarrowed(chosen);
    const hasKey = useHasTmdb();
    const { answer, loading } = useAnswer(query, chosen);

    useEffect(() => {
        inputRef.current?.focus();
        if (!typed) inputRef.current?.select();
    }, [typed]);

    useEffect(() => {
        if (wanted.length === 0) {
            setQuery('');
            return;
        }
        const timeout = setTimeout(() => setQuery(wanted), DEBOUNCE_MS);
        return () => clearTimeout(timeout);
    }, [wanted]);

    useEffect(() => {
        gamepad?.on('buttonB', 'glass-search', onClose);
        return () => gamepad?.off('buttonB', 'glass-search', onClose);
    }, [gamepad, onClose]);

    const onSubmit = useCallback(() => {
        if (value.length === 0) {
            if (!narrowed) return;
            onClose();
            navigate(toBrowseHref(chosen).slice(1));
            return;
        }
        if (isLink) {
            onPlayUrl(value);
            return;
        }
        onClose();
        navigate(targetOf(value, answer));
    }, [value, narrowed, chosen, isLink, answer, onPlayUrl, onClose, navigate]);

    const onChoose = useCallback((changes: Partial<Filters>) => setChosen((before) => ({ ...before, ...changes })), []);
    const onClearChosen = useCallback(() => setChosen(NO_FILTERS), []);

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
            return;
        }
        if (event.target !== inputRef.current) return;
        resultsKeyDownRef.current?.(event);
        if (event.key === 'Enter' && !event.defaultPrevented) {
            event.preventDefault();
            onSubmit();
        }
    };

    const onPick = useCallback((text: string) => {
        setText(text);
        setQuery(text);
        inputRef.current?.focus();
    }, []);

    const onBackdropClick = (event: React.MouseEvent) => {
        if (event.target === event.currentTarget) onClose();
    };

    return (
        // The class name tells the gamepad navigation that this layer is on top.
        <div className={'modals-container'}>
            <FocusLock className={styles['overlay']} returnFocus={{ preventScroll: true }} lockProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Search', onKeyDown }}>
                <div className={styles['scroll']} onClick={onBackdropClick}>
                    <div className={styles['content']}>
                        <div className={styles['field']}>
                            <Icon className={styles['icon']} name={'search'} />
                            <input
                                ref={inputRef}
                                className={styles['input']}
                                type={'text'}
                                role={'combobox'}
                                aria-expanded={true}
                                aria-controls={'glass-search-results'}
                                aria-label={'Search'}
                                placeholder={'A title, a name, or what you are in the mood for'}
                                autoCorrect={'off'}
                                autoCapitalize={'off'}
                                autoComplete={'off'}
                                spellCheck={false}
                                enterKeyHint={'search'}
                                tabIndex={0}
                                value={text}
                                onChange={(event) => setText(event.currentTarget.value)}
                                onPaste={(event) => {
                                    const pasted = event.clipboardData.getData('text').trim();
                                    if (LINK.test(pasted)) onPlayUrl(pasted);
                                }}
                            />
                            {
                                text.length > 0 ?
                                    <Button className={styles['clear']} onClick={() => onPick('')}>{t('CLEAR')}</Button>
                                    :
                                    null
                            }
                            <Button className={styles['close']} title={'Close (Esc)'} onClick={onClose}>
                                <Icon className={styles['icon']} name={'close'} />
                            </Button>
                        </div>
                        {
                            isLink ?
                                <Button className={styles['link']} onClick={onSubmit}>
                                    <Icon className={styles['icon']} name={'play'} />
                                    Play this link
                                    <kbd className={styles['key']}>Enter</kbd>
                                </Button>
                                :
                                <React.Fragment>
                                    <div className={styles['choose']} role={'group'} aria-label={'Narrow it down'}>
                                        <FilterControls filters={chosen} hasKey={hasKey} onChange={onChoose} onClear={onClearChosen}>
                                            {narrowed ? <Button className={styles['quiet']} role={'button'} onClick={onClearChosen}>Clear choices</Button> : null}
                                        </FilterControls>
                                    </div>
                                    <SearchResults
                                        text={value}
                                        query={query}
                                        narrowed={narrowed}
                                        answer={answer}
                                        loading={loading}
                                        waiting={wanted !== query}
                                        inputRef={inputRef}
                                        keyDownRef={resultsKeyDownRef}
                                        onPick={onPick}
                                        onShowAll={onSubmit}
                                        onClose={onClose}
                                    />
                                </React.Fragment>
                        }
                    </div>
                </div>
            </FocusLock>
        </div>
    );
};

export default SearchOverlay;
