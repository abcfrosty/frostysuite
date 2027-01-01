// The one place that says how fast or slow playback may go: the slider, the presets,
// the keyboard and the settings all read it from here.

const SPEED_MIN = 0.1;
const SPEED_MAX = 4;
const SPEED_STEP = 0.05;
const SPEED_KEY_STEP = 0.25;
const MAX_PRESETS = 8;

const round = (speed: number) => Number(speed.toFixed(2));

const clampSpeed = (speed: number) => round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed)));

// Goes to the next quarter in that direction, so 1.1 becomes 1.25 or 1 and never 1.35.
const stepSpeed = (speed: number, direction: 1 | -1) => {
    const quarters = round(speed / SPEED_KEY_STEP);
    const next = direction > 0 ? Math.floor(quarters) + 1 : Math.ceil(quarters) - 1;
    return clampSpeed(next * SPEED_KEY_STEP);
};

const formatSpeed = (speed: number) => `${round(speed)}×`;

const cleanPresets = (presets: unknown) => {
    const speeds = Array.isArray(presets) ? presets.filter((speed) => Number.isFinite(speed)).map(clampSpeed) : [];
    return Array.from(new Set(speeds)).sort((a, b) => a - b).slice(0, MAX_PRESETS);
};

export { SPEED_MIN, SPEED_MAX, SPEED_STEP, MAX_PRESETS, clampSpeed, stepSpeed, formatSpeed, cleanPresets };
