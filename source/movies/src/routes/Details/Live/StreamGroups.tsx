// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useProfile } from 'stremio/common';
import LiveFlag from 'stremio/components/LiveFlag';
import { SourceList, useSources } from 'stremio/glass/sources';
import SourceFilters, { ViewSwitch } from 'stremio/glass/sources/SourceFilters';
import useSourceView from 'stremio/glass/sources/useSourceView';
import styles from './StreamGroups.less';

type Props = {
    streams: MetaDetails['streams'],
    live: boolean,
    programmeTitle: string | null,
    channelName: string,
    onClose: () => void,
};

const StreamGroups = ({ streams, live, programmeTitle, channelName, onClose }: Props) => {
    const profile = useProfile();
    const sources = useSources(streams);
    const view = useSourceView(sources, channelName);
    const subtitle = [programmeTitle, channelName].filter((part) => typeof part === 'string' && part.length > 0).join(' · ');

    return (
        <div className={styles['stream-groups']}>
            <div className={styles['subtitle']}>
                {
                    live ?
                        <LiveFlag />
                        :
                        null
                }
                <div className={styles['subtitle-text']}>{subtitle}</div>
                {sources.total > 0 ? <ViewSwitch view={view.view} onSelect={view.setView} /> : null}
            </div>
            <SourceFilters view={view} addons={sources.addons} />
            <SourceList
                sources={sources}
                view={view}
                playerType={profile.settings.playerType}
                video={null}
                canMarkWatched={false}
                videoId={null}
                last={null}
                downloaded={false}
                onPlay={onClose}
            />
        </div>
    );
};

export default StreamGroups;
