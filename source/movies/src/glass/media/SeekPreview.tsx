import React, { useEffect } from 'react';
import classNames from 'classnames';
import usePlayerSession from '../player/session';
import { useMediaReady } from './service';
import { askPicture, nearest, stopAsking, usePictures } from './seekPictures';
import styles from './SeekPreview.less';

type Props = {
    timeMs: number,
    // True while the person drags upwards from the timeline: a big picture instead of the small one.
    large: boolean,
};

// The picture above the timeline while hovering or dragging. The player places it.
// Without the companion, or when the video is too slow for it, there is only the time.
const SeekPreview = ({ timeMs, large }: Props) => {
    const ready = useMediaReady() === 'ready';
    const videoUrl = usePlayerSession()?.info.videoUrl ?? null;
    const { url, pictures } = usePictures();

    useEffect(() => {
        if (ready && videoUrl !== null) askPicture({ url: videoUrl, timeMs, large });
    }, [ready, videoUrl, timeMs, large]);
    useEffect(() => stopAsking, []);

    const picture = url === videoUrl ? nearest(pictures, timeMs) : null;
    if (picture === null) return null;

    return <img className={classNames(styles['picture'], { [styles['large']]: large })} src={picture.src} alt={''} draggable={false} />;
};

export default SeekPreview;
