// Measures how quick a build feels, in a hidden Edge/Chrome with a throwaway profile:
//   node scripts-glass/measure.js http://127.0.0.1:8096 [cpu slowdown, default 4] [add-on to install first]
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const [url, slowdown = '4', addon] = process.argv.slice(2);
const browser = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(fs.existsSync);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-measure-'));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs in the page: click, then time until the new screen is drawn, plus the frames that came late.
const visit = async (href) => {
    const from = performance.now();
    window.location.hash = href;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    await frame();
    await frame();
    const drawn = performance.now() - from;
    let last = performance.now();
    let worst = 0;
    while (performance.now() - from < 1500) {
        const now = await frame();
        worst = Math.max(worst, now - last);
        last = now;
    }
    return { drawn, worst };
};

const scroll = async () => {
    const box = [...document.querySelectorAll('*')].filter((element) => element.scrollHeight > element.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(element).overflowY)).pop();
    if (!box) return null;
    const frames = [];
    let last = await new Promise((resolve) => requestAnimationFrame(resolve));
    for (let i = 0; i < 120; i++) {
        box.scrollTop += 25;
        const now = await new Promise((resolve) => requestAnimationFrame(resolve));
        frames.push(now - last);
        last = now;
    }
    return { late: frames.filter((time) => time > 25).length, worst: Math.max(...frames) };
};

(async () => {
    const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1600,900', '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    // The person is using this PC meanwhile.
    os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    try {
        const port = await new Promise((resolve, reject) => {
            let text = '';
            child.stderr.on('data', (data) => {
                text += data;
                const match = text.match(/ws:\/\/127\.0\.0\.1:(\d+)/);
                if (match) resolve(match[1]);
            });
            setTimeout(() => reject(new Error('The browser did not start')), 15000);
        });
        const [page] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(({ type }) => type === 'page');
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve) => socket.addEventListener('open', resolve));
        let id = 0;
        const pending = new Map();
        socket.addEventListener('message', ({ data }) => {
            const message = JSON.parse(data);
            pending.get(message.id)?.(message);
        });
        const send = (method, params = {}) => new Promise((resolve) => {
            pending.set(++id, resolve);
            socket.send(JSON.stringify({ id, method, params }));
        });
        const run = async (expression) => {
            const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
            return result.result.value;
        };

        await send('Page.enable');
        await send('Emulation.setCPUThrottlingRate', { rate: Number(slowdown) });
        await send('Page.navigate', { url });
        const started = Date.now();
        while (!await run('document.querySelectorAll(\'a[href*="detail"]\').length > 5') && Date.now() - started < 60000) await wait(50);
        const paint = await run('Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0)');
        console.log(`first paint ${paint} ms, titles on screen after ${await run('Math.round(performance.now())')} ms`);
        await wait(4000);

        if (addon) {
            await run(`(async () => {
                const manifest = await (await fetch('${addon}')).json();
                await window.core.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: { transportUrl: '${addon}', manifest, flags: { official: false, protected: false } } } });
            })()`);
            await wait(3000);
            await send('Page.reload');
            await wait(8000);
            console.log(`with the add-on: ${await run('document.querySelectorAll("a[href*=detail]").length')} titles, ${await run('document.querySelectorAll("*").length')} elements on Home`);
        }

        const results = {};
        for (let round = 0; round < 4; round++) {
            for (const href of ['#/discover', '#/library', '#/settings', '#/detail/movie/tt0099785/tt0099785', '#/']) {
                const result = await run(`(${visit})(${JSON.stringify(href)})`);
                (results[href] ??= []).push(result);
            }
        }
        const middle = (values) => Math.round([...values].sort((a, b) => a - b)[values.length >> 1]);
        for (const [href, values] of Object.entries(results)) {
            console.log(`${href.padEnd(38)} drawn ${middle(values.map(({ drawn }) => drawn))} ms, longest freeze ${middle(values.map(({ worst }) => worst))} ms`);
        }
        console.log('scrolling Home', JSON.stringify(await run(`(${scroll})()`)));
        await run(`(${visit})('#/detail/movie/tt0099785/tt0099785')`);
        await wait(4000);
        console.log(`source page: ${await run('document.querySelectorAll("*").length')} elements, scrolling`, JSON.stringify(await run(`(${scroll})()`)));
        await send('Browser.close');
    } finally {
        child.kill();
        await wait(1000);
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    }
    process.exit(0);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
