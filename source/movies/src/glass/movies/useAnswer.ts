import { useEffect, useState } from 'react';
import { askedFor, forgetAnswers, watchAnswer, type Answer } from './answer';
import { isNarrowed, NO_FILTERS, type Filters } from './filters';
import { subscribeTmdbKey } from './key';

subscribeTmdbKey(forgetAnswers);

// The last answer stays until enough of the next one is there, so nothing jumps or blinks while typing.
// `chosen` is what was picked next to the text. It can also stand alone.
const useAnswer = (text: string, chosen: Filters = NO_FILTERS) => {
    const [found, setFound] = useState<Answer | null>(null);
    const asks = text.length > 0 || isNarrowed(chosen);
    useEffect(() => {
        if (!asks) {
            setFound(null);
            return;
        }
        return watchAnswer(text, setFound, chosen);
    }, [text, chosen, asks]);
    return { answer: asks ? found : null, loading: asks && (found?.asked !== askedFor(text, chosen) || found.state === 'partly') };
};

export default useAnswer;
