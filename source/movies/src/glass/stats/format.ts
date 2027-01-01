// "45 minutes", "5 h 40 min", "214 hours"
export const formatTime = (minutes: number): string => {
    const whole = Math.round(minutes);
    if (whole < 60) return `${whole} ${whole === 1 ? 'minute' : 'minutes'}`;
    if (whole < 600) return whole % 60 === 0 ? `${whole / 60} ${whole === 60 ? 'hour' : 'hours'}` : `${Math.floor(whole / 60)} h ${whole % 60} min`;
    return `${Math.round(whole / 60).toLocaleString()} hours`;
};

export const formatDay = (day: string): string => {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
};

export const plural = (count: number, one: string, many: string) => count === 1 ? one : many;

export const listNames = (names: string[], most = 3) => {
    const shown = names.slice(0, most);
    const rest = names.length - shown.length;
    return rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown.join('');
};
