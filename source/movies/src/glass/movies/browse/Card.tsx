import React, { memo, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Image from 'stremio/components/Image';
import { useOwnRating } from 'stremio/glass/letterboxd/store';
import useWatchlist from 'stremio/glass/watchlist';
import type { Title } from '../types';
import { hrefOf, prepare } from './useOpenTitle';
import styles from './Card.less';

type Props = {
    title: Title,
    caption: string,
    seen: boolean,
    opening: boolean,
    onOpen: (title: Title, elsewhere: boolean) => void,
    id?: string,
    index?: number,
    tabIndex?: number,
    selected?: boolean,
};

const POINTED = 120;

const Card = memo(({ title, caption, seen, opening, onOpen, id, index, tabIndex = 0, selected = false }: Props) => {
    const timer = useRef(0);
    const [href, setHref] = useState(() => hrefOf(title));
    // A middle click that came before the address of the title was known.
    const wantsToggle = useRef(false);
    const { saved, toggle } = useWatchlist({ type: title.kind, name: title.name, href, poster: title.poster });
    const ownRating = useOwnRating(title.name, title.year);
    const find = () => prepare(title).then((found) => found && setHref(found)).catch(() => undefined);
    const point = () => {
        window.clearTimeout(timer.current);
        if (href === undefined) timer.current = window.setTimeout(find, POINTED);
    };
    const leave = () => window.clearTimeout(timer.current);
    useEffect(() => () => window.clearTimeout(timer.current), []);
    useEffect(() => {
        if (!toggle || !wantsToggle.current) return;
        wantsToggle.current = false;
        toggle();
    }, [toggle]);
    const label = title.year ? `${title.name} (${title.year})` : title.name;

    const onClick = (event: React.MouseEvent) => {
        event.preventDefault();
        onOpen(title, event.ctrlKey || event.metaKey || event.shiftKey);
    };
    const onKeyDown = (event: React.KeyboardEvent) => {
        // A link without an address yet does not react to Enter by itself.
        if (event.key !== 'Enter' || event.repeat) return;
        event.preventDefault();
        onOpen(title, event.ctrlKey || event.metaKey);
    };

    return (
        <a
            id={id}
            className={classNames(styles['card'], { [styles['opening']]: opening, [styles['selected']]: selected })}
            href={href}
            role={'link'}
            title={label}
            aria-label={[label, caption, title.note, seen ? 'seen' : ''].filter(Boolean).join(', ')}
            data-index={index}
            tabIndex={tabIndex}
            draggable={false}
            onClick={onClick}
            onMouseDown={(event) => {
                // As long as there is no address, the middle button would start scrolling the page instead.
                if (event.button === 1) event.preventDefault();
            }}
            onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                if (toggle) {
                    toggle();
                } else {
                    wantsToggle.current = true;
                    find();
                }
            }}
            onKeyDown={onKeyDown}
            onPointerEnter={point}
            onPointerLeave={leave}
            onFocus={point}
            onBlur={leave}
        >
            <div className={styles['poster']}>
                <Image
                    className={styles['image']}
                    src={title.poster ?? undefined}
                    alt={''}
                    decoding={'async'}
                    draggable={false}
                    renderFallback={() => <div className={styles['nameplate']}>{title.name}</div>}
                />
                {
                    saved || ownRating !== null ?
                        <div className={styles['marks']}>
                            {ownRating !== null ? <div className={styles['mark']} title={`You gave it ${ownRating} of 5 on Letterboxd`}><Icon className={styles['icon']} name={'star'} />{ownRating}</div> : null}
                            {saved ? <div className={styles['mark']} title={'On your watchlist'}><Icon className={styles['icon']} name={'library'} /></div> : null}
                        </div>
                        :
                        null
                }
                {seen ? <div className={styles['seen']}><Icon className={styles['icon']} name={'checkmark'} /></div> : null}
            </div>
            <div className={styles['name']}>{title.name}</div>
            <div className={styles['caption']}>{caption}</div>
            {title.note ? <div className={styles['note']}>{title.note}</div> : null}
        </a>
    );
});

Card.displayName = 'Card';

export default Card;
