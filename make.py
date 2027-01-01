"""Writes every page and banner from apps/<id>/app.json. Words: nothing, or --notes <release folder>, --view <folder> (pictures of the pages as GitHub shows them), or --look (only pages, no banners)."""
import base64, html, json, pathlib, re, subprocess, sys, tempfile, time, urllib.request
HERE = pathlib.Path(__file__).resolve().parent; SETUP = HERE.parent / 'setup'; REPO = 'https://github.com/abcfrosty/frostysuite'
GET = f'{REPO}/releases/latest/download/Frostysuite.exe'
NAMES = ['name', 'line', 'tint', 'version', 'about', 'install', 'can', 'demo', 'pictures', 'know', 'licence']

def stop(text): sys.exit(f'Stopped: {text}')

def installer():
    """The apps as the installer knows them, in its order."""
    text = (SETUP / 'src/apps.rs').read_text('utf8')
    return {m[1]: {'name': m[2], 'line': m[3], 'tint': m[4]} for m in re.finditer(r'id: "(\w+)", name: "([^"]+)", line: "([^"]+)", tint: "(#\w+)"', text)}

def changes(folder):
    found = re.findall(r'^## ([\d.]+)\s*\n(.*?)(?=^## |\Z)', (folder / 'changes.md').read_text('utf8'), re.M | re.S)
    return [(version, text.strip()) for version, text in found]

def read(out=True):
    apps = {}
    for id, known in installer().items():
        folder = HERE / 'apps' / id
        if not (folder / 'app.json').is_file(): stop(f'{known["name"]} is in the installer, but apps/{id}/app.json is missing.')
        app = json.loads((folder / 'app.json').read_text('utf8'))
        for name in NAMES:
            if name not in app: stop(f'apps/{id}/app.json has no "{name}".')
        for name, value in known.items():
            if app[name] != value: stop(f'{id}: "{name}" is "{app[name]}" here and "{value}" in the installer.')
        for picture in [app['demo'], *app['pictures']]:
            if not (folder / 'pictures' / picture['file']).is_file(): stop(f'apps/{id}/pictures/{picture["file"]} is missing.')
        app['changes'] = changes(folder)
        # While a release is made, changes.md is ahead of the pages. Once it is out they have to agree.
        if out and app['version'] and (not app['changes'] or app['changes'][0][0] != app['version']): stop(f'{id}: changes.md does not begin with version {app["version"]}.')
        apps[id] = app
    return apps

def write(path, text): path.write_text(text.strip() + '\n', 'utf8', newline='\n')
def button(up, alt='Download Frostysuite'): return f'<p align="center"><a href="{GET}"><img src="{up}art/download.png" width="270" alt="{alt}"></a></p>'
WARNING = 'Windows may warn you the first time, because the apps are not signed yet. Click **More info**, then **Run anyway**. If Windows Security removes a file, that is a guess about a program it has not seen before. The full source of Frostysuite and Movies is here to check. If you trust it, allow the file under **Protection history** and press Install again.'

def front(apps):
    out = any(app['version'] for app in apps.values())
    parts = '\n\n'.join(f'''<p align="center"><a href="apps/{id}"><img src="art/{id}.png" alt="{html.escape(app["name"])}: {html.escape(app["line"])}"></a></p>

<p align="center">{html.escape(app["about"], quote=False)}</p>

<p align="center"><a href="apps/{id}"><img src="apps/{id}/pictures/{app["demo"]["file"]}" width="100%" alt="{html.escape(app["demo"]["text"])}"></a></p>

<p align="center"><a href="apps/{id}"><img src="art/more-{id}.png" height="46" alt="More about {html.escape(app["name"])}"></a></p>

<br>''' for id, app in apps.items())
    news = '\n\n'.join(f'**{app["name"]} {app["changes"][0][0]}**\n{app["changes"][0][1]}' for app in apps.values() if app['version'])
    write(HERE / 'README.md', f'''
<p align="center"><img src="art/frostysuite.png" alt="Frostysuite. Fast, clean apps for Windows. One installer, always up to date."></p>

{button('') if out else '<p align="center"><img src="art/soon.png" height="62" alt="The first release is on its way"></p>'}

<br>

{parts}

<p align="center"><img src="art/one.png" alt="One installer for everything"></p>

<p align="center">Open <b>Frostysuite.exe</b>, choose what you want, done. Your apps stay up to date by themselves,<br>and you add or remove them any time in the same window.</p>

<p align="center"><img src="art/installer.webp" width="82%" alt="The installer: choose the apps, press Install, and it goes through everything they need"></p>

<p align="center"><img src="art/facts.png" alt="Opens right away. Almost no load on your PC. Nothing is collected. Every download is checked."></p>

{WARNING}
{f"{chr(10)}## New{chr(10)}{chr(10)}{news}{chr(10)}{chr(10)}[All releases]({REPO}/releases){chr(10)}" if news else ''}''')

def page(id, app):
    first, more = app['demo'], app['pictures']
    shown = lambda picture, width: f'<img src="pictures/{picture["file"]}" width="{width}" alt="{html.escape(picture["text"])}">'
    grid = ''.join(f'<tr>{"".join(f"<td width=50% align=center>{shown(p, chr(49) + "00%")}<br><sub>{html.escape(p["text"])}</sub></td>" for p in more[at:at + 2])}</tr>\n' for at in range(0, len(more), 2))
    words = '. '.join(f'{part["name"]}: {", ".join(part["points"])}' for part in app['can'])
    can = '\n\n'.join(f'**{part["name"]}**\n' + '\n'.join(f'- {point}' for point in part['points']) for part in app['can'])
    keys = '\n\n## Keys\n\n| What | Key |\n|---|---|\n' + '\n'.join(f'| {key["does"]} | **{key["key"]}** |' for key in app['keys']) if app.get('keys') else ''
    steps = '\n'.join(f'{n}. {step}' for n, step in enumerate([f'Download [Frostysuite]({GET}) and open it.' if app['version'] else 'Download Frostysuite (coming with the first release) and open it.', *app['install']], 1))
    write(HERE / 'apps' / id / 'README.md', f'''
<p align="center"><img src="../../art/{id}.png" alt="{html.escape(app["name"])}: {html.escape(app["line"])}"></p>

<p align="center">{html.escape(app["about"], quote=False)}</p>

{button('../../', f'Get {app["name"]} with Frostysuite') if app['version'] else '<p align="center"><img src="../../art/soon.png" height="62" alt="The first release is on its way"></p>'}

<p align="center">{shown(first, "100%")}</p>
{f"{chr(10)}<table>{chr(10)}{grid}</table>{chr(10)}" if grid else ''}
<p align="center"><img src="../../art/{id}-can.png" alt="{html.escape(words)}"></p>

<details><summary>The same as text</summary>

{can}{keys}

</details>

## Install

{steps}

{WARNING}

## Good to know

{chr(10).join(f"- {point}" for point in app["know"])}

<sub>{app["licence"]}</sub>

<p align="center"><a href="../../">All apps of Frostysuite</a> &nbsp;·&nbsp; <a href="changes.md">What changed</a></p>
''')

def notes(folder, apps):
    folder = pathlib.Path(folder); made = json.loads((folder / 'suite.json').read_text('utf8')); tag = folder.name; parts = made['parts']
    said, still = [], []
    for id, app in apps.items():
        part = parts.get(id)
        if not part: continue
        if part['release'] != tag: still.append(f'{app["name"]} {part["version"]}'); continue
        text = dict(app['changes']).get(part['version']) or stop(f'apps/{id}/changes.md says nothing about version {part["version"]}.')
        said.append(f'## {app["name"]} {part["version"]}\n\n{text}')
    suite = parts['suite']
    if suite['release'] == tag:
        text = dict(re.findall(r'^## ([\d.]+)\s*\n(.*?)(?=^## |\Z)', (HERE / 'changes.md').read_text('utf8'), re.M | re.S)).get(suite['version']) or stop(f'changes.md says nothing about Frostysuite {suite["version"]}.')
        said.insert(0, f'## Frostysuite {suite["version"]}\n\n{text.strip()}')
    write(folder / 'notes.md', '\n\n'.join(said) + (f'\n\nNot changed: {", ".join(still)}.' if still else '') + '\n\n---\n\n**New here?** Get `Frostysuite.exe` below, open it and choose what you want. **Already have it?** Nothing to do, it updates by itself.\n\nThe other files are what the installer fetches. ' + WARNING)
    print(f'Wrote {folder / "notes.md"}')

# Banners, painted by a hidden browser from the same look as the installer
STYLE = (HERE / 'art.css')
def file(path): return f'data:image/{path.suffix[1:]};base64,{base64.b64encode(path.read_bytes()).decode()}'
class Painter:
    """One hidden browser for all pictures. Many at the same time kept each other from starting."""
    def __enter__(self):
        import websocket
        self.at = tempfile.TemporaryDirectory(ignore_cleanup_errors=True); folder = pathlib.Path(self.at.name)
        self.edge = subprocess.Popen(['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '--headless=new', '--inprivate', '--disable-sync', '--no-first-run', '--disable-features=msImplicitSignin', '--hide-scrollbars', '--allow-file-access-from-files', '--remote-debugging-port=0', f'--user-data-dir={folder / "profile"}', 'about:blank'], creationflags=0x08000000, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        port, end = folder / 'profile/DevToolsActivePort', time.time() + 40
        while not (port.is_file() and port.read_text()):
            if time.time() > end: self.edge.kill(); stop('The hidden browser did not start. Try again.')
            time.sleep(.1)
        pages = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port.read_text().split()[0]}/json', timeout=10))
        self.socket = websocket.create_connection(next(page['webSocketDebuggerUrl'] for page in pages if page['type'] == 'page'), suppress_origin=True, timeout=30); self.count = 0
        self.tell('Emulation.setDefaultBackgroundColorOverride', color={'r': 0, 'g': 0, 'b': 0, 'a': 0}); return self
    def __exit__(self, *_):
        try: self.tell('Browser.close')
        except Exception: pass
        try: self.edge.wait(10)
        except subprocess.TimeoutExpired: self.edge.kill()
        self.at.cleanup()
    def tell(self, method, **words):
        self.count += 1; self.socket.send(json.dumps({'id': self.count, 'method': method, 'params': words}))
        while (answer := json.loads(self.socket.recv())).get('id') != self.count: pass
        return answer.get('result', answer)
    def page(self, address, width, height, out, whole=False):
        """whole: as tall as what is on the page."""
        self.tell('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=False); self.tell('Page.navigate', url=address)
        ready = "(async()=>{while(document.readyState!=='complete'||location.href==='about:blank')await new Promise(r=>setTimeout(r,30));await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>0)));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return Math.ceil(document.body.lastElementChild.getBoundingClientRect().bottom)})()"
        tall = None
        for _ in range(100):  # the page changes under the question at first
            answer = self.tell('Runtime.evaluate', expression=ready, awaitPromise=True, returnByValue=True); tall = answer.get('result', {}).get('value')
            if tall and self.tell('Runtime.evaluate', expression='location.href', returnByValue=True)['result']['value'] == address: break
            time.sleep(.05)
        if whole: self.tell('Emulation.setDeviceMetricsOverride', width=width, height=tall, deviceScaleFactor=1, mobile=False); height = tall
        pathlib.Path(out).write_bytes(base64.b64decode(self.tell('Page.captureScreenshot', format='png', clip={'x': 0, 'y': 0, 'width': width, 'height': height, 'scale': 1})['data']))
    def paint(self, name, width, height, body, whole=False):
        page = pathlib.Path(self.at.name) / f'{name}.html'; tall = '' if whole else f';height:{height}px'
        page.write_text(f'<!doctype html><meta charset=utf-8><style>@font-face{{font-family:Jakarta;src:url({(SETUP / "ui/PlusJakartaSans.ttf").as_uri()});font-weight:200 800}}{STYLE.read_text("utf8")}html,body{{width:{width}px{tall}}}</style>{body}', 'utf8')
        self.page(page.as_uri(), width, height, HERE / 'art' / f'{name}.png', whole)

def banners(apps):
    icon = lambda id: file(SETUP / f'ui/icons/{id}.png'); jobs = []
    shot = lambda id, place: f'<img class="shot {place}" src="{file(SETUP / f"ui/icons/{id}-shot.webp")}">'; first = list(apps)
    jobs.append(('frostysuite', 1600, 520, f'<div class=wide><div class=say><h1>Frostysuite</h1><p>Fast, clean apps for Windows.<br>One installer, always up to date.</p></div>{shot(first[1], "back") + shot(first[0], "front") if len(first) > 1 else shot(first[0], "one")}</div>'))
    for id, app in apps.items():
        about = f'<h1>{html.escape(app["name"])}</h1><p>{html.escape(app["line"])}</p>'
        jobs.append((id, 1600, 440, f'<div class=wide><div class=say><img src="{icon(id)}">{about}</div>{shot(id, "one")}</div>'))
        plain = lambda text: html.escape(re.sub(r'`|\*\*|\[(.+?)\]\(.+?\)', lambda m: m[1] or '', text))
        cards = [f'<div><b>{html.escape(part["name"])}</b>' + ''.join(f'<p>{plain(point)}</p>' for point in part['points']) + '</div>' for part in app['can']]
        if app.get('keys'): cards.append('<div><b>Keys</b>' + ''.join(f'<p class=key>{html.escape(key["does"])}<i>{" ".join(f"<kbd>{html.escape(one)}</kbd>" for one in key["key"].split(" + "))}</i></p>' for key in app['keys']) + '</div>')
        jobs.append((f'{id}-can', 1600, 2000, f'<div class=can style="--tint:{app["tint"]}">{"".join(cards)}</div>', True))
        jobs.append((f'more-{id}', 560, 112, f'<div class="soon" style="--tint:{app["tint"]}">More about {html.escape(app["name"])} <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></div>'))
    jobs.append(('download', 540, 124, '<div class=get><svg viewBox="0 0 24 24"><path d="M12 4v11m-5-5l5 5 5-5M5 20h14"/></svg>Download Frostysuite</div>'))
    jobs.append(('soon', 780, 112, '<div class=soon style="--tint:#9adcff"><i></i>The first release is on its way</div>'))
    jobs.append(('one', 1600, 250, '<div class=title><h1>One installer for everything</h1></div>'))
    facts = [('M13 3L5 14h6l-1 7 8-11h-6z', 'Opens right away', 'No splash screen, no waiting'), ('M4 14a8 8 0 1116 0M12 14l4-5', 'Almost no load', 'Your PC stays free for the rest'), ('M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4', 'Nothing collected', 'No account of ours, no tracking'), ('M20 12a8 8 0 11-2.5-5.8M20 3v4h-4', 'Safe updates', 'Checked first, and the old one stays if it fails')]
    jobs.append(('facts', 1600, 280, '<div class=facts>' + ''.join(f'<div><svg viewBox="0 0 24 24"><path d="{path}"/></svg><b>{name}</b><span>{line}</span></div>' for path, name, line in facts) + '</div>'))
    with Painter() as painter:
        for job in jobs: painter.paint(*job)

def view(folder, apps):
    """The pages like GitHub shows them, as pictures. GitHub itself turns the text into a page."""
    folder = pathlib.Path(folder).resolve(); folder.mkdir(parents=True, exist_ok=True)
    with Painter() as painter:
        for name, text in {'front': HERE / 'README.md', **{id: HERE / 'apps' / id / 'README.md' for id in apps}}.items():
            body = subprocess.run(['gh', 'api', 'markdown', '--method', 'POST', '--input', '-'], input=json.dumps({'text': text.read_text('utf8'), 'mode': 'gfm'}).encode(), capture_output=True, creationflags=0x08000000, timeout=30).stdout.decode('utf8')
            page = folder / f'{name}.html'; page.write_text(f'<!doctype html><base href="{text.parent.as_uri()}/"><meta charset=utf-8><style>body{{background:#0d1117;color:#f0f6fc;font:16px/1.5 "Segoe UI";margin:0;padding:32px;width:830px}}img{{max-width:100%}}a{{color:#4493f8}}h2{{border-bottom:1px solid #3d444d;padding-bottom:.3em}}table{{border-collapse:collapse}}td,th{{border:1px solid #3d444d;padding:6px 13px}}</style><main>{body}</main>', 'utf8')
            painter.page(page.as_uri(), 894, 900, folder / f'{name}.png', True)

apps = read(out=not {'--notes', '--released'} & set(sys.argv))
if '--view' in sys.argv: view(sys.argv[sys.argv.index('--view') + 1], apps); sys.exit()
if '--released' in sys.argv:  # the release is out: its versions go onto the pages
    parts = json.loads((pathlib.Path(sys.argv[sys.argv.index('--released') + 1]) / 'suite.json').read_text('utf8'))['parts']
    for id in apps:
        if id not in parts: continue
        place = HERE / 'apps' / id / 'app.json'; app = json.loads(place.read_text('utf8')); app['version'] = parts[id]['version']; write(place, json.dumps(app, ensure_ascii=False, indent=2))
    apps = read()
if '--notes' in sys.argv: notes(sys.argv[sys.argv.index('--notes') + 1], apps); sys.exit()
if '--look' not in sys.argv: banners(apps)
front(apps)
for id, app in apps.items(): page(id, app)
print(f'Pages for {", ".join(app["name"] for app in apps.values())} are written.')
