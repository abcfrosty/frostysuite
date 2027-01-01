import { RefObject, useEffect } from 'react';
import { getGlassPrefs, subscribeGlassPrefs } from 'stremio/glass/prefs';

// Font and edge are the two things Stremio's video library has no setting for. It draws captions as
// plain elements inside the video container, so the container carries them (Video/styles.less).
const useCaptionLook = (containerRef: RefObject<HTMLElement>) => {
    useEffect(() => {
        const apply = () => {
            const container = containerRef.current;
            if (!container) return;
            const { captionFont, captionEdge } = getGlassPrefs();
            container.style.setProperty('--caption-font', `"${captionFont}", sans-serif`);
            container.dataset.captionEdge = captionEdge;
        };

        apply();
        return subscribeGlassPrefs(apply);
    }, [containerRef]);
};

export default useCaptionLook;
