// Set while night mode is on, in this tab only.
const NIGHT_MARK = 'glass-night';

// After a reload the page has to report back, otherwise the companion ends night mode.
// Costs one look at the storage when it is off.
const resumeNight = () => {
    if (sessionStorage.getItem(NIGHT_MARK) !== null) {
        import('./store').then(({ load }) => load()).catch((error) => console.error('Night mode could not go on', error));
    }
};

export { NIGHT_MARK };
export default resumeNight;
