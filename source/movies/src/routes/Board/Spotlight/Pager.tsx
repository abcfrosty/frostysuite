// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import { getSmallBackground } from 'stremio/components/ContinueWatchingItem/artwork';
import styles from './Pager.less';

type Props = {
    className?: string,
    id: string,
    items: MetaItemPreviewCatalogsWithExtra[],
    index: number,
    stopped: boolean,
    onSelect: (slide: number) => void,
    onPrevious: () => void,
    onNext: () => void,
    onTogglePause: () => void,
};

const renderNothing = () => null;

const Pager = ({ className, id, items, index, stopped, onSelect, onPrevious, onNext, onTogglePause }: Props) => {
    const { t } = useTranslation();

    return (
        <div className={classNames(className, styles['pager'], { [styles['stopped']]: stopped })}>
            <Button className={styles['control']} aria-label={t('BOARD_SPOTLIGHT_PREVIOUS')} onClick={onPrevious}>
                <Icon className={styles['icon']} name={'chevron-back'} />
            </Button>
            <div className={styles['thumbs']} role={'tablist'} aria-label={t('BOARD_SPOTLIGHT')}>
                {
                    items.map((item, slide) => (
                        <Button
                            key={item.id}
                            className={classNames(styles['thumb'], { [styles['on']]: slide === index })}
                            title={item.name}
                            role={'tab'}
                            aria-selected={slide === index}
                            aria-controls={`${id}-${slide}`}
                            aria-label={item.name}
                            onClick={() => onSelect(slide)}
                        >
                            <Image className={styles['image']} src={getSmallBackground(item.background) ?? undefined} alt={''} decoding={'async'} renderFallback={renderNothing} />
                            <div className={styles['bar']}>
                                {
                                    slide === index ?
                                        <div className={styles['fill']} onAnimationEnd={stopped ? undefined : onNext} />
                                        :
                                        null
                                }
                            </div>
                        </Button>
                    ))
                }
            </div>
            <Button className={styles['control']} aria-label={t('BOARD_SPOTLIGHT_NEXT')} onClick={onNext}>
                <Icon className={styles['icon']} name={'chevron-forward'} />
            </Button>
            <Button className={styles['control']} aria-label={stopped ? t('BOARD_SPOTLIGHT_RESUME') : t('BOARD_SPOTLIGHT_PAUSE')} onClick={onTogglePause}>
                <Icon className={styles['icon']} name={stopped ? 'play' : 'pause'} />
            </Button>
        </div>
    );
};

export default Pager;
