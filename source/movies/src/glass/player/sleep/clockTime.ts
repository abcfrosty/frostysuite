import { MINUTE } from './store';

const STEP = 15;
const LONGEST = 12 * 60;

const formatter = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

const formatClock = (at: number) => formatter.format(at);

// "1 h 20 min"
const formatLeft = (ms: number) => {
    const minutes = Math.max(1, Math.round(ms / MINUTE));
    const hours = Math.floor(minutes / 60);
    return [hours > 0 ? `${hours} h` : null, minutes % 60 > 0 ? `${minutes % 60} min` : null].filter(Boolean).join(' ');
};

// The next full quarter of an hour up or down from what is left. 0 is off.
const stepMinutes = (left: number, direction: 1 | -1) => {
    const minutes = Math.round(left);
    const next = direction > 0 ? Math.floor(minutes / STEP) * STEP + STEP : Math.ceil(minutes / STEP) * STEP - STEP;
    return Math.min(LONGEST, Math.max(0, next));
};

export { formatClock, formatLeft, stepMinutes };
