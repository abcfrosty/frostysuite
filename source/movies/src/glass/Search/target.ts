import type { Answer } from '../movies/answer';
import { toBrowseHref } from '../movies/filters';

// Where a search leads as a whole: a description to Discover with its filters set, a name to the page
// of that person, a title to the results.
export const targetOf = (text: string, answer: Answer | null): string => {
    if (answer?.text === text && !answer.exact) {
        if (answer.person?.exact) return `/discover?${new URLSearchParams({ who: `${answer.person.id ?? ''}~${answer.person.name}` })}`;
        if (answer.described) return toBrowseHref(answer.described.filters).slice(1);
    }
    return `/search?search=${encodeURIComponent(text)}`;
};
