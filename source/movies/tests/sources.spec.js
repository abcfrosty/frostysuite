const fs = require('fs');
const path = require('path');
const ts = require('typescript');

// The sources are plain functions in TypeScript and jest has no transform for that here.
// Compiled with the settings of the app: it is built for old browsers, where a loop over a Set silently does nothing.
const { config } = ts.readConfigFile(path.resolve(__dirname, '../tsconfig.json'), ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent({ ...config, files: [], include: [] }, ts.sys, path.resolve(__dirname, '..'));
const modules = new Map();
const load = (file) => {
    if (!modules.has(file)) {
        const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
            fileName: file,
            compilerOptions: { ...options, module: ts.ModuleKind.CommonJS },
        });
        const exports = {};
        modules.set(file, exports);
        new Function('require', 'exports', outputText)((name) => load(`${path.resolve(path.dirname(file), name)}.ts`), exports);
    }
    return modules.get(file);
};

const folder = path.resolve(__dirname, '../src/glass/sources');
const { default: parseStream } = load(path.join(folder, 'parse.ts'));
const { default: organizeSources } = load(path.join(folder, 'organize.ts'));
const { default: keepOrder } = load(path.join(folder, 'keepOrder.ts'));
const { default: getPlayOrder, toLastSource } = load(path.join(folder, 'playOrder.ts'));
const { getChips, getDetailLabel } = load(path.join(folder, 'describe.ts'));

const GB = 1024 ** 3;
const RULES = {
    streamQuality: 'best',
    streamMaxGb: null,
    streamLanguage: null,
    streamHideJunk: true,
    streamHideDuplicates: true,
    streamPreferCached: true,
};

const COMET_SYNC = {
    name: '[TB 🔄] Comet Sync',
    description: 'Sync debrid account library now.\nSelect this stream, then retry this title in a few seconds.',
    url: 'http://addon.test/sync',
};
const COMET_DOTS = {
    name: '[TB⚡] Comet 2160p',
    description: '📄 Harry.Potter.S01E02.The.Sorting.Hat.2160p.AMZN.WEB-DL.DDP5.1.Atmos.DV.HDR10Plus.H.265-Kitsune.mkv\n🎥 hevc • DV • HDR10+ | 🔊 Atmos • Dolby Digital Plus • 5.1\n⭐ WEB-DL | 🏷️ Kitsune\n👤 0 💾 6.9 GB 🔎 DebridAccount|torbox',
    url: 'http://addon.test/1',
};
const COMET_SPACES = {
    name: '[TB⚡] Comet 2160p',
    description: '📄 Harry Potter S01E02 The Sorting Hat 2160p AMZN WEB-DL DDP5 1 Atmos DV HDR10Plus H 265-Kitsune.mkv\n🎥 hevc • DV • HDR10+ | 🔊 Atmos • Dolby Digital Plus • 5.1\n⭐ WEB-DL | 🏷️ Kitsune\n👤 88 💾 6.9 GB 🔎 TheRARBG',
    url: 'http://addon.test/2',
};
const COMET_FLUX = {
    name: '[TB⚡] Comet 2160p',
    description: '📄 Harry.Potter.S01E02.2160p.HMAX.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-FLUX.mkv\n🎥 hevc • DV • HDR | 🔊 Atmos • Dolby Digital Plus • 5.1\n⭐ WEB-DL | 🏷️ FLUX\n👤 0 💾 4.2 GB 🔎 DebridAccount|torbox',
    url: 'http://addon.test/3',
};

const addon = (name) => ({ transportUrl: `http://${name}.test/manifest.json`, manifest: { name } });
const group = (name, streams) => ({ addon: addon(name), name, streams });
const organize = (streams, rules = {}) => organizeSources([group('one', streams)], { ...RULES, ...rules });
const names = (sources) => sources.map(({ stream }) => stream.name);

describe('parseStream', () => {
    test('Comet', () => {
        expect(parseStream(COMET_DOTS)).toMatchObject({
            kind: 'video',
            resolution: 2160,
            hdr: ['Dolby Vision', 'HDR10+'],
            codec: 'HEVC',
            audio: ['Atmos', 'DD+'],
            channels: '5.1',
            seeders: 0,
            source: 'WEB-DL',
            group: 'Kitsune',
            tracker: 'DebridAccount|torbox',
            cached: true,
            junk: null,
        });
        expect(parseStream(COMET_DOTS).size).toBeCloseTo(6.9 * GB, -3);
        expect(parseStream(COMET_FLUX)).toMatchObject({ group: 'FLUX', hdr: ['Dolby Vision'], source: 'WEB-DL' });
    });

    test('release name with spaces', () => {
        const { release, ...facts } = parseStream({ name: '', description: 'Harry Potter S01E02 The Sorting Hat 2160p AMZN WEB-DL DDP5 1 Atmos DV HDR10Plus H 265-Kitsune.mkv' });
        expect(release).toContain('Sorting Hat');
        expect(facts).toMatchObject({ resolution: 2160, channels: '5.1', codec: 'HEVC', group: 'Kitsune', hdr: ['Dolby Vision', 'HDR10+'] });
    });

    test('Torrentio, peer to peer', () => {
        expect(parseStream({
            name: 'Torrentio\n1080p',
            description: 'The.Show.S01.1080p.BluRay.x265-RARBG\nThe.Show.S01E03.1080p.BluRay.x265-RARBG.mp4\n👤 245 💾 1.62 GB ⚙️ ThePirateBay\n🇬🇧 / 🇮🇹',
            infoHash: 'a'.repeat(40),
            fileIdx: 2,
        })).toMatchObject({
            kind: 'video',
            release: 'The.Show.S01E03.1080p.BluRay.x265-RARBG.mp4',
            resolution: 1080,
            codec: 'HEVC',
            source: 'BluRay',
            seeders: 245,
            group: 'RARBG',
            tracker: 'ThePirateBay',
            languages: ['en', 'it'],
            cached: null,
            torrent: true,
        });
    });

    test('Torrentio, cached and not cached', () => {
        const description = 'Movie.2019.REMUX.2160p.TrueHD.7.1.Atmos-GRP\n👤 12 💾 61,3 GB ⚙️ RARBG';
        expect(parseStream({ name: '[RD+] Torrentio\n4k DV | HDR10+', description, url: 'x' })).toMatchObject({ cached: true, resolution: 2160, source: 'Remux', channels: '7.1', audio: ['Atmos', 'TrueHD'], hdr: ['Dolby Vision', 'HDR10+'] });
        expect(parseStream({ name: '[RD download] Torrentio\n4k', description, url: 'x' }).cached).toBe(false);
        expect(parseStream({ name: '[RD+] Torrentio\n4k', description, url: 'x' }).size).toBeCloseTo(61.3 * GB, -3);
    });

    test('MediaFusion', () => {
        expect(parseStream({
            name: 'MediaFusion | ElfHosted TRB 1080P ⚡️',
            description: '📂 Some Movie 2023 1080p WEBRip DDP5.1 x264-GRP\n📺 HDR10 | 🎞️ AVC | 🎵 DD+\n💾 2.3 GB 👤 1,204\n🌐 English + Hindi\n🔗 TorrentGalaxy',
            url: 'x',
        })).toMatchObject({ resolution: 1080, cached: true, seeders: 1204, languages: ['en', 'hi'], tracker: 'TorrentGalaxy', codec: 'H.264', audio: ['DD+'], hdr: ['HDR10'] });
        expect(parseStream({ name: 'MediaFusion TRB 720P ⏳', description: '💾 900 MB', url: 'x' })).toMatchObject({ cached: false, size: 900 * 1024 ** 2 });
    });

    test('AIOStreams with hints instead of text', () => {
        expect(parseStream({
            name: '[TB⚡] AIOStreams 4K',
            description: '🎥 BluRay REMUX 🎞️ HEVC\n📺 DV | HDR10 🎧 Atmos | TrueHD 🔊 7.1\n📦 54.2 GB 🏷️ FraMeSToR 🔍 Knaben\n🌎 🇬🇧 | 🇩🇪',
            url: 'x',
            behaviorHints: { filename: 'Film.2021.UHD.BluRay.2160p.REMUX-FraMeSToR.mkv', videoSize: 58200000000 },
        })).toMatchObject({ size: 58200000000, source: 'Remux', group: 'FraMeSToR', tracker: 'Knaben', languages: ['en', 'de'], channels: '7.1', resolution: 2160 });
    });

    test('UHD disc encoded at 1080p is 1080p', () => {
        expect(parseStream({ name: '', description: 'Film.2017.UHD.BluRay.1080p.DDP.7.1.x265-GRP.mkv' })).toMatchObject({ resolution: 1080, channels: '7.1' });
    });

    test('words in a title are not facts', () => {
        expect(parseStream({ name: '', description: 'The.French.Dispatch.2021.1080p.WEB-DL.DD5.1.H.264-GRP.mkv' })).toMatchObject({ languages: [], audio: ['DD'], junk: null });
        expect(parseStream({ name: '', description: 'CAM.2018.1080p.WEBRip.x264-GRP.mkv' }).junk).toBe(null);
        expect(parseStream({ name: '', description: '2001.A.Space.Odyssey.1968.720p.BluRay.x264-GRP.mkv' }).resolution).toBe(720);
        expect(parseStream({ name: '', description: 'Show.S01E01.720p.HDTV.x264-GRP.ts' }).junk).toBe(null);
    });

    test('recordings from a cinema', () => {
        expect(parseStream({ name: '', description: 'New.Film.2026.1080p.HDCAM.x264-GRP.mkv' }).junk).toBe('Cam recording');
        expect(parseStream({ name: '', description: 'New.Film.2026.1080p.TS.x264-GRP.mkv' }).junk).toBe('Telesync');
    });

    test('languages and dubs', () => {
        expect(parseStream({ name: '', description: 'Film.2020.iTA.ENG.1080p.BluRay.x264-GRP.mkv' }).languages).toEqual(['en']);
        expect(parseStream({ name: '', description: 'Film.2020.ITA.ENG.MULTi.1080p.BluRay.x264-GRP.mkv' })).toMatchObject({ languages: ['it', 'en'], multiAudio: true });
        expect(parseStream({ name: '', description: 'Film.2020.1080p.Multi-Subs.WEB-DL.x264-GRP.mkv' }).multiAudio).toBe(false);
    });

    test('anime names', () => {
        expect(parseStream({ name: 'x', description: '[SubsPlease] Frieren - 12 (1080p) [0A1B2C3D].mkv' })).toMatchObject({ group: 'SubsPlease', resolution: 1080 });
    });

    test('bit rate is not a size', () => {
        expect(parseStream({ name: 'Server', description: '1080p at 25 MB/s' }).size).toBe(null);
    });

    test('streams with hardly any text stay videos', () => {
        [{ name: 'Server 1' }, { name: '', description: '' }, {}, { name: null, description: null }, { name: 'HD', description: 'Main feed' }].forEach((stream) => {
            expect(parseStream({ ...stream, url: 'x' })).toMatchObject({ kind: 'video', size: null, seeders: null, cached: null, releaseKey: null });
        });
    });

    test('entries that are not videos', () => {
        [
            COMET_SYNC,
            { name: '[❌] Torrentio', description: 'Invalid API key' },
            { name: 'MediaFusion', description: '⚠️ Rate limit reached, try again later' },
            { name: 'Add-on', description: 'No streams found' },
            { name: 'Configure Add-on', description: '', externalUrl: 'https://addon.test/configure' },
        ].forEach((stream) => {
            expect(parseStream({ url: stream.externalUrl ? undefined : 'x', ...stream }).kind).toBe('action');
        });
        expect(parseStream({ name: 'Error 2160p', description: 'Fatal.Error.2020.2160p.WEB-DL-GRP.mkv', url: 'x' }).kind).toBe('video');
    });

    test('links to a website', () => {
        expect(parseStream({ name: 'Amazon Video', description: 'Rent, Buy', externalUrl: 'https://shop.test' }).kind).toBe('link');
    });

    test('a stream is read once', () => {
        expect(parseStream(COMET_DOTS)).toBe(parseStream(COMET_DOTS));
    });
});

describe('organizeSources', () => {
    test('the list from the screenshot', () => {
        const { ranked, actions, hidden } = organize([COMET_SYNC, COMET_DOTS, COMET_SPACES, COMET_FLUX]);
        expect(actions.map(({ stream }) => stream)).toEqual([COMET_SYNC]);
        expect(hidden).toEqual([]);
        expect(ranked).toHaveLength(2);
        expect(ranked[0].stream).toBe(COMET_SPACES);
        expect(ranked[0].alternatives.map(({ stream }) => stream)).toEqual([COMET_DOTS]);
        expect(ranked[1].stream).toBe(COMET_FLUX);
        expect(getChips(ranked[0])).toEqual(['4K', 'Dolby Vision', 'Atmos', '6.9 GB', 'Instant']);
        expect(getDetailLabel(ranked[1])).toBe('Dolby Vision · Atmos 5.1 · WEB-DL · HEVC · FLUX');
    });

    test('nothing gets lost, whatever the rules', () => {
        const streams = [COMET_SYNC, COMET_DOTS, COMET_SPACES, COMET_FLUX, { name: 'cam', description: 'Film.2026.HDCAM.1080p-GRP.mkv' }, { name: 'Server' }];
        [{}, { streamMaxGb: 5 }, { streamHideDuplicates: false }, { streamHideJunk: false }].forEach((rules) => {
            const { ranked, hidden, actions, byAddon } = organize(streams, rules);
            const listed = ranked.flatMap((source) => [source, ...source.alternatives]);
            expect(new Set([...listed, ...hidden, ...actions].map(({ id }) => id)).size).toBe(streams.length);
            expect(byAddon.flatMap(({ sources }) => sources)).toHaveLength(streams.length - hidden.length - actions.length);
        });
    });

    test('duplicates across add-ons by hash, never across sizes', () => {
        const infoHash = 'B'.repeat(40);
        const { ranked } = organizeSources([
            group('one', [{ name: 'a', description: '1080p', infoHash, fileIdx: 1 }]),
            group('two', [{ name: 'b', description: '1080p 👤 5', infoHash: infoHash.toLowerCase(), fileIdx: 1 }, { name: 'c', description: '1080p', infoHash, fileIdx: 2 }]),
        ], RULES);
        expect(ranked).toHaveLength(2);
        expect(ranked[0].alternatives).toHaveLength(1);

        const release = 'Film.2020.1080p.BluRay.x264-GRP.mkv';
        expect(organize([{ name: 'a', description: `${release}\n💾 8 GB` }, { name: 'b', description: `${release}\n💾 2 GB` }]).ranked).toHaveLength(2);
        expect(organize([{ name: 'Server' }, { name: 'Server' }]).ranked).toHaveLength(2);
    });

    test('order: cached, quality, last used, size, seeders', () => {
        const make = (name, description, extra) => ({ name, description, url: name, ...extra });
        expect(names(organize([
            make('[RD download] 4K', '2160p 💾 20 GB'),
            make('[RD+] 1080 few', '1080p 💾 8 GB 👤 1'),
            make('[RD+] 1080 many', '1080p 💾 8 GB 👤 900'),
            make('[RD+] 1080 tiny', '1080p 💾 90 MB 👤 9000'),
            make('[RD+] 1080 used', '1080p 💾 8 GB', { lastUsed: true, behaviorHints: { bingeGroup: 'g' } }),
            make('[RD+] 1080 same group', '1080p 💾 8 GB', { behaviorHints: { bingeGroup: 'g' } }),
            make('[RD+] 720', '720p 💾 2 GB'),
        ]).ranked)).toEqual(['[RD+] 1080 used', '[RD+] 1080 same group', '[RD+] 1080 many', '[RD+] 1080 few', '[RD+] 1080 tiny', '[RD+] 720', '[RD download] 4K']);
    });

    test('rules of the user', () => {
        const streams = ['2160p 💾 20 GB', '1080p 💾 8 GB', '720p 💾 2 GB 🇮🇹'].map((description) => ({ name: description.slice(0, 5).trim(), description, url: 'x' }));
        expect(names(organize(streams, { streamQuality: '1080p' }).ranked)).toEqual(['1080p', '720p', '2160p']);
        expect(names(organize(streams, { streamLanguage: 'ita' }).ranked)[0]).toBe('720p');
        expect(names(organize(streams, { streamLanguage: 'it' }).ranked)[0]).toBe('720p');
        const limited = organize(streams, { streamMaxGb: 10 });
        expect(names(limited.ranked)).toEqual(['1080p', '720p']);
        expect(limited.hidden[0].hiddenBecause).toBe('Over 10 GB');
    });

    test('the last used source is never hidden', () => {
        expect(organize([{ name: 'a', description: '2160p 💾 60 GB', lastUsed: true }], { streamMaxGb: 10 }).hidden).toEqual([]);
    });

    test('streams without facts keep the order of the add-on', () => {
        const streams = Array.from({ length: 30 }, (_, index) => ({ name: `Server ${index}` }));
        expect(names(organize(streams).ranked)).toEqual(streams.map(({ name }) => name));
    });

    test('six hundred streams are organized quickly', () => {
        const streams = Array.from({ length: 600 }, (_, index) => ({ ...COMET_DOTS, description: COMET_DOTS.description.replace('Kitsune', `Group${index}`) }));
        organize(streams.slice(0, 50));
        const start = performance.now();
        expect(organize(streams).ranked).toHaveLength(600);
        expect(performance.now() - start).toBeLessThan(500);
    });
});

describe('while the list is in use', () => {
    const entry = (id, alternatives = [], kind = 'video') => ({ id, parsed: { kind }, alternatives: alternatives.map((id) => entry(id)) });
    const ids = (sources) => sources.map(({ id }) => id);

    test('a stream is parsed again only when its text changed', () => {
        const stream = { ...COMET_DOTS, deepLinks: {}, lastUsed: null };
        const parsed = parseStream(stream);
        expect(parseStream({ ...stream, lastUsed: false, progress: 0.5 })).toBe(parsed);
        expect(parseStream({ ...stream, name: 'Comet', description: '720p' }).resolution).toBe(720);
    });

    test('shown entries keep their place and new ones go below', () => {
        expect(ids(keepOrder(['a', 'b'], [entry('new'), entry('b'), entry('a')]))).toEqual(['a', 'b', 'new']);
    });

    test('an entry that became a copy hands its place to the better one', () => {
        expect(ids(keepOrder(['a', 'b'], [entry('b'), entry('best', ['a'])]))).toEqual(['best', 'b']);
    });

    test('websites stay below videos that arrive later', () => {
        expect(ids(keepOrder(['shop', 'a'], [entry('new'), entry('a'), entry('shop', [], 'link')]))).toEqual(['a', 'new', 'shop']);
    });

    test('entries that are gone leave no gap', () => {
        expect(ids(keepOrder(['a', 'b'], [entry('b')]))).toEqual(['b']);
    });
});

describe('what the play button starts', () => {
    const GROUPED = { behaviorHints: { bingeGroup: 'comet|2160p|KITSUNE' } };
    const release = (episode, group, extra = {}, quality = '2160p') => ({
        name: `[TB⚡] ${quality}`, description: `📄 Show.S01E0${episode}.${quality}.WEB-DL-${group}.mkv\n💾 6.9 GB`, url: `http://addon.test/${Math.random()}`, ...extra,
    });
    const remember = (stream, videoId) => toLastSource(organize([stream]).ranked[0], videoId, '');
    const order = (streams, last, videoId) => getPlayOrder(organize(streams).ranked, last, videoId).map(({ source, reason }) => [source.parsed.group, reason]);

    test('without a memory it is the best match, and all others follow as fallback', () => {
        const streams = [release(1, 'LOW', {}, '720p'), release(1, 'TOP'), release(1, 'MID', {}, '1080p')];
        expect(order(streams, null, 'e1')).toEqual([['TOP', 'best'], ['MID', 'best'], ['LOW', 'best']]);
    });

    test('the source the core flags comes first', () => {
        expect(order([release(1, 'TOP'), release(1, 'USED', { lastUsed: true }, '720p')], null, 'e1')[0]).toEqual(['USED', 'last']);
    });

    test('the same release is found again after its link changed', () => {
        const last = remember(release(1, 'USED', {}, '720p'), 'e1');
        expect(order([release(1, 'TOP'), release(1, 'USED', {}, '720p')], last, 'e1')).toEqual([['USED', 'last'], ['TOP', 'best']]);
    });

    test('a new episode goes on with the same binge group', () => {
        const last = remember(release(1, 'KITSUNE', GROUPED, '1080p'), 'e1');
        expect(order([release(2, 'TOP'), release(2, 'OTHER', GROUPED, '720p')], last, 'e2')[0]).toEqual(['OTHER', 'family']);
    });

    test('without a binge group: same add-on, quality and group', () => {
        const last = remember(release(1, 'SAME', {}, '1080p'), 'e1');
        expect(order([release(2, 'TOP'), release(2, 'SAME'), release(2, 'SAME', {}, '1080p')], last, 'e2')[0]).toEqual(['SAME', 'family']);
        expect(getPlayOrder(organize([release(2, 'SAME'), release(2, 'SAME', {}, '1080p')]).ranked, last, 'e2')[0].source.parsed.resolution).toBe(1080);
    });

    test('a source that is gone falls back to the best match', () => {
        expect(order([release(1, 'TOP')], remember(release(1, 'GONE'), 'e1'), 'e1')).toEqual([['TOP', 'best']]);
    });

    test('copies follow their release, nothing twice, no websites', () => {
        const copy = release(1, 'TOP');
        const streams = [copy, { ...copy }, release(1, 'LOW', {}, '720p'), { name: 'Shop', externalUrl: 'https://shop.test' }];
        expect(order(streams, null, 'e1').map(([group]) => group)).toEqual(['TOP', 'TOP', 'LOW']);
    });
});

describe('the wrong movie', () => {
    const { judge, toWanted } = load(path.join(folder, 'wanted.ts'));
    const movie = (name, releaseInfo) => toWanted({ type: 'movie', name, releaseInfo });
    const TOY = movie('Toy Story', '1995');
    const check = (wanted, verdict, releases) => releases.forEach((release) => expect([release, judge([release], wanted)]).toEqual([release, verdict]));

    test('another part of the series is never offered', () => {
        check(TOY, 'other', [
            'Toy.Story.4.2019 [10Bit SDR] [2160p.BluRay.H265.AC3-AS76-FT] [Dubbed]', 'Toy.Story.2.1999.1080p.BluRay.mkv', 'Toy Story 3 1080p.mkv',
            'Toy.Story.III.2160p.mkv', 'Toy.Story.of.Terror.2013.1080p.mkv', 'Toy.Story.S01E02.1080p.mkv', 'Toy Story Part 3 1080p',
        ]);
        check(movie('The Matrix', '1999'), 'other', ['The.Matrix.Reloaded.2003.2160p.mkv', 'Матрица Перезагрузка 2003 1080p.mkv', 'The.Matrix.Resurrections.2021.mkv']);
        check(movie('Toy Story 4', '2019'), 'other', ['Toy.Story.1995.1080p.mkv', 'Toy.Story.3.1080p.mkv']);
        check(movie('Blade Runner', '1982'), 'other', ['Blade.Runner.2049.2017.2160p.mkv']);
        check(movie('Dune', '2021'), 'other', ['Dune.1984.1080p.mkv', 'Dune.Part.Two.2024.2160p.mkv']);
    });

    test('the right one stays, however it is written', () => {
        check(TOY, null, ['Toy.Story.1995.2160p.UHD.BluRay.mkv', 'Toy Story (1995) 1080p', 'Toy.Story.2160p.BluRay.mkv', 'Toy.Story.1.1995.1080p.mkv', '[site] Toy_Story_1995_3D.mkv', 'Juguetes.1995.1080p.mkv', 'Toy.Story.1995.Remastered.2010.mkv', 'Toy Story 1-4 1995-2019 1080p', 'Toy.Story.5.1.1080p.mkv']);
        check(movie('Toy Story 4', '2019'), null, ['Toy.Story.4.2019.2160p.mkv', 'Toy.Story.4.1080p.mkv']);
        check(movie('1917', '2019'), null, ['1917.2019.2160p.mkv', '1917.1080p.BluRay.mkv', '1917.2020.1080p.mkv']);
        check(movie('2001: A Space Odyssey', '1968'), null, ['2001.A.Space.Odyssey.1968.2160p.mkv', '2001.A.Space.Odyssey.REMASTERED.1080p.mkv']);
        check(movie('Blade Runner 2049', '2017'), null, ['Blade.Runner.2049.2017.mkv', 'Blade.Runner.2049.2160p.mkv']);
        check(movie('Rocky II', '1979'), null, ['Rocky.2.1979.1080p.mkv', 'Rocky.II.1080p.mkv']);
        check(movie('Amélie', '2001'), null, ['Amelie.2001.1080p.mkv', 'Le.Fabuleux.Destin.2001.mkv']);
        check(movie('Toy Story', null), null, ['Toy.Story.1995.mkv']);
    });

    test('a doubt stays in the list, below the sure ones', () => {
        check(TOY, 'unsure', ['Toy.Story.Toons.1080p.mkv', 'movie.mkv']);
        expect(judge(['movie.mkv', 'Toy.Story.1995.1080p'], TOY)).toBe(null);
        expect(judge(['movie.mkv', 'Toy.Story.4.2019.1080p'], TOY)).toBe('other');
        expect(judge([], TOY)).toBe(null);
        const show = toWanted({ type: 'series', name: 'Severance', releaseInfo: '2022-' }, { season: 2, episode: 3 });
        check(show, null, ['Severance.S02E03.1080p.mkv', 'Severance.S02.1080p', 'Severance.S02E01-E05.1080p', 'Severance.S02E01-05.mkv']);
        check(show, 'unsure', ['Severance.S02E04.1080p.mkv', 'Severance.S01E03.mkv']);
    });

    test('it is hidden with the reason, also when it was played by mistake', () => {
        const make = (release, extra) => ({ name: 'Comet 2160p', description: `${release}\n💾 4 GB`, url: release, ...extra });
        const { ranked, hidden } = organizeSources([group('one', [make('Toy.Story.4.2019.2160p.mkv', { lastUsed: true }), make('Toy.Story.1995.1080p.mkv')])], RULES, TOY);
        expect(ranked.map(({ stream }) => stream.url)).toEqual(['Toy.Story.1995.1080p.mkv']);
        expect(hidden[0].hiddenBecause).toBe('Another movie');
    });

    test('a torrent that many share goes before a sharper one that nobody does', () => {
        const torrent = (release, people, gb) => ({ name: release, description: `${release}\n${people === null ? '' : `👤 ${people} `}💾 ${gb} GB`, infoHash: release });
        expect(names(organizeSources([group('one', [
            torrent('Toy.Story.1995.2160p.A.mkv', null, 70), torrent('Toy.Story.1995.2160p.B.mkv', 3, 20), torrent('Toy.Story.1995.1080p.C.mkv', 300, 4), torrent('Toy.Story.1995.2160p.D.mkv', 0, 9), torrent('Toy.Story.1995.2160p.E.mkv', 60, 12),
        ])], RULES, TOY).ranked).map((name) => name.slice(-5, -4))).toEqual(['E', 'C', 'B', 'A', 'D']);
    });
});
