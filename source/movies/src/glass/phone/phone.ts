import React from 'react';
import { createRoot } from 'react-dom/client';
import Safe from '../Safe';
import PhoneLayer from './PhoneLayer';
import { carryHome, readHome } from './home';
import playAt from './player';
import { unseal } from './seal';

// The phone's half of "Movies on the phone": the same app, with the PC at home as its streaming server.

const SERVER = `${location.origin}/`;
const LOGIN = 'glass-phone-login';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ctx = (args: object) => window.core!.dispatch({ action: 'Ctx', args } as never);
const profile = async () => ((await window.core!.getState('ctx')) as { profile: Profile }).profile;

const keepServer = async () => {
    const { settings } = await profile();
    if (settings.streamingServerUrl === SERVER) return;
    await ctx({ action: 'UpdateSettings', args: { ...settings, streamingServerUrl: SERVER } });
};

// How far a skip goes, as chosen on the PC. Each choice comes over once, so another one made on the phone stays.
const SKIP = 'glass-phone-skip';
const keepSkip = async () => {
    const { skipMs } = await (await fetch('/login')).json();
    if (!skipMs || localStorage.getItem(SKIP) === String(skipMs)) return;
    const { settings } = await profile();
    if (settings.seekTimeDuration !== skipMs) await ctx({ action: 'UpdateSettings', args: { ...settings, seekTimeDuration: skipMs } });
    localStorage.setItem(SKIP, String(skipMs));
};

// The login from the PC, locked with the secret from the QR picture. Right after scanning it waits here. Later the PC
// still has it, for when the phone forgot: browsers clean up what was not used for a while.
const findLogin = async (home: string | null) => {
    const text = sessionStorage.getItem(LOGIN);
    sessionStorage.removeItem(LOGIN);
    if (text !== null) return JSON.parse(text) as { login: string, secret: string };
    const secret = home?.split('.')[1];
    if (!secret) return null;
    const { login } = await (await fetch('/login')).json();
    return login ? { login, secret } : null;
};

const login = async (home: string | null) => {
    if ((await profile()).auth !== null) {
        sessionStorage.removeItem(LOGIN);
        return;
    }
    const found = await findLogin(home);
    const token = found && unseal(found.secret, found.login);
    if (!token) return;
    await ctx({ action: 'Authenticate', args: { type: 'LoginWithToken', token } });
    for (let i = 0; i < 40; i++) {
        await wait(500);
        if ((await profile()).auth === null) continue;
        await keepServer();
        if (location.hash.startsWith('#/intro')) location.hash = '#/';
        return;
    }
};

const startPhone = async () => {
    const place = document.createElement('div');
    document.body.appendChild(place);
    createRoot(place).render(React.createElement(Safe, { name: 'The layer on the phone' } as never, React.createElement(PhoneLayer)));

    const home = readHome();
    carryHome(home);
    while (!window.core) await wait(50);
    await keepServer();
    // Another account or a reset of the settings brings the usual address back.
    let loggedIn = (await profile()).auth !== null;
    window.addEventListener('hashchange', async () => {
        await keepServer().catch(console.error);
        const before = loggedIn;
        loggedIn = (await profile()).auth !== null;
        // Logged out by hand, or the login is not good any more. Then it must not come back by itself.
        if (before && !loggedIn) fetch('/login', { method: 'DELETE' }).catch(console.error);
    });

    // Taken over from the PC, with the moment it was at.
    const at = Number(new URLSearchParams(location.search).get('at'));
    if (location.search !== '') history.replaceState(history.state, '', `/${location.hash}`);
    if (at > 0 && location.hash.startsWith('#/player/')) playAt(location.hash.slice(1), at);
    await login(home);
    await keepSkip();
};

export default startPhone;
