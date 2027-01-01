// What a guest sees. It plays the pieces the companion makes and stays in step with the host.
// Everything from outside is put in as text, never as HTML.
(() => {
    'use strict';
    const byId = (id) => document.getElementById(id);
    const video = byId('video');
    const film = byId('film');
    const WHY = {
        wrong: 'That code is not right. It is new every time, so look in the app again.',
        wait: 'Too many wrong codes. Try again in ten minutes.',
        full: 'Five devices are watching already.',
        off: 'It was switched off on the PC. Start it there again and use the new code.',
    };
    const PROBLEM = {
        ffmpeg: 'The PC is missing ffmpeg, so there is no picture.',
        address: 'This one can’t be shown on another device.',
        unreadable: 'The PC can’t read this film.',
        lost: 'The PC lost the connection to this film. It keeps trying.',
    };
    // Seconds of film kept ready here, and kept behind.
    const AHEAD = 24;
    const BEHIND = 12;
    // The host went somewhere else in the film when its place changes by more than this.
    const JUMP = 1.5;
    // Further behind than this it jumps to the host.
    const LOST = 35;
    // How much faster it plays to come closer to the host, and the stock it needs for that.
    const PUSH = 0.05;
    const PLENTY = 8;
    // A picture that stands this long is no hiccup of the browser any more.
    const STUCK = 250;
    // Without trouble for this long it comes closer again, step by step.
    const CALM = 20000;
    // After a jump everybody waits a moment anyway. In this time it may jump once more, to be exactly where the host is.
    const SETTLE = 6000;
    // The player of an iPhone in full screen skips this far, whatever is chosen in the app.
    const OWN_SKIP = 10;
    // The dates in the playlist for iPhones count from here.
    const YEAR_2000 = Date.UTC(2000, 0, 1) / 1000;

    const Source = window.ManagedMediaSource || window.MediaSource;

    let socket = null;
    let code = location.hash.slice(1);
    let retry = 0;
    let retryTimer = null;
    let heard = 0;
    let path = null;
    // Difference between the PC's clock and this one, from the quickest answer.
    let clock = { trip: Infinity, offset: 0 };
    let state = null;
    let list = null;
    let cues = [];
    let wantCaptions = true;
    let player = null;
    // This device has its own place in the film, a little behind the host, so a hiccup in the Wi-Fi only makes it fall
    // back a bit. While it collects a stock to start from, `place` is where it will start.
    let place = 0;
    // How close to the host it may come. Grows when the Wi-Fi showed that it needs more.
    let distance = 0.3;
    let hurrying = false;
    // The host just jumped here, and when this device went on from there.
    let fresh = false;
    let wentOn = 0;
    let troubleAt = 0;
    let stuckSince = null;
    // How much faster than the film the pieces arrive, lately.
    let speedup = null;
    let hiccups = [];

    const show = (id, on) => { byId(id).hidden = !on; };
    const send = (message) => { if (socket && socket.readyState === 1) socket.send(JSON.stringify(message)); };
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    // ---- The connection ----

    const askCode = (text) => {
        code = '';
        history.replaceState(null, '', '/');
        if (text) byId('door-text').textContent = text;
        drop();
        show('door', true);
        show('film', false);
    };

    const connect = () => {
        clearTimeout(retryTimer);
        if (socket) { socket.onclose = null; socket.close(); }
        const current = socket = new WebSocket(`ws://${location.host}/socket`);
        current.onopen = () => current.send(JSON.stringify({ code }));
        current.onmessage = ({ data }) => { heard = Date.now(); receive(JSON.parse(data)); };
        current.onclose = () => {
            if (current !== socket) return;
            socket = null;
            // What is loaded still plays to its end, the way to more is closed.
            path = null;
            if (code) retryTimer = setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
        };
    };

    let pinged = 0;
    const ping = () => { pinged = Date.now(); send({ c: performance.now(), behind: state ? Math.max(0, target() - here()) : 0, slow: isSlow() }); };

    const receive = (message) => {
        if (message.t === 'hi') {
            path = message.path;
            retry = 0;
            pinged = Date.now();
            clock.trip = Infinity;
            history.replaceState(null, '', `#${code}`);
            show('door', false);
            show('film', true);
            [0, 150, 300, 450, 600].forEach((delay) => setTimeout(ping, delay));
        } else if (message.t === 'pong') {
            const trip = performance.now() - message.c;
            // The two clocks drift apart slowly, so an old answer counts less and less.
            clock.trip += 0.5;
            if (trip <= clock.trip) clock = { trip, offset: message.s + trip / 2 - performance.now() };
        } else if (message.t === 'no') {
            askCode(WHY[message.why] || WHY.off);
        } else if (message.t === 'state' || message.t === 'nothing') {
            // Still from before the skip this device asked for.
            if (asked && message.t === 'state' && state && state.title === message.title && performance.now() < asked.until && Math.abs(placeOf(message) - target()) > JUMP) return;
            const before = state && state.title === message.title && state.subtitle === message.subtitle ? target() : NaN;
            state = message.t === 'state' ? message : null;
            if (state && !(Math.abs(target() - before) <= JUMP)) startFrom(target(), true);
            draw();
        } else if (message.t === 'pieces') {
            list = message;
        } else if (message.t === 'captions') {
            cues = message.cues.map(([start, end, text]) => ({ start: start / 1000, end: end / 1000, text: text.replace(/<[^>]*>|\{\\[^}]*\}/g, '') }));
            show('captions', message.inside || cues.length > 0);
        }
        tick();
    };

    // Where the host is, in seconds of the film.
    const target = () => placeOf(state);
    const placeOf = ({ timeMs, at, paused, buffering, speed, durationMs }) => {
        const since = paused || buffering || clock.trip === Infinity ? 0 : Math.max(0, performance.now() + clock.offset - at);
        return Math.min(timeMs + since * speed, durationMs || Infinity) / 1000;
    };

    // Where this device is.
    const here = () => place !== null || !player ? place ?? target() : player.toFilm(video.currentTime);

    const startFrom = (at, jumped = false) => {
        place = at;
        fresh = jumped;
        stuckSince = null;
        hurrying = false;
    };

    const isSlow = () => {
        hiccups = hiccups.filter((at) => performance.now() - at < 60000);
        return speedup !== null && speedup < 1.15 || hiccups.length > 1;
    };

    // ---- Skipping ----

    // The film on the PC leads, so a skip goes there. Until it answers, this page acts as if it had.
    let asked = null;
    const go = (to, message) => {
        if (!state || !socket) return;
        send(message);
        const last = state.durationMs ? state.durationMs / 1000 : Infinity;
        state = { ...state, timeMs: Math.min(Math.max(0, to), last) * 1000, at: performance.now() + clock.offset };
        asked = { until: performance.now() + 1500 };
        startFrom(target(), true);
        wake();
        tick();
    };
    const step = () => (state && state.skipMs || 10000) / 1000;
    const skip = (n) => state && go(target() + n * step(), { do: 'skip', n });

    // In full screen an iPhone shows its own player. What is pressed there only moves the picture on this phone, away
    // from everybody else. So it is taken as what it means: one skip, or going to a moment.
    let moving = null;
    let lastTime = 0;
    const move = (to) => { moving = to; video.currentTime = to; };
    video.addEventListener('seeking', () => {
        const to = video.currentTime;
        const from = lastTime;
        lastTime = to;
        if (moving !== null && Math.abs(to - moving) < 0.5) return;
        if (!player || !state || video.webkitDisplayingFullscreen !== true) return;
        const times = Math.round((to - from) / OWN_SKIP);
        if (times !== 0 && Math.abs(times) < 10 && Math.abs(to - from - times * OWN_SKIP) < 0.6) skip(times);
        else go(player.toFilm(to), { do: 'seek', ms: Math.round(player.toFilm(to) * 1000) });
    });
    video.addEventListener('seeked', () => { moving = null; });
    video.addEventListener('timeupdate', () => { if (!video.seeking) lastTime = video.currentTime; });

    // ---- The picture ----

    const drop = () => {
        if (!player) return;
        player.stop();
        if (place === null) startFrom(here());
        player = null;
        video.pause();
        video.removeAttribute('src');
        video.load();
    };

    // Up to where there is film without a hole.
    const until = (ranges, at) => {
        let end = at;
        for (let i = 0; i < ranges.length; i++) if (ranges.start(i) <= end + 0.1 && ranges.end(i) > end) end = ranges.end(i);
        return end;
    };

    // Puts the pieces together itself. The time of the video element is the time of the film.
    const pieces = (mime) => {
        const source = new Source();
        const address = URL.createObjectURL(source);
        const abort = new AbortController();
        let buffer = null;
        let run = null;
        let filmNumber = null;
        let type = mime;
        let loaded = new Set();
        let running = true;
        video.disableRemotePlayback = true;
        video.src = address;

        const settled = () => new Promise((resolve, reject) => {
            if (!buffer.updating) return resolve();
            buffer.addEventListener('updateend', resolve, { once: true });
            buffer.addEventListener('error', () => reject(new Error('append')), { once: true });
        });
        const get = async (file) => {
            const response = await fetch(`/v/${path}/${run}/${file}`, { signal: abort.signal });
            return response.ok ? response : null;
        };
        const add = async (data) => { buffer.appendBuffer(data); await settled(); };
        const remove = async (from, to) => { if (to > from) { buffer.remove(from, to); await settled(); } };

        // Hands a piece on while it still arrives. False when something else is needed by now.
        const pour = async (response, seconds) => {
            const reader = response.body.getReader();
            const began = performance.now();
            const mine = run;
            let size = 0;
            let parts = [];
            for (;;) {
                const { done, value } = await reader.read();
                if (value) { parts.push(value); size += value.length; }
                if (parts.reduce((sum, part) => sum + part.length, 0) > 200000 || done && parts.length) {
                    await add(await new Blob(parts).arrayBuffer());
                    parts = [];
                    tick();
                }
                if (done) break;
                if (!list || mine !== list.run || !running) { reader.cancel(); buffer.abort(); return false; }
            }
            // Very small pieces say little about the connection.
            const fast = seconds * 1000 / Math.max(1, performance.now() - began);
            if (size > 50000) speedup = speedup === null ? fast : speedup * 0.6 + Math.min(fast, 20) * 0.4;
            return true;
        };

        const step = async () => {
            if (!list || list.run === null || !state || path === null) return false;
            if (list.run !== run) {
                run = list.run;
                loaded = new Set();
                const head = await get('init.mp4');
                if (!head) { run = null; return false; }
                const data = await head.arrayBuffer();
                // The same film in another size goes on behind what is here already.
                if (filmNumber !== list.film) await remove(0, Infinity);
                filmNumber = list.film;
                if (type !== list.mime) { buffer.changeType(list.mime); type = list.mime; }
                await add(data);
                speedup = null;
                return true;
            }
            const at = here();
            const end = until(video.buffered, at);
            const now = list.pieces.find(([, from, to]) => from <= at && to > at + 0.1);
            // The browser may have thrown something away, or it was cut.
            if (now && loaded.has(now[0]) && end <= at) loaded.delete(now[0]);
            const next = list.pieces.find(([number, from, to]) => to > Math.max(at, end) + 0.05 && from < at + AHEAD && !loaded.has(number));
            if (!next) {
                if (list.done && source.readyState === 'open' && list.pieces.length && loaded.has(list.pieces[list.pieces.length - 1][0])) source.endOfStream();
                return false;
            }
            const response = await get(`${next[0]}.m4s`);
            if (!response) return false;
            if (video.buffered.length && video.buffered.start(0) < at - BEHIND * 2) await remove(0, at - BEHIND);
            try {
                if (!await pour(response, next[2] - next[1])) return false;
            } catch (error) {
                if (error.name !== 'QuotaExceededError') throw error;
                // Not enough room in this browser: only what comes next, and a little later again.
                buffer.abort();
                await remove(0, Math.max(0, at - 1));
                await remove(at + AHEAD / 2, Infinity);
                await sleep(1000);
                return false;
            }
            loaded.add(next[0]);
            return true;
        };

        source.addEventListener('sourceopen', async () => {
            URL.revokeObjectURL(address);
            if (!running || buffer) return;
            buffer = source.addSourceBuffer(mime);
            source.duration = state && state.durationMs ? state.durationMs / 1000 : Infinity;
            while (running) {
                try {
                    const more = await step();
                    tick();
                    if (!more) await sleep(150);
                } catch (error) {
                    if (!running) return;
                    // Starts over with a fresh one.
                    console.warn(error);
                    await sleep(1000);
                    if (running && (source.readyState === 'closed' || video.error)) { drop(); return; }
                    run = null;
                    filmNumber = null;
                }
            }
        });

        return { fits: () => list.mime === type || Boolean(buffer && buffer.changeType && Source.isTypeSupported(list.mime)), toElement: (at) => at, toFilm: (at) => at, stock: (at) => until(video.buffered, at) - at, stop: () => { running = false; abort.abort(); } };
    };

    // For iPhones without the parts above: Safari loads the pieces by itself.
    const playlist = (run) => {
        const mine = path;
        let offset = null;
        video.src = `/v/${path}/${run}/live.m3u8`;
        const learn = () => {
            const date = video.getStartDate ? video.getStartDate().getTime() / 1000 : NaN;
            offset = Number.isNaN(date) ? list.pieces.length ? list.pieces[0][1] : 0 : date - YEAR_2000;
        };
        video.addEventListener('loadedmetadata', learn);
        return {
            fits: () => list.run === run && (path === mine || path === null),
            toElement: (at) => at - (offset || 0),
            toFilm: (at) => at + (offset || 0),
            // Safari loads by itself, and only from where it stands.
            stock: (at) => offset === null ? 0 : until(video.seekable, at - offset) > at - offset ? Infinity : 0,
            stop: () => video.removeEventListener('loadedmetadata', learn),
        };
    };

    // ---- In step with the host ----

    // Browsers only play sound after a tap.
    let blocked = false;
    // The person stopped it on this device, for example in the full screen of an iPhone.
    let held = false;
    let telling = false;

    const setPaused = (paused) => {
        if (paused) {
            if (!video.paused) { telling = true; video.pause(); }
            return;
        }
        if (!video.paused || blocked || held) return;
        const going = video.play();
        if (going) going.catch((error) => {
            if (error.name !== 'NotAllowedError') return;
            if (!video.muted) { video.muted = true; showSound(); setPaused(false); return; }
            blocked = true;
            showSound();
        });
    };

    const wait = (text, still) => {
        const place = byId('wait');
        place.classList.toggle('over', text === null);
        place.classList.toggle('still', still === true);
        if (text !== null) byId('wait-text').textContent = text;
    };

    const tick = () => {
        if (film.hidden) return;
        if (!state) {
            setPaused(true);
            return wait(socket ? 'Waiting for the film to start.' : 'Connecting…', socket !== null);
        }
        if (list && list.problem) {
            setPaused(true);
            return wait(PROBLEM[list.problem] || PROBLEM.unreadable, true);
        }
        // While the PC starts anew, for example with a smaller picture, the stock here plays on.
        const between = !list || list.run === null;
        if (between && (!player || place !== null || player.stock(here()) < 0.3)) { setPaused(true); return wait('Loading…'); }
        if (player && !between && !player.fits()) drop();
        if (!player) {
            if (path === null) return wait('Connecting…');
            if (Source && Source.isTypeSupported(list.mime)) player = pieces(list.mime);
            else if (video.canPlayType('application/vnd.apple.mpegurl')) player = playlist(list.run);
            else return wait('This browser can’t play the film. Try Chrome, Edge, Firefox or Safari.', true);
        }

        const host = target();
        const now = performance.now();
        const still = state.paused || state.buffering;
        const speed = Math.min(4, Math.max(0.1, state.speed));
        const last = state.durationMs ? state.durationMs / 1000 - 0.3 : Infinity;

        if (place !== null) {
            // With a fast connection a second is enough, and then it can start right where the host is.
            const need = Math.min(speedup === null ? 3 : speedup > 4 ? 1 : speedup > 2 ? 2 : 4, still ? 0.1 : Infinity) * speed;
            const enough = (at) => { const stock = player.stock(at); return stock >= need || stock > 0 && at + stock > last; };
            const first = list.pieces.length ? list.pieces[0][1] : 0;
            if (place < first && first < place + 15) place = first;
            if (enough(host)) place = host;
            else if (host - place > LOST) place = host;
            if (!enough(place) && place < last) {
                setPaused(true);
                return wait(socket ? 'Loading…' : 'Connecting…');
            }
            if (video.seeking) return;
            if (Math.abs(player.toFilm(video.currentTime) - place) > 0.06 && place < last) { move(player.toElement(place)); return; }
            place = null;
            stuckSince = null;
            wentOn = now;
            ping();
        }

        const at = here();
        const ended = at > last;
        // Playing on from the end would begin again at the start.
        if (video.ended) return wait(null);
        const behind = host - at;
        if (behind > LOST) { startFrom(host); return; }
        const stuck = !video.seeking && video.readyState < 3 && !still && !ended;
        if (!stuck) stuckSince = null;
        else if (stuckSince === null) stuckSince = now;
        else if (now - stuckSince > STUCK) {
            // It waits here until there is a stock again, and stays that much further behind.
            // Right after a jump it is no sign of a bad connection.
            if (!fresh || now - wentOn > SETTLE) {
                hiccups.push(now);
                distance = Math.min(12, Math.max(distance * 2, 2));
                troubleAt = now;
            }
            startFrom(at);
            ping();
            return;
        }
        if (distance > 0.3 && !still && now - troubleAt > CALM) { distance = Math.max(0.3, distance / 2); troubleAt = now; }
        // Loading took a moment, and the host went on meanwhile. Now that there is enough, it goes right there.
        if (fresh && !still && !ended && now - wentOn > 500) {
            if (now - wentOn > SETTLE) fresh = false;
            else if (Math.abs(behind) > 0.35 && player.stock(host) >= 2 * speed && player.stock(host) !== Infinity) { startFrom(host); return; }
        }
        const stock = player.stock(at);
        hurrying = !still && behind > distance + (hurrying ? 0 : 0.3) && stock > (hurrying ? PLENTY / 2 : PLENTY);
        const rate = speed * (hurrying ? 1 + PUSH : behind < -0.1 ? 1 - PUSH : 1);
        if (Math.abs(video.playbackRate - rate) > 0.004) video.playbackRate = rate;
        // The host waits for its own film, so this one waits too.
        setPaused(still || behind < -1);
        wait(null);
    };

    // ---- What is on the screen ----

    const time = (seconds) => {
        const all = Math.max(0, Math.floor(seconds));
        const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, String(all % 60).padStart(2, '0')];
        return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
    };

    const draw = () => {
        byId('title').textContent = state ? state.title : '';
        byId('subtitle').textContent = state && state.subtitle || '';
        document.title = state && state.title || 'Watch';
        show('bar', state !== null);
        [['back', 'Back'], ['forward', 'Forward']].forEach(([id, word]) => {
            byId(id).querySelector('b').textContent = step();
            byId(id).setAttribute('aria-label', `${word} ${step()} seconds`);
        });
        if (!state) show('words', false);
    };

    let words = '';
    // The full screen of an iPhone shows only the video, nothing that lies over it. So there its own captions show them.
    let track = null;
    const drawNative = () => {
        const full = video.webkitDisplayingFullscreen === true;
        if (!full && track === null) return;
        track ??= video.addTextTrack('captions', 'Captions');
        track.mode = full ? 'showing' : 'hidden';
        [...track.cues || []].forEach((cue) => track.removeCue(cue));
        if (full && words !== '') track.addCue(new VTTCue(Math.max(0, video.currentTime - 0.1), video.currentTime + 60, words));
    };
    ['webkitbeginfullscreen', 'webkitendfullscreen'].forEach((name) => video.addEventListener(name, drawNative));
    const drawTime = () => {
        if (!state) return;
        const at = Math.max(0, here());
        if (!film.classList.contains('quiet')) {
            const all = (state.durationMs || 0) / 1000;
            byId('time').textContent = `${time(at)}${all ? ` of ${time(all)}` : ''}${state.paused ? ', paused by the host' : ''}`;
            byId('done').style.transform = `scaleX(${all ? at / all : 0})`;
        }
        const text = wantCaptions ? cues.filter(({ start, end }) => start <= at && end > at).map((cue) => cue.text).join('\n').trim() : '';
        if (text !== words) { byId('words').textContent = words = text; drawNative(); }
        show('words', text !== '');
    };

    const showSound = () => {
        document.body.classList.toggle('muted', video.muted);
        byId('start').textContent = blocked ? 'Start watching' : 'Turn the sound on';
        const needed = blocked || video.muted && !chosen;
        if (needed && byId('start').hidden) { show('start', true); byId('start').focus({ preventScroll: true }); }
        else show('start', needed);
    };

    // Whether the person decided about the sound themselves.
    let chosen = false;
    byId('start').addEventListener('click', () => {
        blocked = false;
        held = false;
        chosen = true;
        video.muted = false;
        showSound();
        tick();
        // Right inside the tap, otherwise it does not count as one.
        if (state && !state.paused) video.play().catch(() => undefined);
    });
    byId('mute').addEventListener('click', () => {
        chosen = true;
        video.muted = !video.muted;
        showSound();
    });
    video.addEventListener('volumechange', showSound);
    video.addEventListener('pause', () => {
        if (!telling && !video.ended && !video.seeking && !document.hidden && document.fullscreenElement === null && video.webkitDisplayingFullscreen) held = true;
        telling = false;
    });
    video.addEventListener('play', () => { held = false; });
    ['seeked', 'playing', 'waiting', 'canplay'].forEach((name) => video.addEventListener(name, () => tick()));

    byId('captions').classList.add('lit');
    byId('captions').addEventListener('click', () => {
        wantCaptions = !wantCaptions;
        byId('captions').classList.toggle('lit', wantCaptions);
    });

    const isFull = () => document.fullscreenElement || document.webkitFullscreenElement;
    const full = () => {
        if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        else if (film.requestFullscreen) film.requestFullscreen().catch(() => undefined);
        else if (film.webkitRequestFullscreen) film.webkitRequestFullscreen();
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    };
    byId('back').addEventListener('click', () => skip(-1));
    byId('forward').addEventListener('click', () => skip(1));
    byId('full').addEventListener('click', full);
    video.addEventListener('dblclick', full);

    let quietTimer = null;
    const wake = () => {
        film.classList.remove('quiet');
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => film.classList.add('quiet'), 3500);
    };
    ['pointermove', 'pointerdown', 'keydown', 'focusin'].forEach((name) => document.addEventListener(name, wake));

    byId('door').addEventListener('submit', (event) => {
        event.preventDefault();
        code = byId('code').value.trim();
        if (code) connect();
    });

    // Typing the link with a new code into the same tab only changes the end of the address.
    window.addEventListener('hashchange', () => {
        const next = location.hash.slice(1);
        if (next && next !== code) { code = next; connect(); }
    });

    setInterval(() => {
        tick();
        drawTime();
        if (!socket || socket.readyState !== 1) return;
        if (Date.now() - pinged > 5000) ping();
        // Nothing came back for a long time, so the connection only looks alive.
        else if (Date.now() - heard > 15000 && pinged > heard) connect();
    }, 200);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        if (!socket && code) { retry = 0; connect(); } else ping();
        tick();
    });

    wake();
    draw();
    if (code) { show('film', true); connect(); } else askCode();
})();
