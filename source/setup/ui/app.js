'use strict';
// Draws what the program says is there, and passes clicks on. It asks again only while something is going on.
const call = (name, words) => window.__TAURI__.core.invoke(name, words);
const $ = (what) => document.querySelector(what);
const make = (kind, about = {}, ...inside) => {
  const { cls, on, ...rest } = about, node = Object.assign(document.createElement(kind), rest);
  if (cls) node.className = cls;
  if (on) node.addEventListener('click', on);
  node.append(...inside.filter((part) => part !== null && part !== undefined && part !== false));
  return node;
};
const tickMark = () => { const box = make('span', { cls: 'box' }); box.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>'; return box; };
const size = (bytes) => bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
const when = (seconds) => {
  const time = new Date(seconds * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5);
  const clock = time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return days <= 0 ? `today at ${clock}` : days === 1 ? `yesterday at ${clock}` : `on ${time.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
};

const arrived = new Set();
let drawn = null, now = null, shown = '', picked = null, wants = {}, installing = false, asking = null;

const act = async (name, words) => { await call(name, words); refresh(); };

function ask(about) {
  if (asking) return;
  const box = $('#ask'), tick = box.querySelector('.tick');
  box.querySelector('h2').textContent = about.title; box.querySelector('p').textContent = about.text;
  tick.hidden = !about.tick; tick.querySelector('span').textContent = about.tick || ''; tick.querySelector('input').checked = false;
  $('#yes').textContent = about.yes; $('#no').textContent = 'Keep it';
  asking = about; box.showModal(); $('#no').focus();
}
$('#ask').addEventListener('close', () => { const about = asking; asking = null; if (about && $('#ask').returnValue === 'yes') about.go($('#ask input').checked); else if (about && about.no) about.no(); $('#ask').returnValue = ''; });
$('#yes').onclick = () => $('#ask').close('yes'); $('#no').onclick = () => $('#ask').close('');

let gone = false;
const askLeave = () => ask({
  title: 'Remove Frostysuite?', text: 'This takes Frostysuite and Movies off this PC. Clipper also works without it and stays. If you want it gone too, remove it first.', yes: 'Remove', tick: 'Also delete my settings and history',
  go: async (personal) => { gone = true; await act('leave', { personal }); }, no: () => call('stay'),
});

function facts(app) {
  if (app.installed) return app.update ? `Version ${app.version}, ${app.update} is ready` : app.version ? `Version ${app.version}` : 'Installed';
  if (app.can_add) return [app.size && size(app.size), app.version && `version ${app.version}`].filter(Boolean).join(', ');
  return app.why || (now.looking ? 'Looking for it' : 'Cannot be reached right now');
}

const need = (app) => app.need && make('div', { cls: 'need' }, make('span', { textContent: app.need[0] }), make('button', { cls: 'quiet', type: 'button', textContent: app.need[1], on: (event) => { event.preventDefault(); act('page', { id: app.id }); }, disabled: !!now.busy }));
// The icon in the light of its own color. While the app is fetched the icon fills up from below.
const stage = (app) => {
  const work = !!now.busy && now.at === app.id && now.share > 0, waits = !!now.busy && installing && picked.has(app.id) && !app.installed && !work;
  const box = make('div', { cls: `stage${work ? ' filling' : ''}${waits || (!app.installed && !app.can_add && !now.looking) ? ' empty' : ''}` }, make('span', { cls: 'light' }), make('img', { cls: 'under', src: `icons/${app.id}.png`, alt: '', draggable: false }), make('img', { cls: 'over', src: `icons/${app.id}.png`, alt: '', draggable: false }));
  box.style.setProperty('--full', now.share);
  if (arrived.has(app.id)) { arrived.delete(app.id); box.classList.add('landed'); }
  return box;
};
const words = (app) => make('div', { cls: 'words' }, make('h2', { textContent: app.name }), make('p', { cls: 'line', textContent: app.line }), make('p', { cls: 'fact', textContent: facts(app) }));

// Where the app shows up and whether it starts by itself. Before it is there these are only wishes, after that a click changes it right away.
const wish = (app) => wants[app.id] ?? app.choice;
function choices(app, change, off) {
  const now = wish(app), kinds = [['menu', 'Start menu', `A shortcut to ${app.name} in the start menu`], ['desktop', 'Desktop', `A shortcut to ${app.name} on the desktop`], app.startup && ['startup', 'Auto start', `Starts with Windows. ${app.startup}`]].filter(Boolean);
  return make('div', { cls: 'choices' }, ...kinds.map(([key, text, why]) => {
    const button = make('button', { cls: `choice${now[key] ? ' yes' : ''}`, type: 'button', title: why, disabled: off, on: (event) => { event.preventDefault(); event.stopPropagation(); change({ ...now, [key]: !now[key] }); } }, tickMark(), make('span', { textContent: text }));
    button.setAttribute('role', 'switch'); button.setAttribute('aria-checked', !!now[key]); button.setAttribute('aria-label', `${app.name}: ${text}`);
    return button;
  }));
}
const wishes = (app) => choices(app, (choice) => { wants[app.id] = choice; draw(); }, !!now.busy);
const adding = (ids) => ({ ids, choices: Object.fromEntries(now.apps.filter((app) => ids.includes(app.id)).map((app) => [app.id, wish(app)])), all: false });

// The light follows the mouse, and only then anything is painted.
const lit = (card, app) => {
  card.style.setProperty('--tint', app.tint);
  card.addEventListener('pointermove', (event) => { const at = card.getBoundingClientRect(); card.style.setProperty('--x', `${event.clientX - at.x}px`); card.style.setProperty('--y', `${event.clientY - at.y}px`); });
  return card;
};

function pickCard(app) {
  const can = (app.can_add || (now.looking && !app.why)) && !now.busy, on = picked.has(app.id) && !app.installed && (app.can_add || now.looking);
  const box = make('input', { type: 'checkbox', checked: on, disabled: !can || app.installed });
  box.setAttribute('aria-label', app.name);
  box.onchange = () => { if (box.checked) picked.add(app.id); else picked.delete(app.id); draw(); };
  const card = make('label', { cls: `card${on ? ' on' : ''}${app.installed ? ' done' : can ? '' : ' off'}${now.at === app.id ? ' at' : ''}` }, box, tickMark(), stage(app), words(app), app.note && make('p', { cls: `more${app.bad ? ' bad' : ''}`, textContent: app.note }), need(app), !app.installed && app.can_add && wishes(app));
  return lit(card, app);
}

function homeCard(app) {
  const busy = !!now.busy, row = make('div', { cls: 'row' });
  const button = (text, cls, go) => row.append(make('button', { cls, textContent: text, disabled: busy, on: go }));
  if (app.installed) {
    if (app.update) button('Update', 'main', () => act('install', adding([app.id])));
    if (!app.broken) button('Open', app.update ? 'quiet' : 'main', () => act('open', { id: app.id }));
    button('Remove', 'quiet', () => ask({ title: `Remove ${app.name}?`, text: `The app goes, your settings${app.id === 'clipper' ? ' and clips' : ''} stay. You can add it again any time.`, yes: 'Remove', go: () => act('remove', { id: app.id }) }));
  } else if (app.can_add) button('Add', 'main', () => act('install', adding([app.id])));
  if (app.broken && app.can_add) row.prepend(make('button', { cls: 'main', textContent: 'Repair', disabled: busy, on: () => act('install', adding([app.id])) }));
  const note = app.note || (app.broken ? `Files of ${app.name} are missing. Windows Security may have taken them away.` : '');
  return lit(make('div', { cls: 'card' }, stage(app), words(app), note && make('p', { cls: `more${app.bad || app.broken ? ' bad' : ''}`, textContent: note }), need(app), app.installed ? choices(app, (choice) => act('choose', { id: app.id, choice }), busy) : app.can_add && wishes(app), row.childNodes.length > 0 && row), app);
}

function foot() {
  if (now.busy) {
    const part = Math.round(now.part * 100);
    const bar = make('div', { cls: 'bar' }, make('i')); bar.firstChild.style.transform = `scaleX(${now.part})`;
    bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuenow', part);
    return [make('div', { cls: 'work' }, make('p', {}, make('span', { textContent: now.busy }), make('span', { textContent: now.part > 0 ? `${part}%` : '' })), bar), make('button', { cls: 'quiet', textContent: 'Stop', disabled: !now.stop, on: () => call('stop') })];
  }
  if (!now.here) {
    const ids = now.apps.filter((app) => picked.has(app.id) && app.can_add && !app.installed).map((app) => app.id);
    return [make('small', { cls: 'grow', title: now.whole_folder, textContent: `Goes into ${now.folder || 'your programs'}` }), make('button', { cls: 'text', textContent: 'Change', on: async () => { await call('folder'); refresh(); } }), make('button', { cls: 'main big', textContent: 'Install', disabled: !ids.length, on: () => { installing = true; act('install', adding(ids)); } })];
  }
  const some = now.update || now.apps.some((app) => app.update);
  return [
    make('div', { cls: 'grow' }, make('small', { textContent: now.looking ? 'Looking for updates' : now.trouble ? 'Could not look for updates' : `${some ? 'Updates are ready' : 'Everything is up to date'}${now.checked ? `. Looked ${when(now.checked)}` : ''}` }), ' ', make('button', { cls: 'text', textContent: 'Look again', hidden: now.looking || some, on: () => { act('look'); setTimeout(refresh, 80); } })),
    make('button', { cls: 'text', textContent: 'Remove Frostysuite', on: askLeave }),
    some && make('button', { cls: 'main', textContent: 'Update all', on: () => act('install', { ids: now.apps.filter((app) => app.update).map((app) => app.id), choices: {}, all: true }) }),
  ].filter(Boolean);
}

function draw() {
  const first = !now.here;
  picked ??= new Set(now.apps.map((app) => app.id));
  if (gone && !now.busy && !now.here) {
    $('#title').textContent = 'Frostysuite is gone'; $('#lead').textContent = 'You can get it back any time with the same download.'; $('#news').hidden = true; $('#apps').replaceChildren();
    $('#foot').replaceChildren(make('div', { cls: 'grow' }), make('button', { cls: 'main big', textContent: 'Close', on: () => call('close') })); return;
  }
  const picking = first || (installing && !!now.busy);
  $('#title').textContent = picking ? 'Pick your apps' : 'Your apps';
  $('#lead').textContent = picking ? 'One click puts them on this PC. They stay up to date by themselves.' : 'Open, update, add or remove them here.';
  const news = $('#news'), text = now.note || now.trouble || (now.restart ? 'Frostysuite itself is new too. You see it after opening it again.' : '');
  news.className = now.bad || (now.trouble && !now.note) ? 'bad' : ''; news.hidden = !text;
  news.replaceChildren(text, ...(now.restart && !now.note && !now.trouble ? [' ', make('button', { cls: 'text', textContent: 'Open it again now', disabled: !!now.busy, on: () => call('again') })] : now.trouble && !now.looking ? [' ', make('button', { cls: 'text', textContent: 'Try again', on: () => { act('look'); setTimeout(refresh, 80); } })] : []));
  $('#apps').className = `${picking ? 'pick' : ''}${drawn === picking ? ' still' : ''}`; drawn = picking;
  // The keyboard stays where it was when something is drawn anew.
  const old = [...document.querySelectorAll('main button, main input, footer button, footer input')], at = old.indexOf(document.activeElement);
  $('#apps').replaceChildren(...now.apps.map(picking ? pickCard : homeCard));
  $('#foot').replaceChildren(...foot());
  if (at >= 0) { const fresh = document.querySelectorAll('main button, main input, footer button, footer input')[at]; if (fresh) fresh.focus({ preventScroll: true }); }
}

function step() {
  $('.stage.filling')?.style.setProperty('--full', now.share);
  const bar = $('.bar i'); if (!bar) return;
  bar.style.transform = `scaleX(${now.part})`; bar.parentNode.setAttribute('aria-valuenow', Math.round(now.part * 100));
  $('.work p span:last-child').textContent = now.part > 0 ? `${Math.round(now.part * 100)}%` : '';
}

let timer = 0;
async function refresh() {
  clearTimeout(timer);
  const next = await call('view');
  if (now) for (const app of next.apps) if (app.installed && !now.apps.find((old) => old.id === app.id)?.installed) (arrived.add(app.id), delete wants[app.id]);
  now = next;
  if (gone && !next.busy && next.here) gone = false;
  if (!next.busy && installing) installing = false;
  const calm = JSON.stringify({ ...next, part: 0, share: next.share > 0 });
  // While only the bar moves, everything else stays put, so a click on Stop always lands.
  if (calm === shown && next.busy) step(); else if (calm !== shown) { shown = calm; draw(); }
  if (next.leaving && !next.busy && !asking && !gone) askLeave();
  clearTimeout(timer);
  if (next.busy || next.looking) timer = setTimeout(refresh, next.busy ? 150 : 250);
}

$('#min').onclick = () => call('minimize'); $('#close').onclick = () => call('close');
document.addEventListener('contextmenu', (event) => event.preventDefault());
// Something may have changed outside, like Stremio being there now.
addEventListener('focus', () => refresh());
refresh().then(() => document.fonts.ready).then(() => setTimeout(() => call('ready')));
