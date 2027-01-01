// The way back in for an icon on the home screen. An iPhone gives such an icon cookies and storage of its own, empty at
// first, and only takes along the address of the page it was made from. So there the address carries the word this
// phone is known by and the secret of its login, behind the #, where it is never sent anywhere.

const KEY = 'glass-phone-home';
const PART = /([?&])home=([0-9a-f]{64}\.[0-9a-z]*)&?/;

const withoutHome = (hash: string) => hash.replace(PART, '$1').replace(/[?&]$/, '');

const withHome = (hash: string, home: string) => {
    const plain = withoutHome(hash) || '#/';
    // The address of a film is long and only good for a while. Nobody saves that one.
    if (plain.startsWith('#/player/')) return plain;
    return `${plain}${plain.includes('?') ? '&' : '?'}home=${home}`;
};

const readHome = () => {
    const found = PART.exec(location.hash)?.[2];
    if (found !== undefined) localStorage.setItem(KEY, found);
    return found ?? localStorage.getItem(KEY);
};

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;

// Only in the browser of an iPhone or iPad. Opened from the icon it is not needed, others share the cookies anyway.
const carryHome = (home: string | null) => {
    if (home === null || !isApple() || (navigator as { standalone?: boolean }).standalone === true) {
        if (PART.test(location.hash)) history.replaceState(history.state, '', withoutHome(location.hash) || '#/');
        return;
    }
    (['pushState', 'replaceState'] as const).forEach((name) => {
        const original = history[name].bind(history);
        history[name] = (state, title, url) => {
            const next = new URL(url ?? location.href, location.href);
            next.hash = withHome(next.hash, home);
            original(state, title, next);
        };
    });
    history.replaceState(history.state, '', location.href);
    window.addEventListener('hashchange', () => {
        if (!PART.test(location.hash)) history.replaceState(history.state, '', location.href);
    });
};

export { carryHome, readHome, withHome, withoutHome };
