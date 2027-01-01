"""Drives the real window by mouse and takes pictures of it. Run it only on a desktop nobody sees:

powershell -File tests/hidden.ps1 (see there). Words: folder for the pictures, a finished out/<tag> folder."""

import base64, ctypes, json, os, pathlib, shutil, subprocess, sys, time, urllib.request, winreg

import websocket

sys.path.insert(0, str(pathlib.Path(__file__).parent)); from stand_in import GitHub; from made import fake

HERE = pathlib.Path(__file__).parent; QUIET = 0x08000000; base = (HERE.parent / 'test-run-window').resolve(); pictures = pathlib.Path(sys.argv[1]).resolve(); made = pathlib.Path(sys.argv[2]).resolve()

shutil.rmtree(base, ignore_errors=True); (base / 'Downloads').mkdir(parents=True); pictures.mkdir(exist_ok=True)

root = base / 'Programs/Frostysuite'; hub = GitHub(); KEY = f'FrostysuiteTest-{os.getpid()}'; user = ctypes.windll.user32; bad = []; trouble = []

env = {**os.environ, 'FROSTY_SETUP_BASE': str(base), 'FROSTY_SETUP_KEY': KEY, 'FROSTY_SETUP_PORT': '47952', 'FROSTY_SETUP_SERVER': hub.address, 'APPDATA': str(base / 'appdata'), 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS': '--remote-debugging-port=47953'}

shutil.copy(fake(base), base / 'fake.exe')

def check(name, good, seen=''): print(('ok    ' if good else 'WRONG ') + name + ('' if good else f'   {seen}'), flush=True); good or bad.append(name)

def until(test, most=20):

    end = time.time() + most

    while time.time() < end:

        try:

            if value := test(): return value

        except Exception: pass

        time.sleep(.05)

class Window:

    def __init__(self, exe, *words):

        began = time.time(); self.process = subprocess.Popen([str(exe), *words], env=env, creationflags=QUIET, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); self.connect(began)

    def connect(self, began):

        until(lambda: user.IsWindowVisible(user.FindWindowW('FrostysuiteWindow', None))); self.shown = time.time() - began

        page = until(lambda: [p for p in json.load(urllib.request.urlopen('http://127.0.0.1:47953/json', timeout=2)) if p['type'] == 'page'][0])

        self.socket = websocket.create_connection(page['webSocketDebuggerUrl'], suppress_origin=True, timeout=20); self.count = 0; self.tell('Runtime.enable'); self.tell('Log.enable')

    def tell(self, method, **words):

        self.count += 1; self.socket.send(json.dumps({'id': self.count, 'method': method, 'params': words}))

        while True:

            answer = json.loads(self.socket.recv())

            if answer.get('method') == 'Runtime.exceptionThrown' or (answer.get('method') == 'Log.entryAdded' and answer['params']['entry']['level'] == 'error'): trouble.append(json.dumps(answer['params'])[:300])

            if answer.get('id') == self.count: return answer.get('result', answer)

    def js(self, text): return self.tell('Runtime.evaluate', expression=text, awaitPromise=True, returnByValue=True)['result'].get('value')

    def words(self): return self.js('document.body.innerText')

    def click(self, what):  # by the words on it, with a real mouse press at its middle

        spot = until(lambda: self.js(f"(()=>{{const l=[...document.querySelectorAll('button,label,input')].filter(n=>(n.innerText||n.ariaLabel||'').trim().startsWith({json.dumps(what)})&&!n.disabled&&n.offsetParent!==null&&(!document.querySelector('dialog[open]')||n.closest('dialog')));l[0]?.scrollIntoView({{block:'nearest'}});const r=l[0]?.getBoundingClientRect();return r&&[r.x+r.width/2,r.y+Math.min(r.height/2,60)]}})()"), 6)

        if not spot: raise SystemExit(f'nothing to click: {what}\n{self.words()}')

        for kind in ('mousePressed', 'mouseReleased'): self.tell('Input.dispatchMouseEvent', type=kind, x=spot[0], y=spot[1], button='left', clickCount=1)

    def press(self, name):  # by its name, for buttons several apps have
        spot = until(lambda: self.js(f"(()=>{{const b=[...document.querySelectorAll('button')].find(b=>b.ariaLabel==={json.dumps(name)}&&!b.disabled);if(!b)return null;b.scrollIntoView({{block:'nearest'}});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}})()"), 8)
        if not spot: raise SystemExit(f'nothing to press: {name}\n{self.words()}')
        for kind in ('mousePressed', 'mouseReleased'): self.tell('Input.dispatchMouseEvent', type=kind, x=spot[0], y=spot[1], button='left', clickCount=1)

    def picture(self, name): time.sleep(.35); (pictures / name).write_bytes(base64.b64decode(self.tell('Page.captureScreenshot', format='png')['data']))

    def until(self, text, most=20): return until(lambda: text in self.words(), most)

def stremio(): (base / 'Programs/Stremio').mkdir(parents=True); shutil.copy(base / 'fake.exe', base / 'Programs/Stremio/stremio-shell-ng.exe')

w = None

try:

    clip = (base / 'fake.exe').read_bytes(); clip += b'\0' * (15894528 - len(clip)); part = ('2.0.2', 'Clipper.exe', clip)

    start = base / 'Downloads/Frostysuite.exe'; shutil.copy(HERE.parent / 'target/debug/Frostysuite.exe', start)

    (base / 'Games').mkdir(); env['FROSTY_SETUP_PICK'] = str(base / 'Games'); w = Window(start); del env['FROSTY_SETUP_PICK']; print(f'      window after {w.shown:.2f} s'); check('not out yet, said calmly', w.until('Not available yet'), w.words()); w.picture('test-not-yet.png'); check('goes into the usual folder', 'Goes into your programs' in w.words()); w.click('Change'); check('or into a picked one', w.until('Games \u203a Frostysuite'), w.words())

    w.js("window.__TAURI__.core.invoke('page',{id:'movies'})"); w.js("dispatchEvent(new Event('focus'))"); check('Stremio does not answer: its page opens instead', until(lambda: (base / 'page.txt').read_text() == 'https://www.stremio.com/downloads') and w.until('could not be fetched'), w.words()); check('nothing is installed by only looking', not (root / 'Frostysuite.exe').exists()); w.click('Close'); check('closes', until(lambda: w.process.poll() is not None))

    # From here on there is a release

    pack, suite = (made / 'Movies.pack').read_bytes(), (HERE.parent / 'target/debug/Frostysuite.exe').read_bytes()

    hub.release('a1', {'suite': ('1.0.0', 'Frostysuite.exe', suite), 'movies': ('1.0.0', 'Movies.pack', pack), 'clipper': part}); '--film' in sys.argv and stremio()
    import hashlib; hub.need = (base / 'fake.exe').read_bytes(); env['FROSTY_SETUP_NEED'] = f'{len(hub.need)} {hashlib.sha256(hub.need).hexdigest()}'

    w = Window(start); print(f'      window after {w.shown:.2f} s'); w.until('50 MB'); w.picture('1-pick.png')

    if '--film' in sys.argv:  # a moving picture of a whole install, for the page on GitHub
        frames, begin = [], time.time(); hub.trouble = {'slow': .0045}; pressed = end = None
        while (now := time.time() - begin) < 40 and (not end or now < end + 1.8):
            frames.append((now, base64.b64decode(w.tell('Page.captureScreenshot', format='jpeg', quality=94)['data'])))
            if not pressed and now > 1: w.click('Install'); pressed = now
            if pressed and not end and now > pressed + 1 and 'All set' in w.words(): end = now
        folder = pictures / 'film'; folder.mkdir(exist_ok=True); listed = []
        for n, (at, data) in enumerate(frames): (folder / f'{n:04}.jpg').write_bytes(data); listed.append(f"file '{n:04}.jpg'\nduration {max(.001, (frames[n + 1][0] if n + 1 < len(frames) else at + 1) - at):.4f}")
        (folder / 'list.txt').write_text('\n'.join(listed)); print(len(frames), 'pictures in', round(frames[-1][0], 1), 's'); raise SystemExit
    ticked = lambda app: w.js(f"[...document.querySelectorAll('.menu [aria-checked=true]')].map(b=>b.ariaLabel).filter(t=>t.startsWith('{app}')).map(t=>t.split(': ')[1]).join()")
    many = lambda: w.js("document.querySelectorAll('.app.on').length")
    seen = w.words(); check('the first screen only asks what to install', not any(t in seen for t in ('Get ', 'start menu', 'Starts with', 'Remove', 'Version', 'Open')), seen); check('and has few words', len(seen.split()) < 45, len(seen.split()))
    w.press('Movies: options'); check('the choices start out sensible', ticked('Movies') == 'In the start menu,On the desktop', ticked('Movies')); w.press('Clipper: options'); check('for both', ticked('Clipper') == 'In the start menu,On the desktop,Starts with Windows', ticked('Clipper')); w.picture('test-options.png')
    w.press('Clipper: On the desktop'); w.press('Clipper: Starts with Windows'); check('a choice can be changed without unticking the app', ticked('Clipper') == 'In the start menu' and many() == 2, ticked('Clipper'))
    w.tell('Input.dispatchKeyEvent', type='keyDown', key='Escape', code='Escape', windowsVirtualKeyCode=27); check('Esc closes them', w.js("!document.querySelector('.menu')"))
    w.click('Clipper'); check('one app can be left out', many() == 1); w.click('Clipper'); check('and taken back in', many() == 2)

    hub.trouble = {'slow': .012}; w.click('Install'); w.until('Downloading Movies'); time.sleep(3); w.picture('2-installing.png'); w.click('Stop'); check('Stop stops', w.until('Stopped.'), w.words()); check('and nothing half is left', not (root / 'movies').exists() and not list((root / '.frostysuite/new').glob('*.half'))); w.picture('test-stopped.png')

    hub.trouble = {}; check('and it is back where it began', w.until('Choose your apps') and 'Change' not in w.words(), w.words()); w.click('Install'); check('it says when it is their turn', w.until('Click through the Stremio setup', 40), w.words()); w.picture('5-stremio.png'); check('Movies is in by then', (root / 'movies/app/index.html').exists())
    check('OBS Studio is next, by itself', w.until('Click through the OBS Studio setup'), w.words()); w.picture('6-obs.png')
    check('then Clipper', until(lambda: (base / 'Programs/Clipper/Clipper.exe').exists())); check('and it is done', w.until('All set', 40), w.words()); w.picture('7-done.png')
    check('OBS Studio was there before Clipper', 'in time' in (base / 'log.txt').read_text()); check('nothing is missing', (base / 'Programs/Stremio/stremio-shell-ng.exe').exists() and (base / 'Program Files/obs-studio/bin/64bit/obs64.exe').exists() and 'Get ' not in w.words(), w.words()); check('their setups are gone again', until(lambda: not list((root / '.frostysuite/new').glob('*Setup.exe')))); check('Clipper has its version', 'Version 2.0.2' in w.words())
    check('an app shows few things', w.js("[...document.querySelectorAll('.app')].every(a=>a.innerText.trim().split('\\n').filter(Boolean).length<=3)"), w.words())

    # Somebody skips OBS Studio, and gets it later
    shutil.rmtree(base / 'Program Files'); w.js("dispatchEvent(new Event('focus'))"); check('a missing OBS Studio is one clear button', w.until('Needs OBS Studio first') and 'Get OBS Studio' in w.words(), w.words()); w.picture('test-need.png')
    (base / 'skip-obs').write_text(''); w.click('Get OBS Studio'); until(lambda: 'setup is open' in w.words()); w.picture('test-need-open.png'); w.click('Stop'); check('it can be left', until(lambda: 'setup is open' not in w.words())); (base / 'skip-obs').unlink()
    w.click('Get OBS Studio'); check('and done after all', until(lambda: 'Get OBS' not in w.words(), 30), w.words())

    # Update, from the installed one

    w.click('Close'); until(lambda: w.process.poll() is not None); hub.release('a2', {'suite': ('1.0.0', 'Frostysuite.exe', suite, 'a1'), 'movies': ('1.1.0', 'Movies.pack', pack), 'clipper': (*part, 'a1')})

    w = Window(start); print(f'      window after {w.shown:.2f} s (download hands over to the installed one)'); check('the download handed over', until(lambda: w.process.poll() is not None)); check('an update is shown', w.until('Version 1.1.0 is ready'), w.words()); w.picture('3-home.png')

    again = subprocess.Popen([str(root / 'Frostysuite.exe'), '--uninstall'], env=env, creationflags=QUIET); check('a second start ends by itself', until(lambda: again.poll() is not None))

    w.js("dispatchEvent(new Event('focus'))"); check('and asks in the open window', w.until('Remove Frostysuite?'), w.words()); w.picture('4-remove.png'); w.click('Keep it'); w.click('Update'); check('updated', w.until('Version 1.1.0', 40), w.words()); check('up to date', w.until('Everything is up to date'), w.words()); w.picture('test-home.png')

    (root / 'movies/movies.ico').unlink(); w.js("dispatchEvent(new Event('focus'))"); check('missing files are noticed', w.until('Some of its files are missing'), w.words()); w.picture('test-repair.png'); w.click('Repair'); check('and repaired', until(lambda: (root / 'movies/movies.ico').exists() and 'Everything is up to date' in w.words() and 'missing' not in w.words(), 40), w.words()); w.picture('test-home.png')

    check('no military time', not __import__('re').search(r'\b(1[3-9]|2[0-3]):\d\d', w.words())); check('nothing went wrong in the page', not trouble, trouble)

    w.click('Remove Frostysuite'); w.click('Remove'); check('gone', w.until('Frostysuite is gone'), w.words()); w.click('Close'); gone = until(lambda: not root.exists(), 40); check('and nothing is left of it', gone, list(root.rglob('*'))[:9] if root.exists() else '')
    if not gone: print('window process', w.process.poll()); print(subprocess.run(['powershell', '-NoProfile', '-c', "Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'test-run-window|Frostysuite-end' } | % { '' + $_.ProcessId + ' ' + $_.ParentProcessId + ' ' + $_.Name + ' ' + $_.CommandLine.Substring(0, [Math]::Min(220, $_.CommandLine.Length)) }"], capture_output=True, text=True, creationflags=QUIET).stdout); print([p.name for p in base.iterdir()]); print((base / 'end.txt').read_text() if (base / 'end.txt').exists() else 'no word from the last helper')

except SystemExit as error:
    if error.code: check('clicking', False, error)  # filming ends here on purpose

finally:

    subprocess.run(['powershell', '-NoProfile', '-c', f"Get-CimInstance Win32_Process | ? ExecutablePath -like '{base}\\*' | %{{Stop-Process -Id $_.ProcessId -Force}}"], creationflags=QUIET)

    try: winreg.DeleteKey(winreg.HKEY_CURRENT_USER, 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + KEY)

    except OSError: pass

    time.sleep(2); shutil.rmtree(base, ignore_errors=True)

print('ALL GOOD' if not bad else f'{len(bad)} WRONG: {bad}')

