// Opens the real app in a hidden browser that can only reach world.js, and films it. Words: <folder with the art> <folder for the results> <scene>
const { spawn, fork, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const [ART, OUT, SCENE] = process.argv.slice(2), APP = path.resolve(process.env.APP || path.join(__dirname, '../../movies/app')), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const wait = (ms) => new Promise((done) => setTimeout(done, ms)), W = 1280, H = 720;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const scenes = require('./scenes.js');
(async () => {
  const PORT = 8300 + Object.keys(scenes).indexOf(SCENE);
  const site = require('http').createServer((req, res) => { let name = path.join(APP, decodeURIComponent(req.url.split(/[?#]/)[0])); if (!name.startsWith(APP) || !fs.existsSync(name) || fs.statSync(name).isDirectory()) name = path.join(APP, 'index.html'); res.writeHead(200, { 'content-type': MIME[path.extname(name)] || 'application/octet-stream' }); fs.createReadStream(name).pipe(res); }).listen(PORT, '127.0.0.1');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'frosty-demo-')), shots = fs.mkdtempSync(path.join(os.tmpdir(), 'frosty-shots-'));
  const edge = spawn(EDGE, ['--headless=new', '--inprivate', '--disable-sync', '--no-first-run', '--disable-features=msImplicitSignin', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--ignore-certificate-errors', '--host-resolver-rules=MAP 127.0.0.1:11470 127.0.0.1:8196, MAP 127.0.0.1:4795 127.0.0.1:9, MAP * 127.0.0.1:8443, EXCLUDE 127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const end = setTimeout(() => { console.log('TOO LONG'); edge.kill(); process.exit(2); }, 80000);
  try {
    const port = await new Promise((done) => { let text = ''; edge.stderr.on('data', (data) => { text += data; const found = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(text); if (found) done(found[1]); }); });
    const [tab] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(({ type }) => type === 'page'), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((done) => ws.addEventListener('open', done));
    let id = 0, filming = false; const waiting = new Map(), frames = [], errors = [];
    const send = (method, params = {}) => new Promise((done) => { waiting.set(++id, done); ws.send(JSON.stringify({ id, method, params })); });
    ws.addEventListener('message', ({ data }) => { const m = JSON.parse(data); if (m.id) return waiting.get(m.id)?.(m.result || m);
      if (m.method === 'Page.screencastFrame') { send('Page.screencastFrameAck', { sessionId: m.params.sessionId }); if (filming) { const name = path.join(shots, `${String(frames.length).padStart(5, '0')}.jpg`); fs.writeFileSync(name, Buffer.from(m.params.data, 'base64')); frames.push([name, m.params.metadata.timestamp]); } }
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 200)); });
    const run = async (text) => { const got = await send('Runtime.evaluate', { expression: text, awaitPromise: true, returnByValue: true, userGesture: true }); if (got.exceptionDetails) throw Error(got.exceptionDetails.exception?.description); return got.result?.value; };
    await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1.25, mobile: false });
    // Our own pointer, because a hidden browser has none
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded',()=>{const d=document.createElement('div');d.id='demo-pointer';d.style.cssText='position:fixed;z-index:2147483647;left:0;top:0;width:26px;height:26px;pointer-events:none;will-change:transform;transform:translate(640px,760px)';d.innerHTML='<svg viewBox="0 0 24 24" width="26" height="26" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))"><path d="M4 2l15 11.5-6.6.9 3.8 7.2-3 1.5-3.7-7.3L4 20.4z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';document.documentElement.append(d);addEventListener('mousemove',e=>{d.style.transform='translate('+(e.clientX-4)+'px,'+(e.clientY-2)+'px)'},true)})` });
    let at = [640, 760]; const ease = (t) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, mouse = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...more });
    const where = (find) => run(`(()=>{const e=${find};if(!e)return null;const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2,r.width,r.height]})()`);
    const go = {
      run, wait, where, errors, send,
      until: async (test, ms = 20000) => { for (const start = Date.now(); Date.now() - start < ms; await wait(150)) if (await run(`!!(${test})`).catch(() => 0)) return; console.log('never:', test.slice(0, 120), '|', await run('location.hash'), '|', errors[0]); await go.still('stuck'); throw Error('stuck'); },
      still: async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64')); },
      move: async (x, y, ms = 650, held) => { const [a, b] = at, steps = Math.round(ms / 16); for (let n = 1; n <= steps; n++) { const t = ease(n / steps); mouse('mouseMoved', a + (x - a) * t, b + (y - b) * t, held ? { button: 'left', buttons: 1 } : {}); await wait(15); } at = [x, y]; },
      press: async () => { await mouse('mousePressed', ...at, { button: 'left', buttons: 1, clickCount: 1 }); await wait(60); await mouse('mouseReleased', ...at, { button: 'left', clickCount: 1 }); },
      to: async (find, ms) => { const box = await where(find); if (!box) { await go.still('stuck'); throw Error('not there: ' + find); } await go.move(box[0], box[1], ms); },
      click: async (find, ms) => { await go.to(find, ms); await wait(120); await go.press(); },
      drag: async (find, from, to, ms) => { const [x, y, w] = await where(find), left = x - w / 2; await go.move(left + w * from, y, 500); await mouse('mousePressed', ...at, { button: 'left', buttons: 1, clickCount: 1 }); for (const stop of [].concat(to)) await go.move(left + w * stop, y, ms, true); await mouse('mouseReleased', ...at, { button: 'left', clickCount: 1 }); },
      pull: async (find, stops, ms) => { await go.to(find, 700); const [x, y] = at; await wait(350); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); for (const up of stops) await go.move(x, y - up, ms, true); await mouse('mouseReleased', ...at, { button: 'left', clickCount: 1 }); },
      wheel: async (by, ms = 700) => { const steps = Math.round(ms / 16); for (let n = 0; n < steps; n++) { mouse('mouseWheel', ...at, { deltaX: 0, deltaY: by / steps }); await wait(15); } },
      type: async (text) => { for (const letter of text) { await send('Input.insertText', { text: letter }); await wait(45 + Math.random() * 50); } },
      key: async (key, code) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code }); },
      film: async (name, work) => { await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H }); await wait(400); filming = true; frames.length = 0; try { await work(); } finally { filming = false; await send('Page.stopScreencast'); }
        const list = frames.map(([file, time], n) => `file '${file.replaceAll('\\', '/')}'\nduration ${Math.max(.001, (frames[n + 1]?.[1] ?? time + .04) - time).toFixed(4)}`).join('\n'); fs.writeFileSync(path.join(shots, 'list.txt'), list);
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(shots, 'list.txt'), '-vf', 'fps=30', '-c:v', 'libx264', '-crf', '14', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', path.join(OUT, `${name}.mp4`)], { windowsHide: true }); console.log(name, frames.length, 'pictures in', (frames.at(-1)[1] - frames[0][1]).toFixed(1), 's'); },
      open: async () => { await send('Page.navigate', { url: `http://127.0.0.1:${PORT}` }); await go.until('!!window.core&&document.querySelectorAll("a").length>3', 30000);
        await run(`(async()=>{const manifest=await(await fetch('http://127.0.0.1:8196/manifest.json')).json();await window.core.dispatch({action:'Ctx',args:{action:'InstallAddon',args:{transportUrl:'http://127.0.0.1:8196/manifest.json',manifest,flags:{official:false,protected:false}}}});for(const addon of (await window.core.getState('ctx')).profile.addons)if(!addon.flags.protected&&!/127/.test(addon.transportUrl))await window.core.dispatch({action:'Ctx',args:{action:'UninstallAddon',args:addon}})})()`); await wait(1500); },
    };
    await scenes[SCENE](go); if (errors.length) console.log('errors', [...new Set(errors)].slice(0, 4)); await send('Browser.close');
  } catch (error) { console.log(SCENE, 'failed:', error.message); process.exitCode = 1; }
  finally { clearTimeout(end); edge.kill(); site.close(); await wait(800); for (const folder of [profile, shots]) try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch {} process.exit(); }
})();
