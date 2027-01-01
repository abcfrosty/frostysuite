// A made-up add-on with a lot in it, to test the app under load: node scripts-glass/test-addon.js
// Install http://127.0.0.1:8094/manifest.json. Nothing in it is a real stream.
const http = require('http');

const PORT = 8094;
const ROWS = 24;
const id = (index) => `tt${String(1000000 + index * 7919).slice(0, 7)}`;
const manifest = {
    id: 'glass.test', version: '1.0.0', name: 'Test add-on', description: 'Made-up titles and sources for testing',
    resources: ['catalog', 'stream'], types: ['movie', 'series'], idPrefixes: ['tt'],
    catalogs: Array.from({ length: ROWS }, (_, row) => ({ type: row % 2 ? 'series' : 'movie', id: `row${row}`, name: `Test row ${row + 1}` })),
};

const QUALITIES = ['2160p', '2160p', '1080p', '1080p', '720p', '480p'];
const HDR = [['DV.HDR10Plus', 'DV • HDR10+'], ['HDR', 'HDR'], ['', 'SDR']];
const SOURCES = ['WEB-DL', 'BluRay.REMUX', 'BluRay', 'WEBRip', 'HDTV'];
const AUDIO = [['DDP5.1.Atmos', 'Atmos • Dolby Digital Plus • 5.1'], ['TrueHD.7.1', 'Dolby TrueHD • 7.1'], ['AAC2.0', 'AAC • 2.0']];
const GROUPS = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO'];

const streams = () => [
    { name: '[TB 🔄] Comet Sync', description: 'Sync debrid account library now.\nSelect this stream, then retry in a few seconds.', url: `http://127.0.0.1:${PORT}/sync.mp4` },
    ...Array.from({ length: 400 }, (_, i) => {
        const [quality, hdr, source, audio, group] = [QUALITIES[i % 6], HDR[i % 3], SOURCES[i % 5], AUDIO[(i >> 1) % 3], GROUPS[(i >> 2) % 5]];
        const parts = ['Test.Title.2026', quality, source, audio[0], hdr[0], 'H.265'].filter(Boolean).join('.');
        const name = i % 7 === 0 ? `${parts.replace(/\./g, ' ')}-${group}` : `${parts}-${group}`;
        const size = (1 + (i * 37 % 300) / 10).toFixed(1);
        return {
            name: `[TB${i % 4 ? '⚡' : '⬇️'}] Comet ${quality}`,
            description: `📄 ${name}.mkv\n🎥 hevc • ${hdr[1]} | 🔊 ${audio[1]}\n⭐ ${source} | 🏷️ ${group}\n👤 ${i * 13 % 240} 💾 ${size} GB 🔎 Test`,
            url: `http://127.0.0.1:${PORT}/video/${i}.mkv`,
            behaviorHints: { bingeGroup: `test|${quality}|${group}`, filename: `${name}.mkv`, videoSize: Math.round(size * 1e9) },
        };
    }),
];

http.createServer((request, response) => {
    const path = decodeURIComponent(request.url);
    const row = path.match(/^\/catalog\/(\w+)\/row(\d+)/);
    const body = path === '/manifest.json' ? manifest
        : row ? { metas: Array.from({ length: 100 }, (_, i) => ({ id: id(row[2] * 100 + i), type: row[1], name: `Test title ${row[2] * 100 + i}`, releaseInfo: '2026', imdbRating: '7.4', poster: `http://127.0.0.1:${PORT}/poster/${row[2] * 100 + i}.svg` })) }
            : path.startsWith('/stream/') ? { streams: streams() } : null;
    const poster = path.match(/^\/poster\/(\d+)/);
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (poster) {
        response.writeHead(200, { ...headers, 'Content-Type': 'image/svg+xml' });
        response.end(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="hsl(${poster[1] * 47 % 360} 35% 30%)"/></svg>`);
    } else {
        response.writeHead(body ? 200 : 404, { ...headers, 'Content-Type': 'application/json' });
        response.end(JSON.stringify(body ?? {}));
    }
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}/manifest.json`));
