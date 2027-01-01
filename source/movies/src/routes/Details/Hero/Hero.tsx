// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { formatDate, getMinutesLeft, parseDate } from 'stremio/common/format';
import useMetaLinks from 'stremio/common/useMetaLinks';
import Logo from 'stremio/components/Logo';
import Facts from 'stremio/components/MetaPreview/Facts';
import { OwnRating } from 'stremio/glass/letterboxd';
import Description from './Description';
import Credits from './Credits';
import styles from './Hero.less';

type Props = {
    className?: string,
    metaItem: MetaItemPreview,
    video: Video | null,
    libraryItem: LibraryItem | null,
    compact?: boolean,
    children?: React.ReactNode,
};

const Hero = ({ className, metaItem, video, libraryItem, compact = false, children }: Props) => {
    const { t, i18n } = useTranslation();
    const { groups, imdb } = useMetaLinks(metaItem.links);
    const released = parseDate(metaItem.released);
    const minutesLeft = video !== null ? getMinutesLeft(libraryItem, video.id) : null;
    const episode = video !== null && typeof video.season === 'number' && typeof video.episode === 'number' ?
        `${video.season === 0 ? t('SPECIAL') : t('SEASON_NUMBER', { season: video.season })} · ${t('EPISODE')} ${video.episode}`
        :
        null;

    return (
        <div className={classNames(className, styles['hero'])}>
            {!compact ? <Logo logo={metaItem.logo} name={metaItem.name} /> : null}
            {
                video !== null && !compact ?
                    <React.Fragment>
                        {episode !== null ? <div className={styles['episode']}>{episode}</div> : null}
                        <h1 className={styles['title']}>{video.title || video.id}</h1>
                    </React.Fragment>
                    :
                    null
            }
            <Facts
                className={styles['facts']}
                items={
                    video === null ?
                        [
                            metaItem.releaseInfo || (released !== null ? String(released.getFullYear()) : null),
                            metaItem.runtime,
                        ]
                        :
                        [
                            formatDate(video.released, i18n.language),
                            metaItem.runtime,
                            minutesLeft !== null ? t('CONTINUE_WATCHING_TIME_LEFT', { minutes: minutesLeft }) : null,
                        ]
                }
                imdb={video === null ? imdb : null}
            >
                {video === null ? <OwnRating name={metaItem.name} releaseInfo={metaItem.releaseInfo} /> : null}
            </Facts>
            <Description className={styles['description']} text={video !== null ? video.overview || metaItem.description : metaItem.description} />
            <div className={styles['actions']}>{children}</div>
            {video === null ? <Credits className={styles['credits']} groups={groups} /> : null}
        </div>
    );
};

export default Hero;
