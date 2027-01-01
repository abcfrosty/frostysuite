import { useEffect, useMemo, useState } from 'react';
import useModelState from 'stremio/common/useModelState';
import useGlassPrefs from '../prefs';
import type { GlassPrefs } from '../prefs';
import organizeSources from './organize';
import type { OrganizedSources, SourceGroup } from './organize';
import { isParsed } from './parse';
import type { Wanted } from './wanted';
import readStreams, { getUnread } from './readStreams';

type AddonStatus = {
    key: string,
    name: string,
    loading: boolean,
    count: number,
};

type Sources = OrganizedSources & {
    addons: AddonStatus[],
    loadingCount: number,
    // Everything the add-ons sent, whether it is shown, merged, hidden or an action.
    total: number,
};

type Titles = { titles: { transportUrl: string, title: string }[] };

const mapTitles = (ctx: Ctx): Titles => ({
    titles: ctx.contentSettings
        .filter(({ group, title }) => group === 'Streams' && typeof title === 'string' && title.length > 0)
        .map(({ addon, title }) => ({ transportUrl: addon.transportUrl, title: title as string })),
});

const build = (streams: MetaDetails['streams'], titles: Titles['titles'], prefs: GlassPrefs, wanted: Wanted | null, reading: boolean): Sources => {
    const groups: SourceGroup[] = [];
    const addons = streams.map(({ addon, content }) => {
        const name = titles.find(({ transportUrl }) => transportUrl === addon.transportUrl)?.title ?? addon.manifest.name;
        // An add-on whose streams are not all read yet counts as still loading.
        const loading = content.type === 'Loading' || (reading && content.type === 'Ready' && !content.content.every(isParsed));
        const ready = content.type === 'Ready' && !loading ? content.content : [];
        if (ready.length > 0) {
            groups.push({ addon, name, streams: ready });
        }
        return { key: addon.transportUrl, name, loading, count: ready.length };
    });

    return {
        ...organizeSources(groups, prefs, wanted),
        addons,
        loadingCount: addons.filter(({ loading }) => loading).length,
        total: addons.reduce((sum, { count }) => sum + count, 0),
    };
};

// The main button and the list ask for the same streams, so the result is kept with them.
const results = new WeakMap<MetaDetails['streams'], { titles: Titles['titles'], prefs: GlassPrefs, wanted: string, sources: Sources }>();

const useSources = (streams: MetaDetails['streams'], title: Wanted | null = null): Sources => {
    const [prefs] = useGlassPrefs();
    const { titles } = useModelState({ model: 'ctx', action: null, map: mapTitles }) as Titles;

    // Made anew on every draw by who asks, so its words decide whether it is another one.
    const wanted = JSON.stringify(title);
    const [readTo, setRead] = useState<MetaDetails['streams'] | null>(null);
    const unread = useMemo(() => readTo === streams ? [] : getUnread(streams), [streams, readTo]);

    useEffect(() => unread.length > 0 ? readStreams(unread, () => setRead(streams)) : undefined, [unread, streams]);

    return useMemo(() => {
        if (unread.length > 0) {
            return build(streams, titles, prefs, JSON.parse(wanted), true);
        }
        const known = results.get(streams);
        if (known && known.titles === titles && known.prefs === prefs && known.wanted === wanted) {
            return known.sources;
        }
        const sources = build(streams, titles, prefs, JSON.parse(wanted), false);
        results.set(streams, { titles, prefs, wanted, sources });
        return sources;
    }, [streams, titles, prefs, wanted, unread]);
};

export type { AddonStatus, Sources };
export default useSources;
