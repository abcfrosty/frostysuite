import React, { forwardRef, useMemo } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { Button, Image } from 'stremio/components';
import GlassIcon from 'stremio/glass/icons';
import styles from './Buffering.less';

type Statistics = {
    peers: number,
    speed: number,
    downloaded: number | null,
};

type Props = {
    className: string,
    logo: string,
    progress: number,
    statistics?: Statistics | null,
    note?: string | null,
    // Offered when loading takes long.
    onAnotherSource?: (() => void) | null,
};

const Buffering = forwardRef<HTMLDivElement, Props>(({ className, logo, progress, statistics, note, onAnotherSource }, ref) => {
    const { t } = useTranslation();

    const style = useMemo(() => {
        return {
            clipPath: `inset(0 ${100 - progress}% 0 0)`,
        };
    }, [progress]);

    const renderLogo = (className: string, style?: React.CSSProperties) => (
        <Image
            className={className}
            style={style}
            src={logo}
            alt={' '}
            renderFallback={() => (
                <img
                    className={classNames(className, styles['fallback'])}
                    style={style}
                    src={require('/assets/images/app_icon.png')}
                    alt={' '}
                />
            )}
        />
    );

    return (
        <div ref={ref} className={classNames(className, styles['buffering'], { [styles['with-statistics']]: !!statistics })}>
            {renderLogo(styles['logo'], style)}
            {renderLogo(classNames(styles['logo'], styles['background']))}
            {
                note ?
                    <div className={styles['note']} role={'status'}>
                        {note}
                        {
                            onAnotherSource ?
                                <Button className={styles['note-button']} title={'Try another source'} onClick={onAnotherSource}><GlassIcon name={'end'} /> Other source</Button>
                                :
                                null
                        }
                    </div>
                    :
                    null
            }
            {
                statistics ?
                    <div className={styles['statistics']}>
                        <div className={styles['stat']} title={t('PLAYER_PEERS')}><GlassIcon name={'friends'} />{statistics.peers}</div>
                        <div className={styles['stat']} title={t('PLAYER_SPEED')}><GlassIcon name={'gauge'} />{`${statistics.speed} ${t('MB_S')}`}</div>
                        {
                            statistics.downloaded !== null ?
                                <div className={styles['stat']} title={t('PLAYER_COMPLETED')}><GlassIcon name={'download'} />{`${statistics.downloaded} MB`}</div>
                                :
                                null
                        }
                    </div>
                    :
                    null
            }
        </div>
    );
});

export default Buffering;
