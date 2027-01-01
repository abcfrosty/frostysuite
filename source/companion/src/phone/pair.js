// The first visit of a phone. What comes after the dot in the address opens the login, and is never sent anywhere.
(() => {
    'use strict';
    const HOME = 'glass-phone-home';
    const byId = (id) => document.getElementById(id);
    const WHY = {
        wrong: 'That code is not right. Look in Movies on your PC again.',
        wait: 'Too many wrong codes. Try again in ten minutes.',
        old: 'That code is used up. Press Phone in Movies on your PC for a new one.',
    };
    const status = (text) => { byId('status').textContent = text; byId('status').hidden = text === ''; };
    const ask = (text) => {
        status('');
        if (text) byId('door-text').textContent = text;
        byId('door').hidden = false;
    };
    const name = () => {
        const agent = navigator.userAgent;
        return /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? /Mobile/.test(agent) ? 'Android phone' : 'Android tablet' : 'Browser';
    };
    // The app reads both: the login now, the way back in for the icon on the home screen.
    const enter = ({ login, word }, secret) => {
        if (login && secret) sessionStorage.setItem('glass-phone-login', JSON.stringify({ login, secret }));
        localStorage.setItem(HOME, `${word}.${secret}`);
        location.replace('/');
    };
    // Was let in before, but the cookie is not here.
    const comeBack = async (word, secret) => {
        status('Connecting…');
        try {
            const response = await fetch('/back', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ word }) });
            if (response.ok) return enter(await response.json(), secret);
            localStorage.removeItem(HOME);
            ask('This phone was removed. Scan the picture in Movies on your PC again.');
        } catch {
            ask('The PC did not answer. Is it on, and the phone in the same Wi-Fi?');
        }
    };
    const connect = async (code, secret) => {
        byId('door').hidden = true;
        status('Connecting…');
        try {
            const response = await fetch('/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: name() }) });
            // An old picture is no reason to keep out a phone that is known.
            if (!response.ok) return home ? comeBack(...home.split('.')) : ask(WHY[await response.text()] || WHY.wrong);
            enter(await response.json(), secret);
        } catch {
            ask('The PC did not answer. Is the phone in the same Wi-Fi?');
        }
    };
    const [code, secret = ''] = location.hash.slice(1).split('.');
    const home = /[?&]home=([0-9a-f]{64}\.[0-9a-z]*)/.exec(location.hash)?.[1] || localStorage.getItem(HOME);
    byId('door').onsubmit = (event) => {
        event.preventDefault();
        const typed = byId('code').value.trim();
        if (typed) connect(typed, '');
    };
    history.replaceState(null, '', '/');
    // Anything else there is the screen of the app that was open when this phone was removed.
    if (/^[0-9a-z-]{12,20}$/.test(code)) connect(code, secret); else if (home) comeBack(...home.split('.')); else ask('');
})();
