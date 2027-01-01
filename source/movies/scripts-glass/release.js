// Builds the real version and puts it where the Movies app takes it from: node scripts-glass/release.js [folder]
// The old version stays until the new one is complete, so a failed build never leaves a broken app.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const target = path.resolve(process.argv[2] || path.join(os.homedir(), 'Desktop', 'frostysuite', 'movies', 'app'));
const fresh = `${target}.new`;
const old = `${target}.old`;

fs.rmSync(fresh, { recursive: true, force: true });
const { status } = spawnSync(process.execPath, [path.join(root, 'node_modules', 'webpack', 'bin', 'webpack.js'), '--config', path.join(__dirname, 'webpack.glass.js'), '--mode', 'production', '--output-path', fresh], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
if (status !== 0 || !fs.existsSync(path.join(fresh, 'index.html'))) {
    console.error('The build failed. The app stays as it was.');
    process.exit(1);
}
// The release asks here whether the version it is given is the one inside.
fs.copyFileSync(path.join(__dirname, 'version.txt'), path.join(fresh, 'version.txt'));
// The maps are only for looking for faults and would double the size.
for (const name of fs.readdirSync(fresh, { recursive: true })) {
    if (name.endsWith('.map')) fs.rmSync(path.join(fresh, name));
}
// What the page on that port shows right now.
const textOf = async (portFile, port) => {
    const [debug] = fs.readFileSync(portFile, 'utf8').split('\n');
    const pages = await (await fetch(`http://127.0.0.1:${debug.trim()}/json/list`)).json();
    const socket = new WebSocket(pages.find(({ url }) => url.startsWith(`http://127.0.0.1:${port}/`)).webSocketDebuggerUrl);
    try {
        return await new Promise((resolve, reject) => {
            setTimeout(reject, 3000);
            socket.onerror = reject;
            socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText' } }));
            socket.onmessage = ({ data }) => resolve(String(JSON.parse(data).result?.result?.value));
        });
    } finally {
        socket.close();
    }
};

// A build can succeed and still show an empty page. So a hidden browser opens it before it may replace the old one.
const opens = async () => {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
    const server = http.createServer((request, response) => {
        const file = path.join(fresh, path.normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)));
        if (!file.startsWith(fresh)) return response.writeHead(404).end();
        const real = file.endsWith(path.sep) ? path.join(file, 'index.html') : file;
        if (!fs.existsSync(real)) return response.writeHead(404).end();
        response.writeHead(200, { 'content-type': types[path.extname(real)] || 'application/octet-stream' });
        fs.createReadStream(real).pipe(response);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    // A fresh Edge profile signs itself in with the Windows account and starts to sync. Never for a check.
    const edge = path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'movies-check-'));
    // In real time and until it is there: a browser with sped-up time sometimes looked before the page was drawn.
    const browser = spawn(edge, ['--headless', '--inprivate', '--disable-sync', '--no-first-run', '--disable-features=msImplicitSignin', '--disable-gpu', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/#/settings`], { stdio: 'ignore', windowsHide: true });
    const closed = new Promise((resolve) => browser.on('exit', resolve));
    let good = false;
    for (const end = Date.now() + 30000; !good && Date.now() < end;) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const text = await textOf(path.join(profile, 'DevToolsActivePort'), server.address().port).catch(() => '');
        good = text.includes('Playback') && text.includes('Connections');
    }
    browser.kill();
    await closed;
    server.closeAllConnections();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
    return good;
};

const finish = async () => {
    if (!await opens()) {
        console.error(`The new version opens with an empty page. The app stays as it was, the new one is in ${fresh}`);
        process.exit(1);
    }
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(target)) fs.renameSync(target, old);
    fs.renameSync(fresh, target);
    fs.rmSync(old, { recursive: true, force: true });
    console.log(`Ready in ${target}`);
    process.exit(0);
};
finish();
