import { useCallback, useState } from 'react';
import { useNavigateWithOrigin } from 'stremio-router';
import useToast from 'stremio/common/Toast/useToast';
import { detailsHref, imdbIdOf } from '../ask';
import type { Title } from '../types';

const known = new Map<string, string>();

export const hrefOf = (title: Title): string | undefined => {
    const imdb = title.imdb ?? known.get(title.key);
    return imdb ? detailsHref(title.kind, imdb) : undefined;
};

// Asked for as soon as somebody points at a title, so the click itself has nothing to wait for.
export const prepare = async (title: Title): Promise<string | null> => {
    const href = hrefOf(title);
    if (href) return href;
    const imdb = await imdbIdOf(title);
    if (!imdb) return null;
    known.set(title.key, imdb);
    return detailsHref(title.kind, imdb);
};

const useOpenTitle = (onOpened?: () => void) => {
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const toast = useToast();
    const [opening, setOpening] = useState<string | null>(null);

    const open = useCallback(async (title: Title, elsewhere = false) => {
        setOpening(title.key);
        const href = await prepare(title).catch(() => null);
        setOpening(null);
        if (href === null) {
            toast.show({ type: 'error', title: `${title.name} can't be opened`, message: 'It has no IMDb entry, and sources are found by that.', timeout: 5000 });
        } else if (elsewhere) {
            window.open(href, '_blank');
        } else {
            onOpened?.();
            navigateWithOrigin(href);
        }
    }, [navigateWithOrigin, toast, onOpened]);

    return { open, opening };
};

export default useOpenTitle;
