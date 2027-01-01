import React, { ComponentType, Suspense, lazy } from 'react';
import Safe from '../Safe';

type Loader<P> = () => Promise<{ default: ComponentType<P> }>;

// Loads a part of the player the first time it is shown. A part that can't be loaded or breaks stays away
// instead of taking the video down with it.
const lazyPart = <P extends object>(load: Loader<P>) => {
    const Part = lazy(() => load().catch((error) => {
        console.error('A part of the player could not be loaded', error);
        return { default: (() => null) as ComponentType<P> };
    })) as unknown as ComponentType<P>;

    const LazyPart = (props: P) => <Safe name={'A part of the player'}><Suspense fallback={null}><Part {...props} /></Suspense></Safe>;
    return LazyPart;
};

export default lazyPart;
