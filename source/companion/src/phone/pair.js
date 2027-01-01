// The first visit of a phone. What comes after the dot in the address opens the login, and is never sent anywhere.
(() => {
    'use strict';
    const byId = (id) => document.getElementById(id);
    const WHY = {
        wrong: 'That code is not right. Look in Movies on your PC again.',
        wait: 'Too many wrong codes. Try again in ten minutes.',
        old: 'That code is used up. Press "Add a phone" in Movies on your PC for a new one.',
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
    const connect = async (code, secret) => {
        byId('door').hidden = true;
        status('Connecting…');
        try {
            const response = await fetch('/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: name() }) });
            if (!response.ok) return ask(WHY[await response.text()] || WHY.wrong);
            const { login } = await response.json();
            if (login && secret) sessionStorage.setItem('glass-phone-login', JSON.stringify({ login, secret }));
            location.replace('/');
        } catch {
            ask('The PC did not answer. Is the phone in the same Wi-Fi?');
        }
    };
    byId('door').onsubmit = (event) => {
        event.preventDefault();
        const code = byId('code').value.trim();
        if (code) connect(code, '');
    };
    const [code, secret] = location.hash.slice(1).split('.');
    history.replaceState(null, '', '/');
    // Anything else there is the screen of the app that was open when this phone was removed.
    if (/^[0-9a-z-]{12,20}$/.test(code)) connect(code, secret); else ask('');
})();
