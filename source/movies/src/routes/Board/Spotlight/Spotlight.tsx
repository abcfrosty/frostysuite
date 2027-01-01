// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { useCore } from 'stremio/core';
import { addToLibrary } from 'stremio/glass/home/shelved';
import Image from 'stremio/components/Image';
import useRouteFocused, { useRouteActive } from 'stremio/common/useRouteFocused';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import useCarousel from './useCarousel';
import useSpotlightSwipe from './useSpotlightSwipe';
import Slide from './Slide';
import Pager from './Pager';
import styles from './Spotlight.less';

type Props = {
    className?: string,
    items: MetaItemPreviewCatalogsWithExtra[],
    sentinelRef?: React.Ref<HTMLDivElement>,
};

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const MOBILE_QUERY = `(max-width: ${screenSizes.xsmall})`;

const renderNothing = () => null;

const Spotlight = ({ className, items, sentinelRef }: Props) => {
    const { t } = useTranslation();
    const core = useCore();
    const id = useId();
    const sectionRef = useRef<HTMLElement>(null);
    const routeActive = useRouteActive();
    const routeFocused = useRouteFocused();
    const isMobile = useMediaQuery(MOBILE_QUERY);
    const [reducedMotion] = useState(() => window.matchMedia(REDUCED_MOTION_QUERY).matches);
    const ids = useMemo(() => items.map((item) => item.id), [items]);
    const { index, paused, shown, go, togglePaused } = useCarousel(ids, reducedMotion);
    const stopped = paused || isMobile || !routeActive;
    const onPrevious = () => go(index - 1);
    const onNext = () => go(index + 1);

    useSpotlightSwipe({ sectionRef, enabled: items.length > 1 && routeFocused, onPrevious, onNext });

    // Titles and descriptions differ in height, so where the text begins is measured.
    useLayoutEffect(() => {
        const section = sectionRef.current;
        const slide = document.getElementById(`${id}-${index}`);
        if (!section || !slide) return;
        const observer = new ResizeObserver(() => section.style.setProperty('--text-top', `${slide.offsetTop}px`));
        observer.observe(section);
        observer.observe(slide);
        return () => observer.disconnect();
    }, [id, index, shown]);

    const onToggleLibrary = useCallback((item: MetaItemPreviewCatalogsWithExtra) => {
        if (item.inLibrary) core.transport.dispatch({ action: 'Ctx', args: { action: 'RemoveFromLibrary', args: item.id } });
        else addToLibrary(core, item);
    }, [core]);

    return (
        <section
            ref={sectionRef}
            className={classNames(className, styles['spotlight'])}
            aria-roledescription={'carousel'}
            aria-label={t('BOARD_SPOTLIGHT')}
        >
            <div className={styles['art']} aria-hidden={'true'}>
                {
                    items.map((item, slide) => (
                        shown.has(item.id) ?
                            <div key={item.id} className={classNames(styles['backdrop'], { [styles['on']]: slide === index })}>
                                <Image className={styles['image']} src={item.background ?? undefined} alt={''} decoding={'async'} renderFallback={renderNothing} />
                            </div>
                            :
                            null
                    ))
                }
                <div className={styles['scrim']} />
            </div>
            {
                items.map((item, slide) => (
                    shown.has(item.id) ?
                        <Slide
                            key={item.id}
                            id={`${id}-${slide}`}
                            item={item}
                            active={slide === index}
                            onToggleLibrary={onToggleLibrary}
                        />
                        :
                        null
                ))
            }
            {
                items.length > 1 ?
                    <Pager
                        className={styles['pager']}
                        id={id}
                        items={items}
                        index={index}
                        stopped={stopped}
                        onSelect={go}
                        onPrevious={onPrevious}
                        onNext={onNext}
                        onTogglePause={togglePaused}
                    />
                    :
                    null
            }
            <div ref={sentinelRef} className={styles['sentinel']} aria-hidden={'true'} />
        </section>
    );
};

export default Spotlight;
