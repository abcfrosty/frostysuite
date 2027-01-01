import { useEffect, useMemo, useState } from 'react';
import { useCore } from 'stremio/core';
import { getPlayOrder, getSourceLabel, useLastSource, useSources } from 'stremio/glass/sources';
import type { Source } from 'stremio/glass/sources';
import { toWanted } from 'stremio/glass/sources/wanted';
import type { Wanted } from 'stremio/glass/sources/wanted';
import { getHost } from './diagnose';
import type { TroubleKind } from './diagnose';

// Add-ons that answer quickly are enough to go on. The slow ones get this long.
const ENOUGH_MS = 2500;
const LONGEST_MS = 12000;

type FinderResult = {
    ready: boolean,
    next: { label: string, stream: Stream, remember: () => void } | null,
    // Add-ons that did not give an answer.
    silent: string[],
};

type Props = {
    type: string,
    id: string,
    videoId: string,
    kind: TroubleKind,
    failed: Stream,
    isTried: (stream: Stream) => boolean,
    onResult: (result: FinderResult) => void,
};

const NO_STREAMS: MetaDetails['streams'] = [];

const useStreams = ({ type, id, videoId }: Pick<Props, 'type' | 'id' | 'videoId'>) => {
    const core = useCore();
    const [streams, setStreams] = useState(NO_STREAMS);
    const [wanted, setWanted] = useState<Wanted | null>(null);
    const [asked, setAsked] = useState(false);

    useEffect(() => {
        let active = true;
        // The title's own page can still be open under the player and uses the same list.
        // If it shows something else, it gets that back afterwards.
        let borrowedFrom: MetaDetails['selected'] | undefined;

        const load = (metaPath: unknown, streamPath: unknown) => core.transport.dispatch({
            action: 'Load',
            args: { model: 'MetaDetails', args: { metaPath, streamPath, guessStream: false } },
        }, 'meta_details');
        const matches = ({ selected }: MetaDetails) => selected?.metaPath?.id === id && selected?.streamPath?.id === videoId;
        const read = async () => {
            const state = await core.transport.getState('meta_details') as MetaDetails;
            if (active && matches(state)) {
                const meta = state.metaItem?.content.type === 'Ready' ? state.metaItem.content.content : null;
                setWanted(toWanted(meta, meta?.videos?.find((video) => video.id === videoId)));
                setStreams(state.streams);
            }
            return state;
        };
        const onState = (models: string[]) => {
            if (models.includes('meta_details')) read();
        };

        core.on('state', onState);
        read().then((state) => {
            if (!active) return;
            setAsked(true);
            if (matches(state)) return;
            borrowedFrom = state.selected;
            load({ resource: 'meta', type, id, extra: [] }, { resource: 'stream', type, id: videoId, extra: [] });
        });

        return () => {
            active = false;
            core.off('state', onState);
            if (borrowedFrom) {
                load(borrowedFrom.metaPath, borrowedFrom.streamPath);
            } else if (borrowedFrom === null) {
                core.transport.dispatch({ action: 'Unload' }, 'meta_details');
            }
        };
    }, [core, type, id, videoId]);

    return { streams, asked, wanted };
};

const needsServer = ({ infoHash, url }: Stream) => typeof infoHash === 'string' || url?.startsWith('magnet:') === true;

const SourceFinder = ({ type, id, videoId, kind, failed, isTried, onResult }: Props) => {
    const { streams, asked, wanted } = useStreams({ type, id, videoId });
    const { ranked, addons, loadingCount } = useSources(streams, wanted);
    const { last, remember } = useLastSource(id);
    const [waited, setWaited] = useState(0);

    useEffect(() => {
        const timeouts = [ENOUGH_MS, LONGEST_MS].map((ms) => setTimeout(() => setWaited(ms), ms));
        return () => timeouts.forEach(clearTimeout);
    }, []);

    const next = useMemo((): Source | null => {
        const order = getPlayOrder(ranked, last, videoId).map(({ source }) => source);
        const noServer = kind === 'server-down' || kind === 'server-refuses';
        const open = order.filter(({ stream }) => typeof stream.deepLinks?.player === 'string' && !stream.externalUrl && !isTried(stream) && !(noServer && needsServer(stream)));
        const codec = order.find(({ stream }) => isTried(stream))?.parsed.codec ?? null;
        const host = getHost(failed.url ?? null);
        // What shares the reason of the failure comes last, it would most likely fail as well.
        const isDoubtful = ({ stream, parsed }: Source) => {
            return (kind === 'format' && codec !== null && parsed.codec === codec) ||
                ((kind === 'silent' || kind === 'addon-silent') && host !== null && getHost(stream.url ?? null) === host);
        };
        return open.find((source) => !isDoubtful(source)) ?? open[0] ?? null;
    }, [ranked, last, videoId, kind, failed, isTried]);

    const finished = asked && streams.length > 0 && loadingCount === 0;
    const silent = useMemo(() => {
        const names = streams
            .filter(({ content }) => content.type === 'Loading' ? waited >= LONGEST_MS : content.type === 'Err' && !/empty/i.test(JSON.stringify(content.content ?? '')))
            .map(({ addon }) => addons.find(({ key }) => key === addon.transportUrl)?.name ?? addon.manifest.name);
        return Array.from(new Set(names));
    }, [streams, addons, waited]);

    const ready = finished || waited >= LONGEST_MS || (next !== null && waited >= ENOUGH_MS);
    useEffect(() => {
        onResult({
            ready,
            next: next !== null ? { label: getSourceLabel(next), stream: next.stream, remember: () => remember(next, videoId) } : null,
            silent,
        });
    }, [ready, next, silent, remember, videoId, onResult]);

    return null;
};

export type { FinderResult };
export default SourceFinder;
