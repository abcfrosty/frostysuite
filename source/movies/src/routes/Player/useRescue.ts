import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useNavigate } from 'react-router';
import toPath from 'stremio/router/toPath';
import { useCore } from 'stremio/core';
import { useLiveRef, useToast } from 'stremio/common';
import useOnline from 'stremio/common/useOnline';
import { watchTime } from 'stremio/glass/player/clock';
import { playMini } from 'stremio/glass/mini/store';
import type { Clock } from 'stremio/glass/player/clock';
import diagnose from 'stremio/glass/player/rescue/diagnose';
import type { Cause, TroubleKind } from 'stremio/glass/player/rescue/diagnose';
import getText from 'stremio/glass/player/rescue/texts';
import type { FinderResult } from 'stremio/glass/player/rescue/SourceFinder';

// How long nothing at all may arrive before the source counts as stuck, and how long loading may take
// in total even when a little still trickles in.
const STUCK_MS = 25000;
const STUCK_SERVER_MS = 60000;
const LONGEST_MS = 120000;
const LONGEST_SERVER_MS = 300000;
const SLOW_MS = 10000;
// This many sources in a row, then the person decides.
const MAX_MOVES = 5;
// A source that played this long was a good one.
const GOOD_MS = 60000;
const NOTICE_MS = 7000;

type VideoState = {
    stream: { url?: string } | null,
    loaded?: boolean | null,
    paused: boolean | null,
    buffering: boolean | null,
    duration: number | null,
};

type Options = {
    player: Player,
    clock: Clock,
    state: VideoState,
    containerRef: RefObject<HTMLElement>,
    // Which video is on, whatever the source.
    videoKey: string,
    serverUrl: string | null,
    // True when the streaming server gave an error or no answer at all.
    serverMissing: boolean,
    peers: number,
    downloaded: number | null,
    casting: boolean,
    unload: () => void,
    // The film is only a small picture beside another screen, which has to stay open.
    mini: boolean,
};

type Trouble = { cause: Cause, kind: TroubleKind | null, started: boolean };

const NO_RESULT: FinderResult = { ready: false, next: null, silent: [] };
const NEVER_MOVE: TroubleKind[] = ['offline', 'cast'];

// Links can change between two visits, so the text of the source counts too.
const getKeys = (stream: Stream) => [
    stream.infoHash ? `${stream.infoHash.toLowerCase()}/${stream.fileIdx ?? ''}` : null,
    stream.url ?? null,
    stream.ytId ?? null,
    stream.description ? `${stream.name}\n${stream.description}` : null,
].filter((key): key is string => key !== null);

const useRescue = ({ player, clock, state, containerRef, videoKey, serverUrl, serverMissing, peers, downloaded, casting, unload, mini }: Options) => {
    const core = useCore();
    const navigate = useNavigate();
    const toast = useToast();
    const online = useOnline();
    const [trouble, setTrouble] = useState<Trouble | null>(null);
    const [result, setResult] = useState(NO_RESULT);
    const [attempt, setAttempt] = useState(0);
    const [slow, setSlow] = useState(false);
    const tried = useRef({ videoKey, keys: new Set<string>(), moves: 0 });
    const position = useRef<{ videoKey: string, time: number } | null>(null);
    const loaded = useRef({ videoKey, start: 0 });
    // How long the video was at the first source, to notice a sample or a different file later.
    const length = useRef<{ videoKey: string, duration: number } | null>(null);
    const moved = useRef<{ label: string, short: string, started: boolean } | null>(null);
    const live = useLiveRef({ player, state, serverUrl, peers, videoKey });

    if (tried.current.videoKey !== videoKey) {
        tried.current = { videoKey, keys: new Set(), moves: 0 };
    }

    const stream = player.selected?.stream ?? null;
    const path = player.selected?.streamRequest?.path ?? null;
    const metaId = player.selected?.metaRequest?.path.id ?? null;
    const isTorrent = typeof stream?.infoHash === 'string' || stream?.url?.startsWith('magnet:') === true;

    const report = useCallback((cause: Cause) => {
        const { player, state } = live.current;
        const stream = player.selected?.stream;
        if (stream) {
            getKeys(stream).forEach((key) => tried.current.keys.add(key));
        }
        const at = position.current?.videoKey === loaded.current.videoKey ? position.current.time : loaded.current.start;
        const started = at > loaded.current.start + 1000 || (state.loaded === true && at > 0 && 'code' in cause && cause.code !== 83);
        setResult(NO_RESULT);
        setTrouble((trouble) => trouble ?? { cause, kind: null, started });
    }, []);

    // The spot to load from: where this video was last, also after a change of source or a restart of the server.
    const getStart = useCallback((libraryTime: number) => {
        const { videoKey } = live.current;
        const last = position.current;
        const start = last !== null && last.videoKey === videoKey ? last.time : libraryTime;
        loaded.current = { videoKey, start };
        return start;
    }, []);

    const clear = useCallback(() => {
        setTrouble(null);
        setResult(NO_RESULT);
    }, []);

    useEffect(() => watchTime(clock, (time) => {
        // While loading the clock already shows the spot it will start from.
        if (time === null || time <= 0 || live.current.state.loaded !== true) return;
        position.current = { videoKey: loaded.current.videoKey, time };
        if (time - loaded.current.start > GOOD_MS) tried.current.moves = 0;
    }), [clock]);

    // A source that ends before the spot where the person was is a different file. It must not count as watched.
    const isTooShort = useCallback(() => {
        const { duration } = live.current.state;
        if (tried.current.moves === 0 || duration === null) return false;

        const { videoKey, start } = loaded.current;
        const expected = length.current?.videoKey === videoKey ? length.current.duration : 0;
        return duration < start - 5000 || duration < expected / 2;
    }, []);
    useEffect(() => {
        if (!state.loaded || state.duration === null) return;

        if (isTooShort()) report({ sign: 'too-short' });
        else if (length.current?.videoKey !== loaded.current.videoKey) length.current = { videoKey: loaded.current.videoKey, duration: state.duration };
    }, [state.loaded, state.duration, isTooShort, report]);

    // Without the server a torrent has nowhere to come from, so there is nothing to wait for.
    // The player reports it where it would have loaded the video: loading also clears the last trouble.
    const unavailable = !casting && (player.stream?.type === 'Err' || (isTorrent && serverMissing));

    // Until the first picture is there a video counts as paused, also when it is about to play. Only after that does paused mean that someone paused it.
    const waiting = trouble === null && !casting && (state.stream === null || state.loaded !== true || (state.buffering === true && state.paused !== true));
    const viaServer = isTorrent || /\/hlsv2\//.test(containerRef.current?.querySelector('video')?.currentSrc ?? '');
    const progress = useLiveRef(`${downloaded}|${state.loaded}|${state.stream === null}`);
    useEffect(() => {
        setSlow(false);
        if (!waiting) return;

        const startedAt = Date.now();
        let lastSign = '';
        let lastSignAt = startedAt;
        const interval = setInterval(() => {
            const now = Date.now();
            const { time, buffered } = clock.get();
            const sign = `${time}|${buffered}|${progress.current}`;
            if (sign !== lastSign) {
                lastSign = sign;
                lastSignAt = now;
            }
            if (now - startedAt > SLOW_MS) setSlow(true);
            if (now - lastSignAt > (viaServer ? STUCK_SERVER_MS : STUCK_MS) || now - startedAt > (viaServer ? LONGEST_SERVER_MS : LONGEST_MS)) {
                report({ sign: 'stuck' });
            }
        }, 1000);
        return () => clearInterval(interval);
    }, [waiting, viaServer, clock, player.selected, attempt, report]);

    const checking = trouble !== null && trouble.kind === null ? trouble : null;
    useEffect(() => {
        if (checking === null) return;

        let active = true;
        unload();
        const { player, serverUrl, peers } = live.current;
        const stream = player.selected?.stream;
        diagnose({
            cause: checking.cause,
            url: stream?.url ?? null,
            torrent: typeof stream?.infoHash === 'string' || stream?.url?.startsWith('magnet:') === true,
            externalUrl: typeof stream?.externalUrl === 'string',
            serverUrl,
            addonUrl: player.selected?.streamRequest?.base ?? null,
            started: checking.started,
            peers,
        }).then((kind) => {
            if (active) setTrouble((trouble) => trouble === checking ? { ...checking, kind } : trouble);
        });
        return () => {
            active = false;
        };
    }, [checking, unload]);

    const retry = useCallback(() => {
        // Asks the streaming server once more as well, it may have been started in the meantime.
        core.transport.dispatch({ action: 'StreamingServer', args: { action: 'Reload' } });
        moved.current = null;
        clear();
        setAttempt((attempt) => attempt + 1);
    }, [core, clear]);

    const kind = trouble?.kind ?? null;
    const addonName = player.addon?.manifest?.name ?? null;
    const text = useMemo(() => kind !== null ? getText(kind, trouble?.started === true, addonName) : null, [kind, trouble?.started, addonName]);

    const next = result.next;
    const move = useCallback(() => {
        if (next === null || text === null || !next.stream.deepLinks) return;
        next.remember();
        moved.current = { label: next.label, short: text.short, started: loaded.current.start > 0 || trouble?.started === true };
        tried.current.moves++;
        clear();
        const path = toPath(next.stream.deepLinks.player);
        if (mini) playMini(path);
        else navigate(path, { replace: true });
    }, [next, text, trouble?.started, clear, navigate, mini]);

    const canFind = path !== null && metaId !== null && stream !== null;
    const canMove = kind !== null && !NEVER_MOVE.includes(kind) && canFind && tried.current.moves < MAX_MOVES;
    useEffect(() => {
        if (canMove && result.ready && next !== null) move();
    }, [canMove, result.ready, next, move]);

    // Back online: go on where it stopped.
    useEffect(() => {
        if (online && kind === 'offline') retry();
    }, [online, kind, retry]);

    const playing = state.stream !== null && state.loaded === true && state.buffering === false;
    useEffect(() => {
        if (!playing || moved.current === null || isTooShort()) return;
        toast.show({
            type: 'info',
            title: `Now playing ${moved.current.label}`,
            message: moved.current.started ? `${moved.current.short} You're at the same spot.` : moved.current.short,
            timeout: NOTICE_MS,
        });
        moved.current = null;
    }, [playing, player.selected, isTooShort, toast]);

    const isTried = useCallback((stream: Stream) => getKeys(stream).some((key) => tried.current.keys.has(key)), []);
    const finder = useMemo(() => kind !== null && canFind && !NEVER_MOVE.includes(kind) ? {
        type: path.type,
        id: metaId,
        videoId: path.id,
        kind,
        failed: stream,
        isTried,
        onResult: setResult,
    } : null, [kind, canFind, path, metaId, stream, isTried]);

    // Said while loading, so nobody looks at a bare spinner.
    const note = trouble !== null ? `${text?.short ?? 'The video doesn\'t load. Checking why.'} ${canMove ? 'Looking for another source.' : ''}`.trim() :
        moved.current !== null && waiting ? `${moved.current.short} Trying ${moved.current.label}.` :
            slow ? 'This is taking longer than usual.' : null;

    return {
        // The full message only comes up when there is nothing left to try by itself.
        failure: trouble !== null && text !== null && kind !== null && !(canMove && (!result.ready || next !== null)) ? {
            kind,
            title: text.title,
            text: text.text,
            moves: tried.current.moves,
            silent: result.silent,
            next: next?.label ?? null,
            // Still looking, so a button for the next source may turn up.
            looking: finder !== null && !result.ready,
        } : null,
        busy: trouble !== null,
        note,
        slow: slow && trouble === null,
        finder,
        attempt,
        unavailable,
        report,
        retry,
        move,
        clear,
        getStart,
        isTooShort,
    };
};

export default useRescue;
