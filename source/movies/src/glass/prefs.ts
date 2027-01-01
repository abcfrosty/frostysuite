import { useCallback, useSyncExternalStore } from 'react';

// Preferences that only this fork knows. Stremio's own settings stay in Stremio's profile.
// Kept in this browser, shared by every screen through useGlassPrefs().

type Quality = 'best' | '2160p' | '1080p' | '720p';
type CaptionEdge = 'none' | 'shadow' | 'outline';
type MiniCorner = `${'top' | 'bottom'} ${'left' | 'right'}`;

// Home: the order of the rows, the ones switched off, and the rows of add-ons switched on.
type HomePrefs = { order: string[], hidden: string[], shown: string[] };

type GlassPrefs = {
    accent: string,
    blur: number,
    refraction: boolean,
    light: boolean,
    spotlight: boolean,
    streamQuality: Quality,
    streamMaxGb: number | null,
    streamLanguage: string | null,
    streamHideJunk: boolean,
    streamHideDuplicates: boolean,
    streamPreferCached: boolean,
    captionFont: string,
    captionEdge: CaptionEdge,
    // The bar with play, the timeline and the volume, in percent.
    barSize: number,
    // Whether the grip for it was used before. Until then it says what it is for.
    barSizeKnown: boolean,
    // Where the small picture of a film sits that goes on beside other screens.
    miniCorner: MiniCorner,
    speedPresets: number[],
    home: HomePrefs,
    // The first setup opens by itself once, and its card on Home can be put away.
    setupSeen: boolean,
    setupHidden: boolean,
};

const DEFAULT_PREFS: GlassPrefs = {
    accent: '#9adcff',
    blur: 22,
    refraction: true,
    light: false,
    spotlight: true,
    streamQuality: 'best',
    streamMaxGb: null,
    streamLanguage: null,
    streamHideJunk: true,
    streamHideDuplicates: true,
    streamPreferCached: true,
    captionFont: 'PlusJakartaSans',
    captionEdge: 'outline',
    barSize: 100,
    barSizeKnown: false,
    miniCorner: 'bottom right',
    speedPresets: [0.75, 1, 1.25, 1.5, 2],
    home: { order: [], hidden: [], shown: [] },
    setupSeen: false,
    setupHidden: false,
};

// Smaller than this and nobody hits a button any more. The largest is whatever fits into the window.
const SMALLEST_BAR = 20;

const STORAGE_KEY = 'glass-prefs';
const listeners = new Set<() => void>();

const read = (): GlassPrefs => {
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        return { ...DEFAULT_PREFS, ...(stored && typeof stored === 'object' ? stored : {}) };
    } catch {
        return DEFAULT_PREFS;
    }
};

let prefs = read();

// The lighter mode for slow PCs: no blur anywhere and no lens. The person's own blur and lens
// choices stay stored, so turning it off brings them back.
const withLight = (prefs: GlassPrefs): GlassPrefs => prefs.light ? { ...prefs, blur: 0, refraction: false } : prefs;

let current = withLight(prefs);

const renderLight = () => {
    const root = document.documentElement;
    root.toggleAttribute('data-glass-light', prefs.light);
    if (!prefs.light || document.getElementById('glass-light')) return;
    const style = document.createElement('style');
    style.id = 'glass-light';
    style.textContent = `
[data-glass-light] { --glass-solid: 0.95; }
[data-glass-light] *, [data-glass-light] *::before, [data-glass-light] *::after {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
}`;
    document.head.appendChild(style);
};

const emit = () => {
    current = withLight(prefs);
    renderLight();
    listeners.forEach((listener) => listener());
};

renderLight();

// What the screens use. The settings page reads getStoredGlassPrefs() to show the stored choices.
const getGlassPrefs = () => current;
const getStoredGlassPrefs = () => prefs;

const setGlassPrefs = (changes: Partial<GlassPrefs>) => {
    prefs = { ...prefs, ...changes };
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (error) {
        console.error('Glass preferences could not be saved', error);
    }
    emit();
};

const subscribeGlassPrefs = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
        prefs = read();
        emit();
    }
});

const useGlassPrefs = (): [GlassPrefs, (changes: Partial<GlassPrefs>) => void] => {
    const value = useSyncExternalStore(subscribeGlassPrefs, getGlassPrefs);
    const update = useCallback((changes: Partial<GlassPrefs>) => setGlassPrefs(changes), []);
    return [value, update];
};

export type { GlassPrefs, HomePrefs, Quality, CaptionEdge };
export { SMALLEST_BAR, DEFAULT_PREFS, getGlassPrefs, getStoredGlassPrefs, setGlassPrefs, subscribeGlassPrefs };
export default useGlassPrefs;
