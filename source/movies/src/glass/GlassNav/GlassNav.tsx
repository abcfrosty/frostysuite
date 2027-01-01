import React, { memo, useLayoutEffect, useRef } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import OfflineIndicator from 'stremio/components/OfflineIndicator';
import NavMenu from 'stremio/components/NavBar/HorizontalNavBar/NavMenu';
import useFullscreen from 'stremio/common/Fullscreen';
import useDetailsBack from 'stremio/common/useDetailsBack';
import { withCoreSuspender } from 'stremio/common/CoreSuspender';
import useRouteInfo from 'stremio/components/FloatingNavBar/useRouteInfo';
import SearchHost, { openSearch, useSearchOverlay } from '../Search';
import useLiquid from '../useLiquid';
import styles from './GlassNav.less';

const TABS = [
    { id: 'board', label: 'Home', icon: 'home', to: '/' },
    { id: 'discover', label: 'Discover', icon: 'discover', to: '/discover' },
    { id: 'library', label: 'Library', icon: 'library', to: '/library' },
    { id: 'calendar', label: 'Calendar', icon: 'calendar', to: '/calendar' },
];

const HIDDEN_ROUTES = new Set(['', 'intro', 'player']);
const BACK_ROUTES = new Set(['metadetails']);
const BARE_ROUTES = new Set(['profiles']);

const BackButton = () => {
    const { t } = useTranslation();
    const { onBack } = useDetailsBack();
    const ref = useRef<HTMLDivElement>(null);
    useLiquid(ref);

    return (
        <Button ref={ref} className={classNames(styles['round'], styles['back'])} title={t('BACK')} onClick={onBack}>
            <Icon className={styles['icon']} name={'chevron-back'} />
        </Button>
    );
};

const SearchTab = ({ selected }: { selected: boolean }) => {
    const { open } = useSearchOverlay();
    const { query } = useRouteInfo();

    return (
        <Button
            className={classNames(styles['tab'], styles['search'])}
            title={'Search ( / )'}
            role={'button'}
            aria-haspopup={'dialog'}
            aria-expanded={open}
            aria-current={selected ? 'page' : undefined}
            onClick={() => openSearch(selected ? query ?? '' : '')}
        >
            <Icon className={styles['tab-icon']} name={'search'} />
            <span className={styles['tab-label']}>Search</span>
            <kbd className={styles['key']}>/</kbd>
        </Button>
    );
};

const Tabs = ({ selected }: { selected: string }) => {
    const pillRef = useRef<HTMLElement>(null);
    const thumbRef = useRef<HTMLDivElement>(null);
    useLiquid(pillRef);

    useLayoutEffect(() => {
        const [pill, thumb] = [pillRef.current, thumbRef.current];
        if (!pill || !thumb) return;
        const place = () => {
            const tab = pill.querySelector<HTMLElement>('[aria-current="page"]');
            thumb.style.opacity = tab ? '1' : '0';
            if (tab) {
                thumb.style.width = `${tab.offsetWidth}px`;
                thumb.style.transform = `translateX(${tab.offsetLeft}px)`;
            }
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(pill);
        return () => observer.disconnect();
    }, [selected]);

    return (
        <nav ref={pillRef} className={styles['pill']}>
            <div ref={thumbRef} className={styles['thumb']} aria-hidden={'true'} />
            {TABS.map(({ id, label, icon, to }) => (
                <Link key={id} to={to} className={styles['tab']} aria-current={id === selected ? 'page' : undefined} title={label}>
                    <Icon className={styles['tab-icon']} name={icon} />
                    <span className={styles['tab-label']}>{label}</span>
                </Link>
            ))}
            <SearchTab selected={selected === 'search'} />
        </nav>
    );
};

const Actions = ({ bare }: { bare: boolean }) => {
    const { t } = useTranslation();
    const [fullscreen, requestFullscreen, exitFullscreen, , supported] = useFullscreen();

    return (
        <div className={styles['actions']}>
            <OfflineIndicator className={styles['round']} iconClassName={styles['icon']} />
            {
                supported ?
                    <Button className={classNames(styles['round'], styles['fullscreen'])} title={t(fullscreen ? 'EXIT_FULLSCREEN' : 'ENTER_FULLSCREEN')} tabIndex={-1} onClick={fullscreen ? exitFullscreen : requestFullscreen}>
                        <Icon className={styles['icon']} name={fullscreen ? 'minimize' : 'maximize'} />
                    </Button>
                    :
                    null
            }
            {
                !bare ?
                    <Link to={'/settings'} className={styles['round']} title={t('SETTINGS')}>
                        <Icon className={styles['icon']} name={'settings'} />
                    </Link>
                    :
                    null
            }
            <NavMenu hidden={bare} portal={true} menuClassName={styles['menu']} renderLabel={renderMenuLabel} />
        </div>
    );
};

type MenuLabelProps = {
    ref: React.Ref<HTMLDivElement>,
    className: string,
    children: React.ReactNode,
    onClick: React.MouseEventHandler<HTMLDivElement>,
};

const renderMenuLabel = ({ ref, className, children, onClick }: MenuLabelProps) => (
    <div ref={ref} className={className}>
        <Button className={styles['round']} title={'Account'} onClick={onClick}>
            <Icon className={styles['icon']} name={'person-outline'} />
        </Button>
        {children}
    </div>
);

const GlassNav = memo(({ bare = false }: { bare?: boolean }) => {
    const { route } = useRouteInfo();

    if (HIDDEN_ROUTES.has(route) && !bare) return null;

    const selected = route === 'continue_watching' ? 'library' : route;
    const simplified = bare || BARE_ROUTES.has(route);

    return (
        <React.Fragment>
            <div className={styles['glass-nav']}>
                <div className={styles['start']}>
                    {
                        BACK_ROUTES.has(route) ?
                            <BackButton />
                            :
                            <Link to={'/'} className={styles['brand']} title={'Home'}>
                                <img className={styles['symbol']} src={require('/assets/images/app_icon.png')} alt={''} />
                            </Link>
                    }
                </div>
                {simplified ? <div /> : <Tabs selected={selected} />}
                <Actions bare={simplified} />
            </div>
            {simplified ? null : <SearchHost />}
        </React.Fragment>
    );
});

GlassNav.displayName = 'GlassNav';

export default withCoreSuspender(GlassNav);
