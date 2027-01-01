import { useShortcut } from 'stremio/common';
import { useRouteActive } from 'stremio/common/useRouteFocused';

// Only while the film is large. As a small picture it leaves the keys to the screen beside it.
const usePlayerShortcut: typeof useShortcut = (name, listener, enabled = true) => {
    const active = useRouteActive();
    useShortcut(name, listener, active && enabled);
};

export default usePlayerShortcut;
