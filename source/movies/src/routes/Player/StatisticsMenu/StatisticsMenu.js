// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const classNames = require('classnames');
const PropTypes = require('prop-types');
const { Button } = require('stremio/components');
const { useToast } = require('stremio/common');
const { default: GlassIcon } = require('stremio/glass/icons');
const styles = require('./styles.less');

const StatisticsMenu = React.memo(React.forwardRef(({ className, peers, speed, completed, infoHash }, ref) => {
    const { t } = useTranslation();
    const toast = useToast();

    const onMouseDown = React.useCallback((event) => {
        event.nativeEvent.statisticsMenuClosePrevented = true;
    }, []);

    const onInfoHashClick = React.useCallback(() => {
        navigator.clipboard.writeText(infoHash)
            .then(() => toast.show({
                type: 'success',
                title: t('PLAYER_COPY_INFO_HASH_SUCCESS'),
                timeout: 4000,
            }))
            .catch(() => toast.show({
                type: 'error',
                title: t('PLAYER_COPY_INFO_HASH_ERROR'),
                timeout: 4000,
            }));
    }, [infoHash, t, toast]);

    return (
        <div ref={ref} className={classNames(className, styles['statistics-menu-container'])} role={'group'} aria-label={t('PLAYER_STATISTICS')} onMouseDown={onMouseDown}>
            <div className={styles['stat']} title={`${peers} ${t('PLAYER_PEERS')}`}>
                <GlassIcon name={'friends'} />
                <div className={styles['value']}>{peers}</div>
                <div className={styles['label']}>{t('PLAYER_PEERS')}</div>
            </div>
            <div className={styles['stat']} title={t('PLAYER_SPEED')}>
                <GlassIcon name={'gauge'} />
                <div className={styles['value']}>{speed}</div>
                <div className={styles['label']}>{t('MB_S')}</div>
            </div>
            {
                completed !== null ?
                    <div className={styles['stat']} title={`${Math.min(completed, 100)} % ${t('PLAYER_COMPLETED')}`}>
                        <GlassIcon name={'download'} />
                        <div className={styles['value']}>{Math.min(completed, 100)}</div>
                        <div className={styles['label']}>%</div>
                    </div>
                    :
                    null
            }
            <Button className={classNames(styles['stat'], styles['copy'])} title={`${t('COPY')}: ${t('PLAYER_INFO_HASH')} ${infoHash}`} onClick={onInfoHashClick}>
                <GlassIcon name={'copy'} />
                <div className={styles['value']}>{typeof infoHash === 'string' ? infoHash.slice(0, 5) : ''}</div>
                <div className={styles['label']}>{t('PLAYER_INFO_HASH')}</div>
            </Button>
        </div>
    );
}));

StatisticsMenu.propTypes = {
    className: PropTypes.string,
    peers: PropTypes.number,
    speed: PropTypes.number,
    completed: PropTypes.number,
    infoHash: PropTypes.string,
};

module.exports = StatisticsMenu;
