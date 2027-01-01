// The page a phone or a friend sees. Everything from outside is put in as text, never as HTML.
(() => {
    'use strict';
    const byId = (id) => document.getElementById(id);
    const WHY = {
        wrong: 'That code is wrong or from an older link. It is new every time.',
        wait: 'Too many wrong codes. Try again in ten minutes.',
        full: 'Too many devices are connected already.',
        off: 'It was switched off on the PC. Start it there again and use the new code.',
    };

    // Opened from Movies on this phone: the way back, and the way to take the film along.
    const back = /^\?back=(\d{2,5})$/.exec(location.search);
    if (back) {
        const app = `http://${location.hostname}:${back[1]}`;
        byId('here').href = `${app}/here`;
        byId('app').href = app;
        byId('ways').hidden = false;
    }

    let socket = null;
    let code = location.hash.slice(1);
    let retry = 0;
    let timer = null;
    let heard = 0;
    // Difference between the PC's clock and this one, from the quickest answer.
    let clock = { trip: Infinity, offset: 0 };
    let state = null;
    let role = null;
    let dragging = null;
    let expected = null;

    const show = (id, on) => { byId(id).hidden = !on; };
    const status = (text) => { byId('status').textContent = text; show('status', text !== ''); };
    const send = (message) => { if (socket && socket.readyState === 1) socket.send(JSON.stringify(message)); };

    // A friend has no PC here to look at, and the next link brings its own code.
    const over = () => {
        byId('door-title').textContent = 'It\'s over';
        byId('door-text').textContent = 'Your friend ended it. Ask for a new link.';
        show('code', false);
        show('connect', false);
    };

    const askCode = (text) => {
        code = '';
        history.replaceState(null, '', `/${location.search}`);
        status('');
        if (text) byId('door-text').textContent = text;
        show('door', true);
        show('film', false);
    };

    const connect = () => {
        clearTimeout(timer);
        if (socket) { socket.onclose = null; socket.close(); }
        const current = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/socket`);
        current.onopen = () => current.send(JSON.stringify({ code }));
        current.onmessage = ({ data }) => { heard = Date.now(); receive(JSON.parse(data)); };
        current.onclose = () => {
            if (current !== socket) return;
            socket = null;
            if (!code) return;
            status('Reconnecting…');
            // Quick at first, then every eight seconds. A page in the pocket waits until it is seen again.
            if (!document.hidden) timer = setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
        };
    };

    let pinged = 0;
    const ping = () => {
        pinged = Date.now();
        send({ do: 'ping', c: performance.now() });
    };

    const receive = (message) => {
        if (message.t === 'hi') {
            role = message.role;
            retry = 0;
            clock.trip = Infinity;
            if (role === 'friend') party.app = message.app;
            document.title = role === 'friend' ? 'Watch together' : 'Remote';
            history.replaceState(null, '', `#${code}`);
            status('');
            show('door', false);
            show('film', true);
            show('remote', role === 'phone');
            ping();
        } else if (message.t === 'pong') {
            const trip = performance.now() - message.c;
            if (trip < clock.trip) clock = { trip, offset: message.s + trip / 2 - performance.now() };
        } else if (message.t === 'no') {
            askCode(WHY[message.why] || WHY.wrong);
            if (role === 'friend' && message.why === 'off') over();
        } else if (message.t === 'state' || message.t === 'nothing') {
            state = message.t === 'state' ? message : null;
            expected = null;
            draw();
        }
    };

    const time = (ms) => {
        const all = Math.max(0, Math.round(ms / 1000));
        const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, String(all % 60).padStart(2, '0')];
        return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
    };

    const position = () => {
        const { timeMs, at, paused, buffering, speed, durationMs } = state;
        if (expected !== null) return expected;
        const since = clock.trip === Infinity ? 0 : performance.now() + clock.offset - at;
        const ms = paused || buffering ? timeMs : timeMs + Math.max(0, since) * speed;
        return Math.min(ms, durationMs || Infinity);
    };

    const fill = (input, value) => {
        input.value = value;
        input.style.setProperty('--at', `${(input.value - input.min) / (input.max - input.min) * 100}%`);
    };

    const drawTime = () => {
        if (!state || role !== 'phone') return;
        const ms = dragging === 'time' ? byId('time').value * 1000 : position();
        const seconds = Math.round((state.durationMs || 0) / 1000);
        byId('time').max = Math.max(1, seconds);
        byId('time').disabled = !seconds;
        if (dragging !== 'time') fill(byId('time'), Math.round(ms / 1000));
        byId('now').textContent = time(ms);
        byId('left').textContent = seconds ? `-${time(state.durationMs - ms)}` : '';
    };

    let shownPoster = null;
    const drawPoster = (id) => {
        const film = id && /^tt\d+/.exec(id);
        const source = film ? `https://images.metahub.space/poster/medium/${film[0]}/img` : '';
        if (source === shownPoster) return;
        shownPoster = source;
        for (const [image, place] of [[byId('poster'), byId('frame')], [byId('glow'), byId('glow')]]) {
            place.hidden = true;
            image.onload = () => { place.hidden = false; };
            if (source) image.src = source; else image.removeAttribute('src');
        }
    };

    const party = {
        app: '',
        draw() {
            show('party', role === 'friend');
            if (role !== 'friend') return;
            // A phone has no Movies to open. It can only hand the link on.
            const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;
            show('on-pc', !phone);
            show('on-phone', phone);
            byId('copy').className = phone ? 'wide' : 'link';
            byId('playing').textContent = state === null ? '' : state.paused ? `Paused at ${time(state.timeMs)}` : 'Playing now';
            // Windows starts Movies for this kind of link, also when nothing of it runs yet.
            byId('open').href = `frostymovies:join?${encodeURIComponent(location.href)}`;
            // A Movies from before that only answers while it is open.
            show('older', party.app !== '');
            byId('older').href = `${party.app}/join#${encodeURIComponent(location.href)}`;
        },
    };

    const draw = () => {
        const on = state !== null;
        byId('title').textContent = on ? state.title || 'Playing' : 'Nothing is playing';
        byId('subtitle').textContent = on ? state.subtitle || '' : role === 'friend' ? 'The film shows up here when it starts.' : 'Start something on the PC and it shows up here.';
        drawPoster(on ? state.metaId : null);
        show('remote', on && role === 'phone');
        party.draw();
        if (!on || role !== 'phone') return;
        document.body.classList.toggle('paused', state.paused);
        document.body.classList.toggle('muted', state.muted || state.volume === 0);
        byId('toggle').setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
        byId('mute').setAttribute('aria-label', state.muted ? 'Sound on' : 'Sound off');
        if (dragging !== 'volume') fill(byId('volume'), Math.round(state.volume));
        const delay = state.captionDelayMs / 1000;
        byId('delay').textContent = delay === 0 ? 'On time' : `${Math.abs(delay).toFixed(2).replace(/0$/, '')} s ${delay > 0 ? 'later' : 'earlier'}`;
        show('captions', state.hasCaptions);
        show('next', state.hasNext);
        drawStep();
        drawTime();
    };

    const drawStep = () => [['back', 'Back'], ['forward', 'Forward']].forEach(([id, word]) => {
        byId(id).querySelector('b').textContent = step() / 1000;
        byId(id).setAttribute('aria-label', `${word} ${step() / 1000} seconds`);
    });
    const step = () => state && state.skipMs || 10000;
    const skip = (way) => () => {
        if (!state) return;
        const ms = way * step();
        expected = Math.max(0, position() + ms);
        send({ do: 'skip', ms });
        drawTime();
    };

    byId('toggle').onclick = () => {
        if (!state) return;
        // Shown at once. The PC's answer follows and wins.
        const now = position();
        send({ do: state.paused ? 'play' : 'pause' });
        state = { ...state, paused: !state.paused, timeMs: now, at: performance.now() + clock.offset };
        draw();
    };
    byId('back').onclick = skip(-1);
    byId('forward').onclick = skip(1);
    byId('mute').onclick = () => state && send({ do: 'mute', on: !state.muted });
    byId('earlier').onclick = () => send({ do: 'captions', ms: -250 });
    byId('later').onclick = () => send({ do: 'captions', ms: 250 });
    byId('next').onclick = () => send({ do: 'next' });

    byId('time').oninput = ({ target }) => { dragging = 'time'; fill(target, target.value); drawTime(); };
    byId('time').onchange = ({ target }) => {
        dragging = null;
        expected = target.value * 1000;
        send({ do: 'seek', ms: expected });
    };
    let volumeSent = 0;
    byId('volume').oninput = ({ target }) => {
        dragging = 'volume';
        fill(target, target.value);
        if (Date.now() - volumeSent < 100) return;
        volumeSent = Date.now();
        send({ do: 'volume', v: Number(target.value) });
    };
    byId('volume').onchange = ({ target }) => { dragging = null; send({ do: 'volume', v: Number(target.value) }); };

    // A browser doesn't tell whether a program opened. When this page still has the attention, probably none did.
    let waiting = null;
    const stuck = (on) => {
        show('missing', on);
        byId('stuck').setAttribute('aria-expanded', on);
    };
    byId('open').onclick = () => {
        clearTimeout(waiting);
        stuck(false);
        waiting = setTimeout(() => { if (!document.hidden && document.hasFocus()) stuck(true); }, 2500);
    };
    byId('stuck').onclick = () => {
        clearTimeout(waiting);
        stuck(byId('missing').hidden);
    };

    // Without https the clipboard is closed to pages, so the old way.
    byId('copy').onclick = () => {
        const field = document.createElement('textarea');
        field.value = location.href;
        document.body.appendChild(field);
        field.select();
        byId('copy').textContent = document.execCommand('copy') ? 'Copied' : 'Copy it from the address bar';
        field.remove();
    };

    byId('door').onsubmit = (event) => {
        event.preventDefault();
        code = byId('code').value.trim();
        byId('code').blur();
        if (code) connect();
    };

    setInterval(() => {
        if (document.hidden || !socket) return;
        drawTime();
        // Now and then anyway: the PC lets go of whoever stays silent.
        if (Date.now() - pinged > (Date.now() - heard > 4000 ? 2000 : 20000)) ping();
        // Gone without a goodbye, like after a change of network.
        if (Date.now() - heard > 9000) connect();
    }, 500);

    document.addEventListener('visibilitychange', () => {
        if (document.hidden || !code) return;
        retry = 0;
        // A phone cuts the line while it sleeps and often doesn't notice.
        if (!socket || Date.now() - heard > 5000) connect();
    });
    window.addEventListener('hashchange', () => {
        const next = location.hash.slice(1);
        if (next && next !== code) location.reload();
    });

    if (code) { status('Connecting…'); connect(); } else askCode('');
})();
