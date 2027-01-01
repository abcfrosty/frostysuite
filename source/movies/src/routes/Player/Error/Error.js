// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classNames = require('classnames');
const { useTranslation } = require('react-i18next');
const { Button } = require('stremio/components');
const { default: GlassIcon } = require('stremio/glass/icons');
const styles = require('./styles');

const Error = React.forwardRef(({ className, failure, stream, onRetry, onNextSource, onChooseSource, onOpenSettings }, ref) => {
    const { t } = useTranslation();
    const { kind, title, text, moves, silent, next, looking } = failure;
    const { playlist, fileName } = stream?.deepLinks?.externalPlayer ?? {};
    const nextFirst = next !== null;
    const detail = [
        moves > 0 && `${moves} other ${moves === 1 ? 'source' : 'sources'} tried`,
        silent.length > 0 && `No answer from ${silent.join(', ')}`,
        looking && 'Looking for another source',
    ].filter(Boolean);

    return (
        <div ref={ref} className={classNames(className, styles['error'])}>
            <div className={styles['box']} role={'alert'}>
                <div className={styles['title']}>{title}</div>
                <div className={styles['text']}>{text}</div>
                {detail.length > 0 ? <div className={styles['detail']}>{detail.join(' · ')}</div> : null}
                <div className={styles['buttons']}>
                    {
                        nextFirst ?
                            <Button className={classNames(styles['button'], styles['main'])} title={`Play ${next}`} onClick={onNextSource}>
                                <GlassIcon name={'play'} />
                                <div className={styles['label']}>{next}</div>
                            </Button>
                            :
                            null
                    }
                    <Button className={classNames(styles['button'], { [styles['main']]: !nextFirst })} title={'Try again'} onClick={onRetry}>
                        <GlassIcon name={'reset'} />
                        <div className={styles['label']}>Try again</div>
                    </Button>
                    {
                        onChooseSource !== null ?
                            <Button className={styles['button']} title={'Choose another source'} onClick={onChooseSource}>
                                <GlassIcon name={'lines'} />
                                <div className={styles['label']}>Sources</div>
                            </Button>
                            :
                            null
                    }
                    {
                        kind === 'server-down' || kind === 'server-refuses' ?
                            <Button className={styles['button']} title={'Open settings'} onClick={onOpenSettings}>
                                <GlassIcon name={'sliders'} />
                                <div className={styles['label']}>Settings</div>
                            </Button>
                            :
                            null
                    }
                    {
                        (kind === 'format' || kind === 'no-play') && playlist && fileName ?
                            <Button className={styles['button']} title={t('PLAYER_OPEN_IN_EXTERNAL')} href={playlist} download={fileName} target={'_blank'}>
                                <GlassIcon name={'open'} />
                                <div className={styles['label']}>Other player</div>
                            </Button>
                            :
                            null
                    }
                </div>
            </div>
        </div>
    );
});

Error.displayName = 'Error';

Error.propTypes = {
    className: PropTypes.string,
    failure: PropTypes.shape({
        kind: PropTypes.string,
        title: PropTypes.string,
        text: PropTypes.string,
        moves: PropTypes.number,
        silent: PropTypes.arrayOf(PropTypes.string),
        next: PropTypes.string,
        looking: PropTypes.bool,
    }).isRequired,
    stream: PropTypes.object,
    onRetry: PropTypes.func.isRequired,
    onNextSource: PropTypes.func.isRequired,
    onChooseSource: PropTypes.func,
    onOpenSettings: PropTypes.func.isRequired,
};

module.exports = Error;
