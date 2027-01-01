"""Builds the stand-in programs. They carry a version in the file, like real ones."""
import pathlib, struct, subprocess
HERE = pathlib.Path(__file__).parent

def resource(version):
    a, b, c = map(int, version.split('.'))
    fixed = struct.pack('<13I', 0xFEEF04BD, 0x10000, a << 16 | b, c << 16, a << 16 | b, c << 16, 0x3F, 0, 0x40004, 1, 0, 0, 0)
    head = 'VS_VERSION_INFO\0'.encode('utf-16-le'); body = struct.pack('<3H', 0, len(fixed), 0) + head; body += b'\0' * (-len(body) % 4) + fixed
    body = struct.pack('<H', len(body)) + body[2:]
    entry = lambda kind, name, data: struct.pack('<2I4H', len(data), 32, 0xFFFF, kind, 0xFFFF, name) + struct.pack('<I2H2I', 0, 0x30, 0x409, 0, 0) + data + b'\0' * (-len(data) % 4)
    return entry(0, 0, b'') + entry(16, 1, body)

def fake(folder, version='2.0.2'):
    (folder / 'fake.res').write_bytes(resource(version)); out = folder / f'fake-{version}.exe'
    subprocess.run(['rustc', '-O', '-o', str(out), '-C', f'link-arg={folder / "fake.res"}', str(HERE / 'fake.rs')], check=True, creationflags=0x08000000)
    return out
