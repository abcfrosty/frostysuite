import type { Source } from './organize';

const isPlayable = ({ parsed }: Source) => parsed.kind === 'video';

// Results keep arriving while someone reads the list. What is on screen stays where it is, new entries go below.
// Links to other websites stay below everything that plays here, also when they were there first.
const keepOrder = (shownIds: string[], ranked: Source[]): Source[] => {
    const leads = new Map<string, Source>();
    ranked.forEach((source) => {
        // A shown entry can become the lesser copy of a new one, which then takes its place.
        [source, ...source.alternatives].forEach(({ id }) => leads.set(id, source));
    });
    const kept = new Set(shownIds.map((id) => leads.get(id)).filter((source): source is Source => source !== undefined));
    const ordered = Array.from(kept).concat(ranked.filter((source) => !kept.has(source)));
    return [...ordered.filter(isPlayable), ...ordered.filter((source) => !isPlayable(source))];
};

export default keepOrder;
