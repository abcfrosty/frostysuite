"""Makes the looping picture of the installer: window.py <film folder of setup/tests/window.py --film> <out.webp>"""
import os, pathlib, re, subprocess, sys
from PIL import Image, ImageDraw
film, out = pathlib.Path(sys.argv[1]), sys.argv[2]; files, times, t = [], [], 0
for name, long in re.findall(r"file '(.+?)'\nduration ([\d.]+)", (film / 'list.txt').read_text()): files.append(name); times.append(t); t += float(long)
w, h = Image.open(film / files[0]).size; big = Image.new('L', (w * 4, h * 4)); ImageDraw.Draw(big).rounded_rectangle([0, 0, w * 4 - 1, h * 4 - 1], 72, fill=255); corners = big.resize((w, h), Image.LANCZOS)
ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{w}x{h}', '-r', '20', '-i', '-', '-c:v', 'libwebp_anim', '-quality', '80', '-compression_level', '4', '-loop', '0', out], stdin=subprocess.PIPE, creationflags=0x08000000)
n, last = 0, None
for k in range(int(t * 20)):
    while n + 1 < len(files) and times[n + 1] <= k / 20: n += 1
    if last != n: image = Image.open(film / files[n]).convert('RGBA'); image.putalpha(corners); raw = image.tobytes(); last = n
    ff.stdin.write(raw)
ff.stdin.close(); ff.wait(); print(f'{t:.1f} s, {os.path.getsize(out) / 1e6:.1f} MB')
