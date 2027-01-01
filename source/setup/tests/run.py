"""Tries everything the installer does, in a folder of its own, against a stand-in for GitHub. Nothing shows on the screen.
Needs a test build first: cargo build. Then: python tests/run.py"""
import json, os, pathlib, shutil, subprocess, sys, tempfile, time, winreg
from stand_in import GitHub, pack
from made import fake
HERE = pathlib.Path(__file__).parent; EXE = HERE.parent / 'target/debug/Frostysuite.exe'; QUIET = 0x08000000
base = pathlib.Path(tempfile.mkdtemp(prefix='test-run-', dir=HERE.parent)).resolve()
KEY = f'FrostysuiteTest-{os.getpid()}'; UNINSTALL = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\'
root = base / 'Programs/Frostysuite'; hub = GitHub(); bad = []
env = {**os.environ, 'FROSTY_SETUP_BASE': str(base), 'FROSTY_SETUP_KEY': KEY, 'FROSTY_SETUP_PORT': '47951', 'FROSTY_SETUP_SERVER': hub.address}
OLD = fake(base, '2.0.0').read_bytes(); shutil.copy(fake(base), base / 'fake.exe'); FAKE = (base / 'fake.exe').read_bytes()
def run(*words, exe=EXE, **more):
    said = base / 'said.txt'  # a file, because programs it leaves running would keep a pipe open
    with open(said, 'w') as out: code = subprocess.run([str(exe), *words], env={**env, **{f'FROSTY_SETUP_{k}': v for k, v in more.items()}}, stdin=subprocess.DEVNULL, stdout=out, stderr=out, creationflags=QUIET, timeout=60).returncode
    return code, said.read_text().strip()
def start(exe, *words): return subprocess.Popen([str(exe), *words], env=env, creationflags=QUIET, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def check(name, good, seen=''): print(('ok    ' if good else 'WRONG ') + name + ('' if good else f'   {seen}'), flush=True); good or bad.append(name)
def state(): return json.loads((root / '.frostysuite/installed.json').read_text())
def version(): return state()['apps'].get('movies', {}).get('version')
def whole(n):  # every file of this version and nothing else
    want = {'companion/frosty-companion.exe', 'companion/tunnel/cloudflared.exe', 'movies/movies.ico', 'movies/app/index.html', f'movies/app/only{n}.js'}
    have = {p.relative_to(root).as_posix() for f in ('companion', 'movies') for p in (root / f).rglob('*') if p.is_file()}
    return have == want and (root / 'movies/app/index.html').read_text() == f'movies {n}' and version() == n and not (root / '.frostysuite/swap.json').exists() and not any((root / '.frostysuite/old').glob('*') if (root / '.frostysuite/old').exists() else [])
def movies(n, **extra): return pack({'companion/frosty-companion.exe': FAKE, 'companion/tunnel/cloudflared.exe': b'c' * 9000, 'movies/movies.ico': (HERE.parent / 'icons/icon.ico').read_bytes(), 'movies/app/index.html': f'movies {n}', f'movies/app/only{n}.js': os.urandom(900_000), **extra})
def suite(n): return EXE.read_bytes() + f'\nversion {n}'.encode()
def log(): p = base / 'log.txt'; t = p.read_text() if p.exists() else ''; p.unlink(missing_ok=True); return t
def running(path): return subprocess.run(['powershell', '-NoProfile', '-c', f"(Get-CimInstance Win32_Process | ? ExecutablePath -eq '{path}').ProcessId"], capture_output=True, text=True, creationflags=QUIET).stdout.split()
def look(app): a = json.loads(run('--do', 'look', app)[1]); return a['menu'], a['desktop'], a['startup']
def starts():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, f'Software\\{KEY}\\Run') as k: return {winreg.EnumValue(k, i)[0]: winreg.EnumValue(k, i)[1] for i in range(winreg.QueryInfoKey(k)[1])}
    except OSError: return {}
def key():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL + KEY) as k: return {winreg.EnumValue(k, i)[0]: winreg.EnumValue(k, i)[1] for i in range(winreg.QueryInfoKey(k)[1])}
    except OSError: return None
OWN = __import__('re').search(r'(?m)^version = "(.+?)"', (pathlib.Path(__file__).parent.parent / 'Cargo.toml').read_text())[1]  # what this build calls itself
left = []
try:
    # Nothing released yet
    code, text = run('--do', 'install', 'movies'); check('Movies is not out yet: nothing breaks', not (root / 'movies').exists(), text)
    check('Frostysuite is in its place', (root / 'Frostysuite.exe').is_file() and state()['suite'] == OWN, state()); check('it is in the start menu', (base / 'menu/Frostysuite.lnk').is_file())
    k = key(); check('it is in the list of apps', k and k['DisplayName'] == 'Frostysuite' and k['UninstallString'].endswith('--uninstall'), k)
    # Only one app chosen
    m1 = movies('1.0.0'); s1 = suite('1.0.0'); hub.release('a1', {'suite': ('1.0.0', 'Frostysuite.exe', s1), 'movies': ('1.0.0', 'Movies.pack', m1), 'clipper': ('2.0.2', 'Clipper.exe', FAKE)})
    (base / 'desktop').mkdir(); 
    run('--do', 'install', 'movies', '--desktop'); check('only Movies is installed', whole('1.0.0') and not (base / 'Programs/Clipper').exists() and 'clipper' not in log())
    check('shortcuts for Movies', (base / 'menu/Movies.lnk').is_file() and (base / 'desktop/Movies.lnk').is_file(), list(base.rglob('*.lnk')))
    check('the download is gone afterwards', not (root / '.frostysuite/new/Movies.pack').exists())
    log(); code, text = run('--do', 'install', 'clipper'); text += log(); clip = base / 'Programs/Clipper/Clipper.exe'; check('Clipper sets itself up with what was picked', clip.exists() and '--startup off' in text and look('clipper') == (True, False, False), (text, look('clipper')))
    # What can be picked for each app, and changed later
    def choose(app, *words): return run('--do', 'choose', app, *words)[1]
    check('nothing starts with Windows unless it was picked', look('movies') == (True, True, False) and not starts())
    said = choose('movies', '--no-menu', '--startup'); check('Movies: out of the menu and off the desktop, but starts with Windows', look('movies') == (False, False, True) and starts() == {'Frostysuite Movies': f'"{root / "companion/frosty-companion.exe"}"'.replace('/', chr(92))}, (said, starts()))
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, f'Software\\{KEY}\\Off') as k: winreg.SetValueEx(k, 'Frostysuite Movies', 0, winreg.REG_BINARY, b'\x03' + bytes(11))
    check("switched off in Windows' own settings is seen", look('movies')[2] is False); choose('movies', '--startup'); check('and can be switched on again here', look('movies') == (True, False, True)); choose('movies', '--desktop'); check('everything back', look('movies') == (True, True, False) and not starts())
    said = choose('clipper', '--desktop', '--startup'); check('Clipper: desktop and startup, by itself', look('clipper') == (True, True, True) and 'Clipper' in starts() and running(clip), (said, starts()))
    (base / 'desktop/Clipper.lnk').unlink(); check('a shortcut deleted by hand is seen', look('clipper') == (True, False, True)); said = choose('clipper', '--no-menu'); check('Clipper: all off', look('clipper') == (False, False, False), said)
    choose('clipper', '--desktop', '--startup'); (clip.parent / 'mine.txt').write_text('mine')
    code, said = run('--do', 'remove', 'clipper'); check('Clipper is removed: it ends first, then it goes with its shortcuts and startup', not clip.exists() and not (clip.parent / 'Clipper.old.exe').exists() and look('clipper') == (False, False, False) and not starts() and not running(clip), (said, list(clip.parent.glob('*'))))
    check('what is not ours in its folder stays', (clip.parent / 'mine.txt').exists()); (clip.parent / 'mine.txt').unlink(); clip.parent.rmdir(); check('Movies did not notice', whole('1.0.0') and look('movies') == (True, True, False))
    clip.parent.mkdir(); clip.write_bytes(OLD); said = run('--do', 'remove', 'clipper')[1]; check('an older Clipper is left alone, and it says why', clip.exists() and 'too old' in said, said); said = choose('clipper', '--startup'); check('no startup for it either', 'too old' in said and not starts(), said); clip.unlink(); clip.parent.rmdir()
    run('--do', 'install', 'clipper', '--desktop', '--startup'); check('Clipper comes back with everything', look('clipper') == (True, True, True) and len(starts()) == 1)
    # Quiet updates
    run('--update'); asked = len(hub.asked); m2 = movies('1.1.0'); hub.release('a2', {'suite': ('1.0.0', 'Frostysuite.exe', s1, 'a1'), 'movies': ('1.1.0', 'Movies.pack', m2)})
    check('a second look within six hours asks nobody', run('--update')[0] == 0 and len(hub.asked) == asked and whole('1.0.0'))
    (base / 'desktop/Movies.lnk').unlink(); left.append(start(root / 'companion/frosty-companion.exe')); time.sleep(.6); log()
    other = base / 'elsewhere'; other.mkdir(); shutil.copy(base / 'fake.exe', other / 'frosty-companion.exe'); stranger = start(other / 'frosty-companion.exe', '--sleep'); left.append(stranger); time.sleep(.3)
    code, text = run('--update', '--now'); check('quiet update', code == 0 and whole('1.1.0'), (code, text)); time.sleep(.5); text = log()
    check('screens are given back, the helper ends and starts again', '--restore' in text and left[0].poll() is not None and running(root / 'companion/frosty-companion.exe'), text)
    check('a program of the same name elsewhere lives on', stranger.poll() is None); check('a deleted shortcut stays deleted', not (base / 'desktop/Movies.lnk').exists()); stranger.kill()
    # In use
    m3 = movies('1.2.0'); hub.release('a3', {'suite': ('1.0.0', 'Frostysuite.exe', s1, 'a1'), 'movies': ('1.2.0', 'Movies.pack', m3)})
    (base / 'Programs/Stremio').mkdir(); shutil.copy(base / 'fake.exe', base / 'Programs/Stremio/stremio-shell-ng.exe'); player = base / 'Programs/Stremio/stremio-shell-ng.exe'
    p = start(player, '--webui-url=http://127.0.0.1:47951/'); left.append(p); time.sleep(.4); log()
    code, _ = run('--update', '--now'); check('Movies is open: the update waits', code == 2 and whole('1.1.0') and (root / '.frostysuite/new/Movies.pack').exists() and 'restore' not in log(), code)
    code, text = run('--do', 'install', 'movies'); check('the window says so too', 'open right now' in text and whole('1.1.0'), text)
    code, text = run('--do', 'remove', 'movies'); check('Movies is open: it is not removed', 'Close it first' in text and whole('1.1.0'), text)
    p.kill(); p.wait(); p = start(player); left.append(p); time.sleep(.3); (base / 'night').touch()
    check('night mode is on: the update waits', run('--update')[0] == 2 and whole('1.1.0')); (base / 'night').unlink(); hub.trouble = {'down': 1}
    done = run('--update'); check('later it goes in without the internet, the normal Stremio does not matter', done[0] == 0 and whole('1.2.0'), (done, log())); p.kill(); hub.trouble = {}
    for pid in running(root / 'companion/frosty-companion.exe'): subprocess.run(['taskkill', '/F', '/PID', pid], capture_output=True, creationflags=QUIET)
    # Things that go wrong. Version 1.2.0 has to survive all of it.
    m4 = movies('1.3.0'); hub.release('a4', {'suite': ('1.0.0', 'Frostysuite.exe', s1, 'a1'), 'movies': ('1.3.0', 'Movies.pack', m4)}); f = 'Movies.pack'
    for name, trouble in {'changed on the way': {'changed': f}, 'longer than promised': {'longer': f}, 'connection lost halfway': {'cut': f}, 'GitHub names another fingerprint': {'digest': f}, 'GitHub names no fingerprint': {'no_digest': f}, 'the list was changed': {'changed': 'suite.json'}, 'sent to another place': {'elsewhere': f}, 'GitHub is down': {'down': 1}, 'GitHub wants a break': {'limit': 1}}.items():
        hub.trouble = trouble; code, text = run('--update', '--now'); code2, said = run('--do', 'install', 'movies')
        check(name, whole('1.2.0') and not (root / '.frostysuite/new/Movies.pack').exists() and not list((root / '.frostysuite/new').glob('*.half')), said); print('         ', said.replace('\n', ' | '))
    hub.trouble = {}
    for name, more in {'disk full while downloading': {'FULL': '300000'}, 'disk full while unpacking': {'FULL': str(len(m4) + 100)}, 'disk error in the middle of the exchange': {'BREAK': 'swap'}}.items():
        code, said = run('--do', 'install', 'movies', **more); check(name, whole('1.2.0'), said); print('         ', said)
    held = open(root / 'movies/app/index.html'); code, said = run('--do', 'install', 'movies'); held.close(); check('a file is held by another program', whole('1.2.0'), said); print('         ', said)
    for at, then in {'between': '1.2.0', 'before the list': '1.2.0', 'after the list': '1.3.0'}.items():
        code, _ = run('--do', 'install', 'movies', DIE=at); hub.trouble = {'down': 1}; run('--do', 'choose', 'movies'); broken = version(); run('--do', 'remove', 'nothing'); hub.trouble = {}
        check(f'power cut {at}: put right at the next start', code == 99 and whole(then), (code, broken))
    # Packs with tricks
    n = 5
    for name, extra in {'a way out of the folder': {'movies/../../evil.txt': 'x'}, 'a drive': {'C:/evil.txt': 'x'}, 'another folder': {'windows/evil.txt': 'x'}, 'not a pack': None}.items():
        data = b'hello' * 99 if extra is None else movies(f'1.{n}.0', **extra); hub.release(f'b{n}', {'suite': ('1.0.0', 'Frostysuite.exe', s1, 'a1'), 'movies': (f'1.{n}.0', 'Movies.pack', data)}); n += 1
        code, said = run('--update', '--now'); again = len(hub.asked); run('--update', '--now'); check(f'pack with {name} is refused, and only fetched once', code == 1 and whole('1.3.0') and not list(base.rglob('evil.txt')) and not any('/files/' in a and f in a for a in hub.asked[again:]), said)
    # Windows Security takes something away. Nothing real is involved, the test build deletes the file itself.
    for at in ('unpacked', 'placed'):
        hub.release(f'w{n}', {'suite': ('1.0.0', 'Frostysuite.exe', s1, 'a1'), 'movies': (f'1.{n}.0', 'Movies.pack', movies(f'1.{n}.0'))}); n += 1
        code, said = run('--update', '--now', BLOCK=at); again = len(hub.asked); code2, _ = run('--update', '--now')
        check(f'a file is taken away once it is {at}: the old version stays, no second try', code == 1 and 'Windows Security removed a file' in said and code2 == 0 and whole('1.3.0') and not any('/files/' in a and f in a for a in hub.asked[again:]), (code, said, code2))
    code, said = run('--do', 'install', 'movies', BLOCK='placed'); check('the window says it in plain words', 'Windows Security removed a file' in said and whole('1.3.0'), said); print('         ', said)
    hub.release(f'w{n}', {'suite': ('1.0.0', 'Frostysuite.exe', s1, 'a1'), 'movies': (f'1.{n}.0', 'Movies.pack', movies(f'1.{n}.0', **{'companion/frosty-companion.exe': b'no program'}))}); n += 1
    code, said = run('--update', '--now'); check('a program that cannot start does not replace a good one', code == 1 and 'does not start' in said and whole('1.3.0'), said)
    (root / 'movies/app/mine.txt').write_text('mine'); m9 = movies('1.9.0'); s2 = suite('1.1.0')
    # Updating itself, together with Movies
    hub.release('c1', {'suite': ('1.1.0', 'Frostysuite.exe', s2), 'movies': ('1.9.0', 'Movies.pack', m9)})
    old = (root / 'Frostysuite.exe').read_bytes(); run('--update', '--now', CHECK='bad'); check('a new Frostysuite that does not start is refused', (root / 'Frostysuite.exe').read_bytes() == old and state()['suite'] == OWN, state())
    check('Movies still got its update, a strange file stays', version() == '1.9.0' and (root / 'movies/app/mine.txt').read_text() == 'mine'); (root / 'movies/app/mine.txt').unlink()
    hub.release('c1b', {'suite': ('1.1.5', 'Frostysuite.exe', suite('1.1.5')), 'movies': ('1.9.0', 'Movies.pack', m9, 'c1')}); code, said = run('--update', '--now', BLOCK='exe'); check('the new Frostysuite is taken away: the old one is back', code == 1 and (root / 'Frostysuite.exe').read_bytes() == old, said)
    s3 = suite('1.2.0'); hub.release('c2', {'suite': ('1.2.0', 'Frostysuite.exe', s3), 'movies': ('1.9.0', 'Movies.pack', m9, 'c1')})
    run('--update', '--now', exe=root / 'Frostysuite.exe', BREAK='exe'); check('disk error while updating itself: the old one is back', (root / 'Frostysuite.exe').read_bytes() == old)
    code, text = run('--update', '--now', exe=root / 'Frostysuite.exe'); check('updates itself while running', code == 0 and (root / 'Frostysuite.exe').read_bytes() == s3 and state()['suite'] == '1.2.0' and key()['DisplayVersion'] == '1.2.0', (code, text))
    run('--do', 'remove', 'nothing'); check('no leftovers', not list((root / '.frostysuite/old').glob('*') if (root / '.frostysuite/old').exists() else []) and {p.name for p in (root / '.frostysuite/new').iterdir()} <= {'waiting.json'}, list(root.rglob('*')))
    # Two at the same time
    m10 = movies('2.0.0'); hub.release('d1', {'suite': ('1.2.0', 'Frostysuite.exe', s3, 'c2'), 'movies': ('2.0.0', 'Movies.pack', m10)}); hub.trouble = {'slow': .1}
    one, two = start(EXE, '--update', '--now'), None; time.sleep(.5); began = time.time(); two = run('--update', '--now'); check('started twice: the second one leaves at once', two[0] == 0 and time.time() - began < 1); check('and the first one finishes', one.wait(60) == 0 and whole('2.0.0')); hub.trouble = {}
    # Shortcuts that belong to somebody else
    run('--do', 'remove', 'movies'); check('Movies is removed', not (root / 'movies').exists() and not (root / 'companion').exists() and not (base / 'menu/Movies.lnk').exists() and (root / 'Frostysuite.exe').exists())
    make = f"$l=(New-Object -ComObject WScript.Shell).CreateShortcut('{base / 'desktop/Movies.lnk'}');$l.TargetPath='C:\\Windows\\notepad.exe';$l.Save()"; subprocess.run(['powershell', '-NoProfile', '-c', make], creationflags=QUIET); theirs = (base / 'desktop/Movies.lnk').read_bytes()
    run('--do', 'install', 'movies', '--desktop'); check("somebody else's Movies shortcut is left alone", (base / 'desktop/Movies.lnk').read_bytes() == theirs and (base / 'desktop/Movies (Frostysuite).lnk').exists() and whole('2.0.0'))
    # Everything goes
    (base / 'personal/frostysuite/companion').mkdir(parents=True); (base / 'personal/frostysuite/companion/night.json').write_text('{}'); (root / 'movies/mine.txt').write_text('mine')
    code, text = run('--uninstall', '--quiet', exe=root / 'Frostysuite.exe'); time.sleep(5)
    check('uninstall takes only its own', code == 0 and sorted(p.name for p in root.rglob('*') if p.is_file()) == ['mine.txt'] and key() is None and (base / 'desktop/Movies.lnk').read_bytes() == theirs and not (base / 'desktop/Movies (Frostysuite).lnk').exists() and [p.name for p in (base / 'menu').iterdir()] == ['Clipper.lnk'] and list(starts()) == ['Clipper'] and (base / 'Programs/Clipper/Clipper.exe').exists(), (code, text, list(root.rglob('*'))))
    check('settings stay', (base / 'personal/frostysuite/companion/night.json').exists()); began = time.time(); gone = False
    while time.time() < began + 40 and not (gone := not list(base.glob('Frostysuite-end-*'))): time.sleep(.2)
    check('the last helper is gone too', gone, list(base.glob('*'))); print(f'      it took {time.time() - began + 5:.1f} s')
    shutil.rmtree(root); run('--do', 'install', 'movies'); run('--do', 'remove-all', '--personal', exe=root / 'Frostysuite.exe'); time.sleep(5)
    check('with the tick the settings go too, and nothing at all is left', not root.exists() and not (base / 'personal/frostysuite').exists(), list(root.rglob('*')) if root.exists() else '')
    # A folder of one's own choice, with other things in it already
    home = base / 'My things/frostysuite'; root = home; (home / 'companion/src').mkdir(parents=True); (home / 'companion/src/main.rs').write_text('source'); (home / 'companion/frosty-companion.exe').write_bytes(b'my own'); (home / 'movies/app').mkdir(parents=True); (home / 'movies/app/index.html').write_text('movies 2.0.0'); (home / 'PLAN.md').write_text('plan')
    code, said = run('--do', 'install', 'movies', PICK='C:\\Windows'); check('a folder nobody may write to is refused', 'does not let programs write' in said and not pathlib.Path('C:/Windows/Frostysuite').exists(), said)
    code, said = run('--do', 'install', 'movies', PICK=str(base)); check('any other folder gets a Frostysuite folder of its own', (base / 'Frostysuite/movies/app/index.html').exists(), said); run('--do', 'remove-all', exe=base / 'Frostysuite/Frostysuite.exe'); time.sleep(4); check('and it is gone completely after', not (base / 'Frostysuite').exists())
    code, said = run('--do', 'install', 'movies', PICK=str(home)); mine = lambda: (home / 'companion/src/main.rs').read_text() == 'source' and (home / 'PLAN.md').exists()
    check('goes into the picked folder', version() == '2.0.0' and (home / 'companion/frosty-companion.exe').read_bytes() == FAKE and key()['InstallLocation'] == str(home), said); check('what was there stays, what was in the way is kept', mine() and (home / 'Earlier files/companion/frosty-companion.exe').read_bytes() == b'my own' and not (home / 'Earlier files/movies').exists(), [str(p) for p in home.rglob('*')])
    hub.release('e1', {'suite': ('1.2.0', 'Frostysuite.exe', s3, 'c2'), 'movies': ('2.1.0', 'Movies.pack', movies('2.1.0'))}); code, said = run('--update', '--now'); check('updates find the picked folder', code == 0 and version() == '2.1.0' and mine() and not (base / 'Programs/Frostysuite').exists(), said)
    code, said = run('--do', 'install', 'movies', PICK=str(base)); check('it cannot be moved by accident', 'installed already' in said, said)
    run('--uninstall', '--quiet', exe=home / 'Frostysuite.exe'); time.sleep(5); check('uninstall leaves everything that is not ours', sorted(p.relative_to(home).as_posix() for p in home.rglob('*') if p.is_file()) == ['Earlier files/companion/frosty-companion.exe', 'PLAN.md', 'companion/src/main.rs'], [str(p) for p in home.rglob('*')])
finally:
    for p in left: p.poll() is None and p.kill()
    for name in (root / 'companion/frosty-companion.exe', base / 'Programs/Clipper/Clipper.exe'):
        for pid in running(name): subprocess.run(['taskkill', '/F', '/PID', pid], capture_output=True, creationflags=QUIET)
    for name in (UNINSTALL + KEY, f'Software\\{KEY}\\Run', f'Software\\{KEY}\\Off', f'Software\\{KEY}'):
        try: winreg.DeleteKey(winreg.HKEY_CURRENT_USER, name)
        except OSError: pass
    time.sleep(.5); shutil.rmtree(base, ignore_errors=True)
print('ALL GOOD' if not bad else f'{len(bad)} WRONG: {bad}'); sys.exit(bool(bad))
