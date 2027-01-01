// Copyright (C) 2017-2023 Smart code 203358507

if (typeof process.env.SENTRY_DSN === 'string') {
    const Sentry = require('@sentry/browser');
    Sentry.init({ dsn: process.env.SENTRY_DSN });
}

const Bowser = require('bowser');
const browser = Bowser.parse(window.navigator?.userAgent || '');
if (browser?.platform?.type === 'desktop') {
    document.querySelector('meta[name="viewport"]')?.setAttribute('content', '');
}

const React = require('react');
const ReactDOM = require('react-dom/client');
const { HashRouter } = require('react-router-dom');
const i18n = require('i18next');
const { initReactI18next } = require('react-i18next');
const english = require('stremio-translations/en-US.json');
const { default: words } = require('./glass/words');
const App = require('./App');
const { default: WebUpdateScreen } = require('./App/WebUpdateScreen');
const { CoreProvider } = require('./core');
const { FileDropProvider, PlatformProvider } = require('./common');
const { WindowFocusedProvider } = require('./common/useRouteFocused');
const { name: os } = require('./common/Platform/device');
const { default: Broken } = require('./glass/Broken');
const { default: resumeNight } = require('./glass/night/resume');
const { default: startDragScroll } = require('./glass/dragScroll');
const { default: onPhone } = require('./glass/phone/here');

// Only English comes with the app. Any other language is fetched when it is chosen:
// all of them together were two thirds of the script that has to load before the first screen.
const languageLoader = {
    type: 'backend',
    init: () => undefined,
    read: (language, _namespace, callback) => {
        import(/* webpackInclude: /[\\/][a-z]{2}-[A-Z]{2}\.json$/, webpackChunkName: "language-[request]" */ `stremio-translations/${language}.json`)
            .then((module) => callback(null, module.default))
            .catch((error) => callback(error, null));
    }
};

i18n
    .use(languageLoader)
    .use(initReactI18next)
    .init({
        resources: { 'en-US': { translation: { ...english, ...words } } },
        partialBundledLanguages: true,
        load: 'currentOnly',
        lng: 'en-US',
        fallbackLng: 'en-US',
        interpolation: {
            escapeValue: false
        },
        react: {
            useSuspense: false
        }
    });

resumeNight();
startDragScroll();
// A friend's invitation to watch together comes into the Movies window, not into a browser tab.
if (globalThis.chrome?.webview) import('stremio/glass/link/invites').then((module) => module.default());
// The same app on a phone at home, and the PC's side of it.
if (onPhone) import('stremio/glass/phone/phone').then((module) => module.default());
else if (globalThis.chrome?.webview) import('stremio/glass/phone/pc').then((module) => module.default());

const appInfo = {
    appVersion: process.env.VERSION,
    shellVersion: null,
    platform: globalThis.chrome?.webview ? 'desktop' : 'web',
    os,
    notificationTemplates: ['prompt', 'spotlight-intro']
};

const root = ReactDOM.createRoot(document.getElementById('app'));
root.render(
    <React.StrictMode>
        <PlatformProvider>
            <CoreProvider appInfo={appInfo}>
                <FileDropProvider>
                    <HashRouter>
                        <WindowFocusedProvider>
                            <WebUpdateScreen />
                            <Broken><App /></Broken>
                        </WindowFocusedProvider>
                    </HashRouter>
                </FileDropProvider>
            </CoreProvider>
        </PlatformProvider>
    </React.StrictMode>
);
