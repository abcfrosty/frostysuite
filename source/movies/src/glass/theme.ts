import { getGlassPrefs, subscribeGlassPrefs } from './prefs';

const STYLESHEET_ID = 'glass-theme';

// Dark text on light accents, light text on dark ones.
const inkFor = (hex: string) => {
    const value = parseInt(hex.slice(1), 16);
    const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255];
    return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#0a0b0d' : '#ffffff';
};

const render = () => {
    const { accent, blur } = getGlassPrefs();
    return `
:root {
    --background-color-primary: #08090b;
    --background-color-secondary: #0d0f13;
    --foreground-color-primary: rgba(255, 255, 255, 0.94);
    --foreground-color-secondary: rgba(255, 255, 255, 0.62);
    --surface-background-color: rgba(255, 255, 255, 0.07);
    --overlay-background-color: rgba(16, 18, 22, 0.56);
    --modal-background-color: rgba(22, 24, 29, 0.94);
    --modal-backdrop-color: rgba(0, 0, 0, 0.55);
    --drop-shadow-color: rgba(0, 0, 0, 0.45);
    --accent-color: ${accent};
    --accent-background-color: ${accent};
    --accent-foreground-color: ${inkFor(accent)};
    --action-background-color: #f4f5f7;
    --action-foreground-color: #0a0b0d;
    --outer-glow: 0 1.5rem 4rem rgba(0, 0, 0, 0.5);
    --border-radius: 0.875rem;
    --glass-blur: ${blur}px;
    --horizontal-nav-bar-size: 5.5rem;
    --vertical-nav-bar-size: 0rem;
}
@media only screen and (max-width: 640px) {
    :root { --floating-nav-clearance: 6rem; }
}`;
};

const applyGlassTheme = () => {
    let style = document.getElementById(STYLESHEET_ID);
    if (!style) {
        style = document.createElement('style');
        style.id = STYLESHEET_ID;
    }
    style.textContent = render();
    // Last in <head>, so it wins over Stremio's own theme sheet.
    document.head.appendChild(style);
};

subscribeGlassPrefs(applyGlassTheme);

export default applyGlassTheme;
