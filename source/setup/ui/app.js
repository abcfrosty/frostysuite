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
const sign = (path, cls) => { const box = make('span', { cls }); box.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`; return box; };
const YES = 'M5 12.500l4.500 4.500L19 7.500', DOTS = 'M6 12h.01M12 12h.01M18 12h.01';
const size = (bytes) => bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
const when = (seconds) => {
  const time = new Date(seconds * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5);
  const clock = time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return days <= 0 ? `today at ${clock}` : days === 1 ? `yesterday at ${clock}` : `on ${time.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
};

// `adding` are the apps that go in right now, `added` the ones of the last time. `menu` is the app whose dots are open.
let now = null, shown = '', picked = null, wants = {}, adding = null, added = null, menu = null, asking = null, gone = false;

const act = async (name, words) => { await call(name, words); refresh(); };
const button = (cls, textContent, on, disabled = false) => make('button', { cls, type: 'button', textContent, on, disabled });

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

const askLeave = () => ask({
  title: 'Remove Frostysuite?', text: 'This takes Frostysuite and Movies off this PC. Clipper also works without it and stays. If you want it gone too, remove it first.', yes: 'Remove', tick: 'Also delete my settings and history',
  go: async (personal) => { gone = true; await act('leave', { personal }); }, no: () => call('stay'),
});
const askRemove = (app) => ask({ title: `Remove ${app.name}?`, text: `The app goes, your settings${app.id === 'clipper' ? ' and clips' : ''} stay. You can add it again any time.`, yes: 'Remove', go: () => act('remove', { id: app.id }) });

// Where the app shows up and whether it starts by itself. Before it is there these are only wishes, after that a click changes it right away.
const wish = (app) => app.installed ? app.choice : wants[app.id] ?? app.choice;
const add = (ids) => { adding = ids; added = null; menu = null; act('install', { ids, choices: Object.fromEntries(now.apps.filter((app) => ids.includes(app.id)).map((app) => [app.id, wish(app)])), all: false }); };
const update = (ids, all) => act('install', { ids, choices: {}, all });

function dots(app) {
  const open = menu === app.id, choice = wish(app);
  const key = make('button', { cls: 'more', type: 'button', title: 'Options', on: (event) => { event.preventDefault(); event.stopPropagation(); menu = open ? null : app.id; draw(); } }, sign(DOTS));
  key.setAttribute('aria-label', `${app.name}: options`); key.setAttribute('aria-expanded', open);
  if (!open) return [key];
  const kinds = [['menu', 'In the start menu'], ['desktop', 'On the desktop'], app.startup && ['startup', 'Starts with Windows']].filter(Boolean);
  const list = make('div', { cls: 'menu', on: (event) => { event.preventDefault(); event.stopPropagation(); } }, ...kinds.map(([kind, text]) => {
    const item = make('button', { type: 'button', title: kind === 'startup' ? app.startup : '', disabled: !!now.busy, on: () => {
      const next = { ...choice, [kind]: !choice[kind] };
      if (app.installed) act('choose', { id: app.id, choice: next }); else { wants[app.id] = next; draw(); }
    } }, make('span', { textContent: text }), sign(YES));
    item.lastChild.style.flex = 'none'; item.setAttribute('role', 'menuitemcheckbox'); item.setAttribute('aria-checked', !!choice[kind]); item.setAttribute('aria-label', `${app.name}: ${text}`);
    return item;
  }), app.installed && make('hr'), app.installed && make('button', { type: 'button', disabled: !!now.busy, on: () => { menu = null; draw(); askRemove(app); } }, make('span', { textContent: `Remove ${app.name}` })));
  return [key, list];
}

const picture = (app) => make('img', { src: `icons/${app.id}-shot.webp`, alt: '', draggable: false });
const icon = (app) => make('img', { src: `icons/${app.id}.png`, alt: '', draggable: false });
const words = (app, line, bad = false) => make('div', {}, make('h2', { textContent: app.name }), make('p', { cls: bad ? 'bad' : '', textContent: line }));

function pickTile(app) {
  const can = app.can_add || (now.looking && !app.why), on = picked.has(app.id) && can;
  const box = make('input', { type: 'checkbox', checked: on, disabled: !can });
  box.setAttribute('aria-label', app.name);
  box.onchange = () => { if (box.checked) picked.add(app.id); else picked.delete(app.id); draw(); };
  const line = can ? app.line : app.why || 'Cannot be reached right now';
  return make('label', { cls: `app${on ? ' on' : ''}${can ? '' : ' fixed'}` }, box, make('div', { cls: 'shot' }, picture(app)),
    make('div', { cls: 'about' }, icon(app), words(app, line, !can), ...(can ? dots(app) : []), can && sign(YES, 'check')),
    app.note && make('div', { cls: `extra${app.bad ? ' bad' : ''}` }, make('span', { textContent: app.note })));
}

function homeTile(app) {
  const busy = !!now.busy, broken = app.installed && app.broken;
  const shot = app.installed && !broken ? make('button', { cls: 'shot', type: 'button', title: `Open ${app.name}`, disabled: busy && now.at === app.id, on: () => act('open', { id: app.id }) }, picture(app)) : make('div', { cls: 'shot' }, picture(app));
  if (busy && now.at === app.id) { const line = make('div', { cls: 'line' }, make('i')); line.firstChild.style.transform = `scaleX(${now.part})`; shot.append(line); }
  const missing = app.installed && !broken && app.need && app.need.missing;
  const line = broken ? 'Some of its files are missing' : missing ? `Needs ${app.need.name} first` : app.installed ? app.update ? `Version ${app.update} is ready` : app.version ? `Version ${app.version}` : 'Installed' : app.can_add ? app.line : app.why || (now.looking ? 'Looking for it' : 'Cannot be reached right now');
  const keys = broken ? [app.can_add && button('main', 'Repair', () => update([app.id], false), busy)]
    : missing ? [button('main', `Get ${app.need.name}`, () => act('page', { id: app.id }), busy)]
    : app.installed ? [app.update && button('main', 'Update', () => update([app.id], false), busy), button(app.update ? 'quiet' : 'main', 'Open', () => act('open', { id: app.id }), busy)]
      : [app.can_add && button('main', app.bad ? 'Try again' : 'Add', () => add([app.id]), busy)];
  return make('div', { cls: `app${app.installed ? ' on' : ''}` }, shot, make('div', { cls: 'about' }, icon(app), words(app, line, broken), ...keys, ...(app.installed || app.can_add ? dots(app) : [])),
    (app.note || broken) && make('div', { cls: `extra${app.bad || broken ? ' bad' : ''}` }, make('span', { textContent: app.note || 'Windows Security may have taken them away.' })));
}

// The order the program goes through them: the apps, what they need, and last the ones with their own installer.
function parts() {
  const apps = now.apps.filter((app) => adding.includes(app.id));
  const of = (app) => ({ app, name: app.name, done: app.installed, active: now.at === app.id && !now.helping, text: app.bad && !now.helping ? 'Did not work' : app.installed ? 'Installed' : '' });
  const list = [...apps.filter((app) => !app.own).map(of), ...apps.filter((app) => app.need).map((app) => ({ app, need: app.need, name: app.need.name, done: !app.need.missing, active: now.at === app.id && now.helping, text: app.need.missing ? `For ${app.name}` : 'Installed' })), ...apps.filter((app) => app.own).map(of)];
  const at = list.findIndex((part) => part.active);
  return list.map((part, n) => ({ ...part, skipped: !part.done && n < at, text: !part.done && n < at ? part.need ? 'Skipped' : part.text || 'Did not work' : part.text }));
}

function setup() {
  const list = parts(), part = list.find((part) => part.active) ?? list.find((part) => !part.done && !part.skipped) ?? list[0], turn = now.turn && part.need;
  const left = make('ol', { cls: 'parts' }, ...list.map((one) => make('li', { cls: `part${one.done ? ' done' : one === part ? ' now' : ''}${one === part && turn ? ' turn' : ''}${one.skipped ? ' bad' : ''}` }, sign(YES, 'check'), make('div', {}, make('b', { textContent: one.name }), make('small', { textContent: one === part && !one.done ? turn ? 'Your turn' : 'Working on it' : one.text })))));
  if (turn) return make('div', { cls: 'setup' }, left, make('div', { cls: 'turned' }, make('h2', { textContent: `Click through the ${part.name} setup` }), make('p', { textContent: `${part.need.text} Its setup is open in its own window. This goes on by itself when you are done there.` }), button('quiet', 'Skip this', () => call('stop'), !now.stop)));
  const bar = make('div', { cls: 'bar' }, make('i')); bar.firstChild.style.transform = `scaleX(${now.part})`; bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuenow', Math.round(now.part * 100));
  return make('div', { cls: 'setup' }, left, make('div', {}, make('div', { cls: 'shot' }, picture(part.app)), make('div', { cls: 'work' }, make('span', { textContent: now.busy }), make('span', { cls: 'share', textContent: now.part > 0 ? `${Math.round(now.part * 100)}%` : '' })), bar));
}

function foot(mode) {
  const grow = (text, title = '') => make('div', { cls: 'grow', textContent: text, title });
  if (mode === 'gone') return [grow(''), button('main big', 'Close', () => call('close'))];
  if (mode === 'setup') return [grow(now.turn ? '' : 'You can keep using your PC.'), !now.turn && button('quiet', now.helping ? 'Skip this' : 'Stop', () => call('stop'), !now.stop)];
  if (now.busy) return [grow(`${now.busy}${now.part > 0 ? `, ${Math.round(now.part * 100)}%` : ''}`), button('quiet', 'Stop', () => call('stop'), !now.stop)];
  if (mode === 'pick') {
    const list = now.apps.filter((app) => picked.has(app.id) && app.can_add), bytes = list.reduce((sum, app) => sum + (app.size || 0), 0);
    return [make('div', { cls: 'grow', title: now.whole_folder }, `Goes into ${now.folder || 'your programs'} `, !now.here && button('text', 'Change', async () => { await call('folder'); refresh(); })), bytes > 0 && make('span', { textContent: size(bytes) }), button('main big', 'Install', () => add(list.map((app) => app.id)), !list.length)];
  }
  const some = now.update || now.apps.some((app) => app.update), again = button('text', 'Check now', () => { act('look'); setTimeout(refresh, 80); });
  again.hidden = now.looking || some;
  return [make('div', { cls: 'grow' }, `${now.looking ? 'Looking for updates' : now.trouble ? 'Could not look for updates' : some ? 'Updates are ready' : 'Everything is up to date'}${!now.looking && !some && now.checked ? `, checked ${when(now.checked)}` : ''} `, again),
    button('text', 'Remove Frostysuite', askLeave), some && button('main', 'Update all', () => update(now.apps.filter((app) => app.update).map((app) => app.id), true))];
}

function draw() {
  picked ??= new Set(now.apps.map((app) => app.id));
  const mode = gone && !now.busy && !now.here ? 'gone' : adding && now.busy ? 'setup' : now.here && now.apps.some((app) => app.installed) ? 'home' : 'pick';
  const whole = added && now.apps.filter((app) => added.includes(app.id)).every((app) => app.installed && !app.bad && !(app.need && app.need.missing));
  $('#title').textContent = { gone: 'Frostysuite is gone', setup: now.turn ? 'Your turn' : 'Setting it up', home: added ? whole ? 'All set' : 'Almost there' : 'Your apps', pick: 'Choose your apps' }[mode];
  const news = $('#news'), text = mode === 'gone' ? 'The same download brings it back any time.' : mode === 'setup' ? '' : now.note || now.trouble || (now.restart ? 'Frostysuite itself is new too. You see it after opening it again.' : '');
  news.className = mode !== 'gone' && (now.bad || (now.trouble && !now.note)) ? 'bad' : ''; news.hidden = !text;
  news.replaceChildren(text, ...(mode === 'gone' ? [] : now.restart && !now.note && !now.trouble ? [' ', button('text', 'Open it again', () => call('again'), !!now.busy)] : now.trouble && !now.looking ? [' ', button('text', 'Try again', () => { act('look'); setTimeout(refresh, 80); })] : []));
  // The keyboard stays where it was when something is drawn anew.
  const all = 'main button, main input, footer button', at = [...document.querySelectorAll(all)].indexOf(document.activeElement);
  const body = mode === 'gone' ? make('div') : mode === 'setup' ? setup() : make('div', { cls: `apps ${mode}` }, ...now.apps.map(mode === 'pick' ? pickTile : homeTile));
  $('#body').replaceChildren(body);
  $('#foot').replaceChildren(...foot(mode).filter(Boolean));
  if (at >= 0) document.querySelectorAll(all)[at]?.focus({ preventScroll: true });
}

function step() {
  const bar = $('.bar i, .line i'); if (!bar) return;
  bar.style.transform = `scaleX(${now.part})`;
  const share = $('.share'); if (share) { share.textContent = now.part > 0 ? `${Math.round(now.part * 100)}%` : ''; $('.bar').setAttribute('aria-valuenow', Math.round(now.part * 100)); } else $('#foot .grow').textContent = `${now.busy}${now.part > 0 ? `, ${Math.round(now.part * 100)}%` : ''}`;
}

let timer = 0;
async function refresh() {
  clearTimeout(timer);
  now = await call('view');
  for (const app of now.apps) if (app.installed) delete wants[app.id];
  if (gone && !now.busy && now.here) gone = false;
  if (!now.busy && adding) { added = now.apps.some((app) => app.installed) ? adding : null; adding = null; }
  const calm = JSON.stringify({ ...now, part: 0, share: now.share > 0 });
  // While only the bar moves, everything else stays put, so a click on Stop always lands.
  if (calm === shown && now.busy) step(); else if (calm !== shown) { shown = calm; draw(); }
  if (now.leaving && !now.busy && !asking && !gone) askLeave();
  clearTimeout(timer);
  if (now.busy || now.looking) timer = setTimeout(refresh, now.busy ? 150 : 250);
}

$('#min').onclick = () => call('minimize'); $('#close').onclick = () => call('close');
const closeMenu = () => { if (menu) { menu = null; draw(); } };
document.addEventListener('click', closeMenu);
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });
document.addEventListener('contextmenu', (event) => event.preventDefault());
// Something may have changed outside, like Stremio being there now.
addEventListener('focus', () => refresh());
refresh().then(() => document.fonts.ready).then(() => setTimeout(() => call('ready')));
