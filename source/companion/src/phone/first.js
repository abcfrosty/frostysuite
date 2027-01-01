window.glassPhone = true;
// A phone that is let in already gets the app at once, also when it just scanned a new picture. Only the page knows
// what stands behind the #, so it brings the code to where codes are taken.
(() => {
    const scanned = () => { if (/^#[0-9a-z-]{12,20}(\.|$)/.test(location.hash)) location.replace(`/scan${location.hash}`); };
    scanned();
    addEventListener('hashchange', scanned);
})();
