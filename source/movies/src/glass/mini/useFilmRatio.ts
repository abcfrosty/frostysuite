import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

const USUAL = 16 / 9;

// Width by height of the picture that plays, black bars of the file included.
const useFilmRatio = (containerRef: RefObject<HTMLElement>, { active, on, off }: Shell) => {
    const [ratio, setRatio] = useState(USUAL);

    useEffect(() => {
        if (!active) return;
        const onChange = ({ name, data }: { name: string, data?: { aspect?: number, w?: number, h?: number } | null }) => {
            if (name !== 'video-params' || !data) return;
            setRatio(data.aspect || (data.w && data.h ? data.w / data.h : USUAL));
        };
        on('mpv-prop-change', onChange);
        return () => off('mpv-prop-change', onChange);
    }, [active, on, off]);

    useEffect(() => {
        const container = containerRef.current;
        if (active || container === null) return;
        const onSize = ({ target }: Event) => {
            if (target instanceof HTMLVideoElement && target.videoHeight > 0) setRatio(target.videoWidth / target.videoHeight);
        };
        // These do not bubble. The video element itself changes with each film.
        container.addEventListener('loadedmetadata', onSize, true);
        container.addEventListener('resize', onSize, true);
        return () => {
            container.removeEventListener('loadedmetadata', onSize, true);
            container.removeEventListener('resize', onSize, true);
        };
    }, [containerRef, active]);

    return ratio;
};

export default useFilmRatio;
