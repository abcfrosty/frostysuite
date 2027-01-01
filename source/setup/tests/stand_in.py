"""A small GitHub on this PC for the tests: the same addresses, answers and redirects, only on 127.0.0.1."""
import hashlib, io, json, re, threading, time, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def sha(data): return hashlib.sha256(data).hexdigest()

def pack(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items(): z.writestr(name, data)
    return out.getvalue()

class GitHub:
    def __init__(self):
        self.need = b''; self.repos, self.trouble, self.asked = {}, {}, []   # repo -> [(tag, {file: bytes})], newest last
        outer = self
        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'
            def log_message(self, *_): pass
            def answer(self, code, data=b'', **head):
                self.send_response(code)
                for key, value in head.items(): self.send_header(key, value)
                self.send_header('Content-Length', str(len(data))); self.end_headers()
                try: self.wfile.write(data)
                except OSError: pass
            def do_GET(self):
                outer.asked.append(self.path); t = outer.trouble
                if t.get('down'): return self.answer(503)
                if m := re.fullmatch(r'/api/repos/abcfrosty/(\w+)/releases/(latest|tags/(.+))', self.path):
                    if t.get('limit'): return self.answer(403)
                    found = [r for r in outer.repos.get(m[1], []) if not m[3] or r[0] == m[3]]
                    if not found: return self.answer(404)
                    tag, files = found[-1]
                    assets = [{'name': n, 'size': len(d), 'digest': None if t.get('no_digest') == n else 'sha256:' + (sha(b'x') if t.get('digest') == n else sha(d))} for n, d in files.items()]
                    return self.answer(200, json.dumps({'tag_name': tag, 'assets': assets}).encode())
                if m := re.fullmatch(r'/web/abcfrosty/(\w+)/releases/latest/download/([\w.]+)', self.path):
                    if not outer.repos.get(m[1]): return self.answer(404)
                    return self.answer(302, Location=f'https://github.com/abcfrosty/{m[1]}/releases/download/{outer.repos[m[1]][-1][0]}/{m[2]}')
                if m := re.fullmatch(r'/web/abcfrosty/(\w+)/releases/download/([^/]+)/([\w.]+)', self.path):
                    if t.get('elsewhere') == m[3]: return self.answer(302, Location='https://evil.example/' + m[3])
                    if not any(r[0] == m[2] and m[3] in r[1] for r in outer.repos.get(m[1], [])): return self.answer(404)
                    return self.answer(302, Location=f'https://release-assets.githubusercontent.com/{m[1]}/{m[2]}/{m[3]}?sig=a%2Fb')
                if self.path.startswith('/web/obsproject/obs-studio/') and outer.need: return self.answer(302, Location='https://release-assets.githubusercontent.com/obs')
                if self.path == '/files/obs' and outer.need: return self.answer(200, outer.need)
                if self.path.startswith('/need/') and outer.need: return self.answer(200, outer.need)
                if m := re.fullmatch(r'/files/(\w+)/([^/]+)/([\w.]+)\?sig=a%2Fb', self.path):
                    data = next(r[1][m[3]] for r in outer.repos[m[1]] if r[0] == m[2])
                    if t.get('changed') == m[3]: data = bytes([data[0] ^ 1]) + data[1:]
                    if t.get('longer') == m[3]: data += b'more'
                    self.send_response(200); self.send_header('Content-Length', str(len(data))); self.end_headers()
                    if t.get('cut') == m[3]: self.wfile.write(data[:len(data) // 2]); self.wfile.flush(); self.close_connection = True; return
                    try:
                        for at in range(0, len(data), 65536):
                            self.wfile.write(data[at:at + 65536])
                            if t.get('slow'): time.sleep(t['slow'])
                    except OSError: pass
                    return
                self.answer(404)
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler); self.server.handle_error = lambda *_: None  # a caller who hangs up is part of the tests
        self.address = f'http://127.0.0.1:{self.server.server_port}'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def release(self, tag, parts, repo='frostysuite', extra=None):
        """parts: id -> (version, file, bytes) for new files, or (version, file, bytes, older tag) to carry one forward."""
        files, listed = dict(extra or {}), {}
        for name, (version, file, data, *older) in parts.items():
            listed[name] = {'version': version, 'release': older[0] if older else tag, 'file': file, 'size': len(data), 'sha256': sha(data), 'unpacked': len(data)}
            if not older: files[file] = data
        files['suite.json'] = json.dumps({'format': 1, 'parts': listed}).encode()
        self.repos.setdefault(repo, []).append((tag, files))
