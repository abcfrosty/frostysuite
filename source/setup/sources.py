"""Copies the source of what is released into the GitHub folder, and stops when something private is in it.
Words: <folder of the Movies source>. Clipper's source is not public and never copied."""
import os, pathlib, re, shutil, subprocess, sys
HERE = pathlib.Path(__file__).resolve().parent; SUITE = HERE.parent; TO = SUITE / 'github/source'; QUIET = 0x08000000
SKIP = {'target', 'gen', 'out', 'node_modules', '.git', '.github', '.vscode', '.husky', 'build', '__pycache__', 'tunnel'}; STRAY = ('-source.txt', '.exe', '.log', '.pack', '.old', '.new', '.mp4', '.pem')
def wanted(path): return not any(part in SKIP or part.startswith('test-run') for part in path.parts) and not path.name.endswith(STRAY)
def tree(folder): return [path.relative_to(folder) for path in folder.rglob('*') if path.is_file() and wanted(path.relative_to(folder))]
def listed(folder):  # Movies has its own list of what belongs to it
    names = subprocess.run(['git', '-C', str(folder), 'ls-files', '-co', '--exclude-standard', '-z'], capture_output=True, check=True, creationflags=QUIET).stdout.decode('utf8').split('\0')
    return [path for path in map(pathlib.Path, filter(None, names)) if (folder / path).is_file() and wanted(path)]
parts = {'movies': (pathlib.Path(sys.argv[1]), listed), 'companion': (SUITE / 'companion', tree), 'setup': (HERE, tree)}
user = pathlib.Path.home().name; secret = re.compile(rb'[\w.+-]+@(?:gmail|outlook|hotmail|proton)\.\w+|eyJ[\w-]{20,}\.[\w-]{20,}|gh[pousr]_\w{30,}|(?<![0-9a-fA-F])[0-9a-f]{32}(?![0-9a-fA-F])')
bad, files = [], []
for name, (folder, find) in parts.items():
    for path in find(folder):
        data = (folder / path).read_bytes()
        if re.search(rb'(?i)users[\\/]+' + user.encode() + rb'(?![A-Za-z])', data): bad.append(f'{name}/{path}: the name of the Windows folder')
        if path.suffix not in ('.lock', '.png', '.ico', '.ttf', '.woff2', '.wasm', '.webp', '.jpg', '.icns') and 'lock' not in path.name and (found := secret.search(data)): bad.append(f'{name}/{path}: looks like a key or an address ({found[0][:6].decode()}...)')
        files.append((name, folder, path))
if bad and '--anyway' not in sys.argv: sys.exit('Nothing was copied. Look at these first:\n' + '\n'.join(bad))
if TO.is_dir(): shutil.rmtree(TO)
for name, folder, path in files: (TO / name / path).parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(folder / path, TO / name / path)
print(f'{len(files)} files, {sum(path.stat().st_size for path in TO.rglob("*") if path.is_file()) / 1e6:.1f} MB')
