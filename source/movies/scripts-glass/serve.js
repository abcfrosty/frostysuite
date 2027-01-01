// Serves a finished build on this PC only: node scripts-glass/serve.js [folder] [port]
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'build'));
const port = Number(process.argv[3] || 8097);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

http.createServer((request, response) => {
    let name;
    try {
        name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
        response.writeHead(400).end();
        return;
    }
    let file = path.join(root, name);
    if (file !== root && !file.startsWith(root + path.sep)) {
        response.writeHead(403).end();
        return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        // Screens are addresses without a file behind them.
        if (path.extname(name)) {
            response.writeHead(404).end();
            return;
        }
        file = path.join(root, 'index.html');
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const zip = /text|javascript|json|wasm|svg/.test(type) && /gzip/.test(request.headers['accept-encoding'] || '');
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
    const stream = fs.createReadStream(file);
    (zip ? stream.pipe(zlib.createGzip()) : stream).pipe(response);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port} serves ${root}`));
