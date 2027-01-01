// The whole internet of the demos: every address the app asks leads here, so no real film, account or poster can turn up.
const fs = require('fs'), https = require('https'), http = require('http'), path = require('path');
const ART = process.argv[2], films = JSON.parse(fs.readFileSync(path.join(ART, 'films.json'))), PORT = 8443, ADDON = 8196;
const img = (id, kind) => `https://images.metahub.space/${kind}/medium/${id}/img`;
const full = (film) => ({ ...film, poster: img(film.id, 'poster'), background: img(film.id, 'background'), logo: img(film.id, 'logo'), genre: film.genres, released: `${film.year}-03-0${1 + film.name.length % 8}T00:00:00.000Z`, cast: ['Ida Fenn', 'Tomas Reyes', 'Lea Okoro'], director: ['Mara Linden'], links: [],
  ...(film.type === 'series' ? { videos: [1, 2].flatMap((season) => [1, 2, 3, 4, 5, 6].map((episode) => ({ id: `${film.id}:${season}:${episode}`, season, episode, number: episode, name: ['Arrival', 'What the Tide Left', 'Two Keys', 'The Guest', 'No Signal', 'Home'][episode - 1], released: `202${3 + season}-0${episode}-10T00:00:00.000Z`, thumbnail: img(film.id, 'background') }))) } : { behaviorHints: { defaultVideoId: film.id, hasScheduledVideos: false } }) });
const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }); res.end(body); };
const json = (res, body) => send(res, 200, 'application/json', JSON.stringify(body));
const file = (req, res, name, type) => {
  const size = fs.statSync(name).size, range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), from = range ? +range[1] : 0, to = range && range[2] ? +range[2] : size - 1;
  res.writeHead(range ? 206 : 200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': to - from + 1, 'access-control-allow-origin': '*', ...(range ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
  fs.createReadStream(name, { start: from, end: to }).pipe(res);
};
const captions = 'WEBVTT\n\n' + ['Is anybody still out there?', 'We hear you, Titan.\nIt took a while.', 'How long is a while?', 'You had better sit down.'].map((text, n) => `00:00:0${n * 3}.500 --> 00:00:${String(n * 3 + 3).padStart(2, '0')}.200\n${text}`).join('\n\n');
const answer = (req, res) => {
  const host = (req.headers.host || '').split(':')[0], at = decodeURIComponent(req.url.split('?')[0]); let m;
  if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '');
  if (host === 'images.metahub.space' && (m = at.match(/^\/(\w+)\/\w+\/(tt\d+)/))) {
    const kind = { poster: 'poster.jpg', logo: 'logo.png' }[m[1]] || 'wide.jpg', name = path.join(ART, `${m[2]}-${kind}`);
    return fs.existsSync(name) ? file(req, res, name, kind.endsWith('png') ? 'image/png' : 'image/jpeg') : send(res, 404, 'text/plain', '');
  }
  if (host.endsWith('cinemeta.strem.io') || host.startsWith('cinemeta')) {
    if (m = at.match(/^\/meta\/(\w+)\/(tt\d+)/)) { const film = films.find(({ id }) => id === m[2]); return film ? json(res, { meta: full(film) }) : json(res, { meta: null }); }
    if (m = at.match(/^\/catalog\/(\w+)\/([\w-]+)(?:\/(.*))?\.json/)) {
      const about = new URLSearchParams(m[3] || ''), text = (about.get('search') || '').toLowerCase(), genre = about.get('genre');
      let list = films.filter(({ type }) => type === m[1]); if (+about.get('skip') > 0) list = [];
      if (text) list = list.filter((film) => [film.name, ...film.genres, film.description].join(' ').toLowerCase().includes(text.split(' ')[0]));
      if (genre) list = list.filter(({ genres }) => genres.includes(genre)); 
      const turn = m[2].length % 4; list = [...list.slice(turn), ...list.slice(0, turn)];
      return json(res, { metas: list.map(full) });
    }
  }
  if (host === '127.0.0.1') {
    if (at === '/manifest.json') return json(res, { id: 'demo.sources', version: '1.0.0', name: 'Demo', description: 'Demo', resources: ['stream', 'subtitles'], types: ['movie', 'series'], idPrefixes: ['tt9'], catalogs: [] });
    if (at.startsWith('/stream/')) return json(res, { streams: [['2160p', 'HDR', 14.2], ['1080p', '', 4.6], ['1080p', '', 2.1], ['720p', '', 1.2]].map(([quality, more, gb], n) => ({ name: `Demo ${quality}`, description: `Demo.Film.2026.${quality}.${more && more + '.'}WEB-DL.H264.AAC\n💾 ${gb} GB`, url: `http://127.0.0.1:${ADDON}/film/${/tt\d+/.exec(at)[0]}.mp4?${n}`, behaviorHints: { bingeGroup: quality } })) });
    if (at.startsWith('/subtitles/')) return json(res, { subtitles: [{ id: 'en', lang: 'eng', url: `http://127.0.0.1:${ADDON}/en.vtt` }] });
    if (at === '/en.vtt') return send(res, 200, 'text/vtt', captions);
    if (m = at.match(/^\/film\/(tt\d+)\.mp4/)) { const own = path.join(ART, `${m[1]}.mp4`); return file(req, res, fs.existsSync(own) ? own : path.join(ART, 'tt9010000.mp4'), 'video/mp4'); }
  }
  send(res, 404, 'application/json', '{}');
};
https.createServer({ key: fs.readFileSync(path.join(ART, 'key.pem')), cert: fs.readFileSync(path.join(ART, 'cert.pem')) }, answer).listen(PORT, '127.0.0.1');
http.createServer(answer).listen(ADDON, '127.0.0.1', () => console.log('up'));
process.on('uncaughtException', (error) => console.error(error.message));
