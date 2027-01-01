import { useEffect, useState } from 'react';
import { fetchPicture } from './service';

const REST = 250;

// The exact picture at one moment. The old one stays until the new one is there.
const useStill = (url: string | null, timeMs: number, width: number) => {
    const [src, setSrc] = useState<string | null>(null);

    useEffect(() => {
        if (url === null) return;
        const abort = new AbortController();
        const timer = setTimeout(() => {
            fetchPicture(url, timeMs, width, true, abort.signal)
                .then((src) => abort.signal.aborted ? URL.revokeObjectURL(src) : setSrc(src))
                .catch(() => !abort.signal.aborted && setSrc(null));
        }, REST);
        return () => {
            clearTimeout(timer);
            abort.abort();
        };
    }, [url, timeMs, width]);

    useEffect(() => () => {
        if (src !== null) URL.revokeObjectURL(src);
    }, [src]);

    return src;
};

export default useStill;
