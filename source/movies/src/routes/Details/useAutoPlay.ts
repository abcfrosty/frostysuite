// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toPath } from 'stremio-router';

type Options = {
    ready: boolean,
    loading: boolean,
    // The source on hand is the one that was hoped for, nothing better can still come.
    settled: boolean,
    href: string | null,
    play: () => void,
    contentRef: React.RefObject<HTMLElement>,
};

// How long slow add-ons get to bring the wanted source once there is something else to play.
const PATIENCE = 3000;

// One click is enough, also before any source is there: this starts the wanted one as soon as it arrives.
const useAutoPlay = ({ ready, loading, settled, href, play, contentRef }: Options) => {
    const location = useLocation();
    const navigate = useNavigate();
    const wanted = (location.state as { playBest?: boolean } | null)?.playBest === true;
    const [patient, setPatient] = useState(true);
    const found = href !== null;
    const startedKey = useRef<string | null>(null);

    const setWanted = useCallback((playBest: boolean) => {
        navigate(`${location.pathname}${location.search}`, { replace: true, state: { ...location.state, playBest: playBest || undefined } });
    }, [navigate, location]);
    const request = useCallback(() => setWanted(true), [setWanted]);
    // Also keeps the way back from the player from starting it again.
    const forget = useCallback(() => setWanted(false), [setWanted]);

    useEffect(() => {
        if (!wanted || !found) {
            return;
        }
        setPatient(true);
        const timeout = window.setTimeout(() => setPatient(false), PATIENCE);
        return () => window.clearTimeout(timeout);
    }, [wanted, found]);

    useEffect(() => {
        const wait = found ? !settled && loading && patient : loading;
        if (!wanted || !ready || wait || startedKey.current === location.key) {
            return;
        }
        startedKey.current = location.key;
        forget();
        // Links to other players need a real click, those wait on the button.
        if (href !== null && href.startsWith('#/')) {
            play();
            navigate(toPath(href));
        }
    }, [wanted, ready, loading, settled, patient, found, href, play, forget, navigate, location.key]);

    // Whoever starts to look around in the sources wants to choose.
    useEffect(() => {
        const content = contentRef.current;
        if (!wanted || !content) {
            return;
        }
        const onPointerDown = (event: PointerEvent) => {
            // The button cancels by itself. Stopping on the press would make the click that follows start it again.
            if (!(event.target as HTMLElement).closest('[data-primary-action]')) {
                forget();
            }
        };
        content.addEventListener('pointerdown', onPointerDown);
        content.addEventListener('wheel', forget, { passive: true });
        return () => {
            content.removeEventListener('pointerdown', onPointerDown);
            content.removeEventListener('wheel', forget);
        };
    }, [wanted, forget, contentRef]);

    return { starting: wanted, request, cancel: forget };
};

export default useAutoPlay;
