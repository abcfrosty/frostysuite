import React from 'react';
import { createRoot } from 'react-dom/client';
import PhoneLayer from './PhoneLayer';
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

// The login from the PC, locked with the secret from the QR picture. Used once and then gone from here.
const login = async () => {
    const text = sessionStorage.getItem(LOGIN);
    if (text === null) return;
    sessionStorage.removeItem(LOGIN);
    const { login: sealed, secret } = JSON.parse(text);
    const token = unseal(secret, sealed);
    if (token === null || (await profile()).auth !== null) return;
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
    createRoot(place).render(React.createElement(PhoneLayer));

    while (!window.core) await wait(50);
    await keepServer();
    // Another account or a reset of the settings brings the usual address back.
    window.addEventListener('hashchange', () => { keepServer().catch(console.error); });

    // Taken over from the PC, with the moment it was at.
    const at = Number(new URLSearchParams(location.search).get('at'));
    if (location.search !== '') history.replaceState(null, '', `/${location.hash}`);
    if (at > 0 && location.hash.startsWith('#/player/')) playAt(location.hash.slice(1), at);
    await login();
};

export default startPhone;
