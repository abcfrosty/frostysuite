import { useCallback, useMemo, useState } from 'react';
import useGlassPrefs from '../prefs';
import { formatResolution } from './describe';
import { scoreQualityRule } from './organize';
import type { Source } from './organize';
import useSteadyOrder from './useSteadyOrder';
import type { Sources } from './useSources';

type View = 'ranked' | 'addon';

type SourceSection = { key: string, name: string | null, sources: Source[] };

const STORAGE_KEY = 'glass-sources-view';
const OTHER = 'other';

const readView = (): View => localStorage.getItem(STORAGE_KEY) === 'addon' ? 'addon' : 'ranked';

const getQuality = ({ parsed }: Source) => formatResolution(parsed.resolution) ?? OTHER;

const isFrom = (source: Source, addon: string) => {
    return source.addon.transportUrl === addon || source.alternatives.some((copy) => copy.addon.transportUrl === addon);
};

const useSourceView = (sources: Sources, resetKey: string) => {
    const [view, setStoredView] = useState(readView);
    const [quality, setQuality] = useState<string | null>(null);
    const [addon, setAddon] = useState<string | null>(null);
    const [{ streamQuality }] = useGlassPrefs();
    const steady = useSteadyOrder(sources.ranked, resetKey);

    const setView = useCallback((view: View) => {
        localStorage.setItem(STORAGE_KEY, view);
        setStoredView(view);
    }, []);

    const all = useMemo(() => {
        return view === 'ranked' ? steady.sources : sources.byAddon.flatMap(({ sources }) => sources);
    }, [view, steady.sources, sources.byAddon]);

    const qualities = useMemo(() => {
        const counts = new Map<string, { count: number, resolution: number }>();
        all.forEach((source) => {
            const key = getQuality(source);
            counts.set(key, { count: (counts.get(key)?.count ?? 0) + 1, resolution: source.parsed.resolution ?? 0 });
        });
        return Array.from(counts, ([key, { count, resolution }]) => ({ key, label: key === OTHER ? 'Other' : key, count, resolution }))
            .sort((a, b) => b.resolution - a.resolution);
    }, [all]);

    // A filter that no longer finds anything, for example on the next episode, falls back to everything.
    const activeQuality = quality !== null && qualities.some(({ key }) => key === quality) ? quality : null;
    const activeAddon = addon !== null && sources.addons.some(({ key, count }) => key === addon && count > 0) ? addon : null;

    const sections = useMemo((): SourceSection[] => {
        const matches = (source: Source) => (activeQuality === null || getQuality(source) === activeQuality) && (activeAddon === null || isFrom(source, activeAddon));
        if (view === 'ranked') {
            // One part for each quality, the sharpest or the wanted one first. Inside, the best one leads: what starts at once, then the rest.
            const shown = steady.sources.filter(matches);
            const parts = new Map<string, Source[]>();
            shown.forEach((source) => {
                const key = getQuality(source);
                parts.set(key, [...(parts.get(key) ?? []), source]);
            });
            const order = ([source]: Source[]) => source.parsed.resolution ?? 0;
            return Array.from(parts, ([key, sources]) => ({ key, name: parts.size > 1 ? key === OTHER ? 'Other' : key : null, sources }))
                .sort((a, b) => Number(b.key !== OTHER) - Number(a.key !== OTHER) ||
                    scoreQualityRule(order(b.sources), streamQuality) - scoreQualityRule(order(a.sources), streamQuality) || order(b.sources) - order(a.sources));
        }
        return sources.byAddon
            .map(({ addon, name, sources }) => ({ key: addon.transportUrl, name, sources: sources.filter(matches) }))
            .filter(({ sources }) => sources.length > 0);
    }, [view, steady.sources, sources.byAddon, activeQuality, activeAddon, streamQuality]);

    const ranked = useMemo(() => steady.sources.filter((source) => (activeQuality === null || getQuality(source) === activeQuality) && (activeAddon === null || isFrom(source, activeAddon))), [steady.sources, activeQuality, activeAddon]);

    return {
        view,
        setView,
        qualities,
        quality: activeQuality,
        setQuality,
        addon: activeAddon,
        setAddon,
        count: all.length,
        sections,
        ranked,
        listProps: steady.listProps,
        outdated: view === 'ranked' && steady.outdated,
        release: steady.release,
        filterKey: [resetKey, view, activeQuality, activeAddon].join('|'),
    };
};

type SourceView = ReturnType<typeof useSourceView>;

export type { SourceSection, SourceView, View };
export default useSourceView;
