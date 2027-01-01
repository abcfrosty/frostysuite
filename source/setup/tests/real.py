"""One whole round with the real companion and the real Movies page: installed, started, updated all by itself, removed.
Runs in a folder of its own against a stand-in for GitHub, on a desktop nobody sees: hidden.ps1 target\\real.ps1 <log> 420
Words: <folder of the built page>. Needs test builds of both programs. Takes five minutes, because the companion waits that long."""
import json, os, pathlib, re, shutil, subprocess, sys, tempfile, time, urllib.request, winreg
from stand_in import GitHub, pack
HERE = pathlib.Path(__file__).resolve().parent; SUITE = HERE.parent.parent; EXE = HERE.parent / 'target/debug/Frostysuite.exe'; QUIET = 0x08000000
PAGE = pathlib.Path(sys.argv[1]); DEBUG = (SUITE / 'companion/target/chatbutton/debug/frosty-companion.exe').read_bytes()
base = pathlib.Path(tempfile.mkdtemp(prefix='test-run-', dir=HERE.parent)).resolve(); root = base / 'Programs/Frostysuite'; hub = GitHub(); bad = []; PORT = '47952'
KEY = f'FrostysuiteTest-{os.getpid()}'; (base / 'data').mkdir()
env = {**os.environ, 'APPDATA': str(base / 'data'), 'FROSTY_PORT': PORT, 'FROSTY_FAKE_SCREENS': '1', 'FROSTY_PHONE_PORT': '47953', 'FROSTY_SETUP_BASE': str(base), 'FROSTY_SETUP_KEY': KEY, 'FROSTY_SETUP_PORT': PORT, 'FROSTY_SETUP_SERVER': hub.address}
def check(name, good, seen=''): print(('ok    ' if good else 'WRONG ') + name + ('' if good else f'   {seen}'), flush=True); good or bad.append(name)
def run(*words, exe=EXE):
    with open(base / 'said.txt', 'w') as out: code = subprocess.run([str(exe), *words], env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=out, creationflags=QUIET).returncode
    return code, (base / 'said.txt').read_text().strip()
def get(path):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{PORT}{path}', timeout=5) as answer: return answer.read()
    except OSError: return None
def until(test, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if test(): return True
        time.sleep(.5)
    return False
def files(version, companion):
    page = {f'movies/app/{p.relative_to(PAGE).as_posix()}': p.read_bytes() for p in PAGE.rglob('*') if p.is_file() and p.suffix != '.map'}
    page['movies/app/version.txt'] = version.encode()
    return {'companion/frosty-companion.exe': companion, 'companion/tunnel/cloudflared.exe': (SUITE / 'companion/tunnel/cloudflared.exe').read_bytes(), 'movies/movies.ico': (SUITE / 'movies/movies.ico').read_bytes(), **page}
def same(want): return [name for name, data in want.items() if not (root / name).is_file() or (root / name).read_bytes() != data]
def version(): return json.loads((root / '.frostysuite/installed.json').read_text())['apps']['movies']['version']
def pids(): return subprocess.run(['powershell', '-NoProfile', '-c', f"(Get-CimInstance Win32_Process | ? ExecutablePath -eq '{root / 'companion/frosty-companion.exe'}').ProcessId"], capture_output=True, text=True, creationflags=QUIET).stdout.split()
try:
    suite = EXE.read_bytes(); one, two = files('1.0.0', DEBUG), files('1.0.1', DEBUG + b'\nsecond'); first = pack(one)
    print(f'      {len(one)} files, {len(first) / 1e6:.0f} MB to download')
    hub.release('r1', {'suite': ('1.0.0', 'Frostysuite.exe', suite), 'movies': ('1.0.0', 'Movies.pack', first)})
    began = time.time(); code, said = run('--do', 'install', 'movies'); print(f'      installing took {time.time() - began:.1f} s')
    check('the real Movies is installed, every file as it was made', version() == '1.0.0' and not same(one), (code, said, same(one)[:3]))
    subprocess.Popen([str(root / 'companion/frosty-companion.exe')], env=env, creationflags=QUIET | 8, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); started = time.time()
    check('the companion runs from there', until(lambda: get('/hello'), 15))
    page = get('/') or b''; names = re.findall(rb'(?:src|href)="((?!http)[^"]+\.(?:js|css))"', page)
    check('it serves the page with all its parts', names and all(get('/' + n.decode().lstrip('/')) for n in names) and get('/version.txt') == b'1.0.0', (len(page), names))
    before = pids(); hub.release('r2', {'suite': ('1.0.0', 'Frostysuite.exe', suite, 'r1'), 'movies': ('1.0.1', 'Movies.pack', pack(two))})
    good = until(lambda: version() == '1.0.1', 330); print(f'      the update came {time.time() - started:.0f} s after the start')
    check('a new version goes in all by itself', good and not same(two), same(two)[:3])
    check('the new companion runs again and serves the new page', until(lambda: get('/version.txt') == b'1.0.1', 20) and pids() and pids() != before, (before, pids()))
    run('--uninstall', '--quiet', exe=root / 'Frostysuite.exe'); gone = until(lambda: not pids() and not [p for p in root.rglob('*') if p.is_file()], 20)
    check('uninstalled: no file and no program is left', gone, [str(p) for p in root.rglob('*')][:5])
finally:
    for pid in pids(): subprocess.run(['taskkill', '/F', '/PID', pid], capture_output=True, creationflags=QUIET)
    for name in (f'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{KEY}', f'Software\\{KEY}\\Run', f'Software\\{KEY}\\Off', f'Software\\{KEY}'):
        try: winreg.DeleteKey(winreg.HKEY_CURRENT_USER, name)
        except OSError: pass
    time.sleep(.5); shutil.rmtree(base, ignore_errors=True)
print('ALL GOOD' if not bad else f'{len(bad)} WRONG: {bad}'); sys.exit(bool(bad))
