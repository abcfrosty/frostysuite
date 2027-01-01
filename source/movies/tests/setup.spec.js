// Who is helped with the first setup, and who never sees it.
const { needsSetup, hasComet } = require('./movies.load')()('setup/needed');

const addon = (name, resources, official = false) => ({ transportUrl: `https://example.test/${name}`, manifest: { id: name, name, resources }, flags: { official, protected: official } });
const profile = (addons, more = {}) => ({ auth: null, addons, addonsLocked: false, ...more });
const stremios = [addon('Cinemeta', ['catalog', 'meta'], true), addon('Public Domain Movies', ['stream'], true)];

describe('the first setup', () => {
    it('is for somebody with only what Stremio brings along', () => {
        expect(needsSetup(profile(stremios))).toBe(true);
        expect(needsSetup(profile([...stremios, addon('Captions', ['subtitles'])]))).toBe(true);
    });

    it('never shows with sources of any kind', () => {
        expect(needsSetup(profile([...stremios, addon('Another finder', ['stream'])]))).toBe(false);
        expect(needsSetup(profile([...stremios, addon('Comet | TB', [{ name: 'stream', types: ['movie'] }])]))).toBe(false);
    });

    it('waits while the add-ons of the account are not known', () => {
        expect(needsSetup(null)).toBe(false);
        expect(needsSetup(profile(stremios, { addonsLocked: true }))).toBe(false);
    });

    it('knows Comet by its name', () => {
        expect(hasComet(profile([addon('Comet | TB', ['stream'])]))).toBe(true);
        expect(hasComet(profile([addon('Cometa films', ['stream'])]))).toBe(false);
    });
});

describe('Comet without a key', () => {
    const { getPlainComet } = require('./movies.load')()('setup/needed');
    const comet = (settings) => ({ ...addon('Comet | X', ['stream']), transportUrl: `https://comet.test/${btoa(JSON.stringify(settings))}/manifest.json` });
    const plain = comet({ debridServices: [], enableTorrent: true });
    const full = comet({ debridServices: [{ service: 'torbox', apiKey: 'made-up' }] });

    it('is told apart from one with a key', () => {
        expect(getPlainComet(profile([...stremios, plain]))).toBe(plain);
        expect(getPlainComet(profile([full]))).toBe(null);
        expect(getPlainComet(profile([plain, full]))).toBe(null);
        expect(getPlainComet(profile([addon('Comet', ['stream'])]))).toBe(null);
        expect(getPlainComet(profile(stremios))).toBe(null);
    });

    it('is enough to watch', () => expect(needsSetup(profile([...stremios, plain]))).toBe(false));
});
