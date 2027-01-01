// Copyright (C) 2017-2026 Smart code 203358507

import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import getScrollParent from 'stremio/common/getScrollParent';
import Image from 'stremio/components/Image';
import Logo from 'stremio/components/Logo';
import styles from './HeroArt.less';

type Props = {
    className?: string,
    art: string | null,
    still?: string | null,
    logo: string | null,
    name: string,
    label?: string | null,
    title?: string | null,
    blurred?: boolean,
};

const renderFallback = () => null;

const HeroArt = ({ className, art, still = null, logo, name, label = null, title = null, blurred = false }: Props) => {
    const headerRef = useRef<HTMLElement>(null);
    const [passed, setPassed] = useState(false);

    // The picture scrolls with the page. Only the small title in the top bar has to know when it is gone.
    useEffect(() => {
        const header = headerRef.current;
        if (!header) {
            return;
        }
        const observer = new IntersectionObserver(([entry]) => {
            setPassed(!entry.isIntersecting && entry.boundingClientRect.bottom < window.innerHeight / 2);
        }, { root: getScrollParent(header), rootMargin: '-96px 0px 0px 0px' });
        observer.observe(header);
        return () => observer.disconnect();
    }, []);

    return (
        <React.Fragment>
            <div className={classNames(styles['bar'], { [styles['visible']]: passed })} aria-hidden={'true'}>
                <div className={styles['bar-content']}>
                    <div className={styles['bar-text']}>{title ?? name}</div>
                </div>
            </div>
            <header ref={headerRef} className={classNames(className, styles['hero-art'])}>
                <div className={styles['art']} aria-hidden={'true'}>
                    {
                        typeof art === 'string' && art.length > 0 ?
                            <Image className={styles['image']} src={art} alt={''} renderFallback={renderFallback} />
                            :
                            null
                    }
                    {
                        typeof still === 'string' && still.length > 0 ?
                            <Image className={classNames(styles['image'], styles['still'], { [styles['blurred']]: blurred })} src={still} alt={''} renderFallback={renderFallback} />
                            :
                            null
                    }
                </div>
                <div className={styles['copy']}>
                    {
                        typeof title === 'string' ?
                            <React.Fragment>
                                {typeof label === 'string' && label.length > 0 ? <div className={styles['label']}>{label}</div> : null}
                                <h1 className={styles['title']}>{title}</h1>
                            </React.Fragment>
                            :
                            <Logo className={styles['logo']} logo={logo} name={name} />
                    }
                </div>
            </header>
        </React.Fragment>
    );
};

export default HeroArt;
