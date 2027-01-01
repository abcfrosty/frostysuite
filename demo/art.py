"""Made-up films for the demos: draws posters, wide pictures and one short 'film'. Nothing here belongs to anybody else."""
import json, math, pathlib, random, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops
import numpy as np
OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True); FONT = str(pathlib.Path(__file__).parents[2] / 'setup/ui/PlusJakartaSans.ttf')
FILMS = [  # name, year, minutes, genres, text, sky top, sky low, sun, hills, kind
 ('The Quiet Orbit', 2026, 128, ['Science Fiction', 'Drama'], 'The last keeper of a lighthouse on Titan answers a call that was sent before she was born.', '#070b24', '#5b3a8c', '#ffd9a0', '#120d2b', 'planet'),
 ('Salt Road', 2025, 114, ['Adventure', 'Drama'], 'Two brothers walk a dead sea to bring back the one thing their village lost.', '#2b1538', '#ff8a5c', '#fff0c9', '#3a1530', 'dunes'),
 ('Northern Line', 2026, 101, ['Thriller', 'Mystery'], 'A night train stops where there is no station, and one passenger too many gets on.', '#04121c', '#1f7a86', '#d8fff6', '#051a22', 'pines'),
 ('Paper Lanterns', 2024, 97, ['Animation', 'Family'], 'A girl follows a light over the hills and finds everybody who ever got lost.', '#1a0f3c', '#e0508c', '#ffe39a', '#2a0f45', 'lights'),
 ('Glasshouse', 2025, 109, ['Thriller', 'Crime'], 'Everybody in the house can see everybody else. Somebody still disappears.', '#071a14', '#4fb286', '#eaffd0', '#06231a', 'pines'),
 ('Low Tide', 2023, 92, ['Romance', 'Comedy'], 'They only meet when the island is an island.', '#123a63', '#ffb27a', '#fff3d6', '#14304f', 'sea'),
 ('Hour of the Fox', 2026, 118, ['Action', 'Adventure'], 'One night, one city, one very stolen painting.', '#1b0a12', '#d8432f', '#ffd27a', '#22070c', 'city'),
 ('Snowblind', 2024, 105, ['Horror', 'Mystery'], 'The storm has been knocking for three days.', '#0b1626', '#8fb4d9', '#ffffff', '#1a2b42', 'peaks'),
 ('Second Moon', 2025, 121, ['Science Fiction', 'Romance'], 'When a second moon comes up, only two people remember that there was one.', '#0a0a26', '#3d5bd6', '#dfe6ff', '#0c0f30', 'planet'),
 ('The Cartographer', 2023, 133, ['History', 'Adventure'], 'He was paid to draw a coast. He drew the one he wished for.', '#23303a', '#d9b36a', '#fff2cf', '#2a2a26', 'peaks')]
SHOWS = [
 ('Harbour Lights', 2025, 48, ['Drama', 'Crime'], 'A closed harbour, an open case, and a town that sees everything.', '#0a1a33', '#e08a5a', '#ffe2b0', '#101a30', 'sea'),
 ('Station Nine', 2026, 52, ['Science Fiction', 'Thriller'], 'Eight stations went quiet. Nobody built a ninth.', '#120a2a', '#c24d9a', '#ffd6ee', '#1a0b2e', 'planet'),
 ('The Long Winter', 2024, 45, ['Drama', 'History'], 'Four families, one valley, and a road that will not open before spring.', '#101d2c', '#a8c3d8', '#ffffff', '#22344a', 'pines'),
 ('Afterglow', 2026, 31, ['Comedy', 'Romance'], 'The best bar in the city only opens when the power is out.', '#1c0b1e', '#ff6f61', '#ffe08a', '#260a1c', 'city'),
 ('Wild Coast', 2023, 50, ['Documentary'], 'A year at the edge of the map.', '#0b3440', '#7fd1b9', '#fffbe0', '#0b2c33', 'peaks'),
 ('Ember Hollow', 2025, 55, ['Fantasy', 'Mystery'], 'Every light in the hollow is somebody who stayed.', '#1b0d0a', '#e0742f', '#ffdc8a', '#23100a', 'lights')]
rgb = lambda text: np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)], float)

def paint(film, w, h, seed, shift=0.0):
    *_, top, low, sun, hill, kind = film; rnd = random.Random(seed); y = np.linspace(0, 1, h)[:, None, None]; mix = np.clip(y * 1.25, 0, 1) ** 1.4
    img = np.repeat(rgb(top) * (1 - mix) + rgb(low) * mix, w, 1); yy, xx = np.mgrid[0:h, 0:w].astype(float); s = min(w, h)
    cx, cy, r = w * .66, h * (.34 if kind != 'sea' else .52), s * (.2 if kind == 'planet' else .085)
    d = np.hypot(xx - cx, yy - cy); glow = np.exp(-(np.maximum(d - r, 0) / (s * .34)) ** 1.1)[..., None]
    img += (rgb(sun) - img) * glow * .55; disc = np.clip((r - d) / 1.5 + .5, 0, 1)[..., None]
    shade = np.clip(1.05 - np.hypot(xx - cx + r * .45, yy - cy + r * .45) / (r * 1.9), .12, 1)[..., None] if kind == 'planet' else 1
    img += (rgb(sun) * shade - img) * disc
    im = Image.fromarray(np.clip(img, 0, 255).astype('uint8')); d2 = ImageDraw.Draw(im, 'RGBA')
    if kind in ('planet', 'pines', 'lights', 'city', 'peaks'):
        for _ in range(170): a, b = rnd.random() * w, rnd.random() * h * .6; z = rnd.random() * s / 420; d2.ellipse([a - z, b - z, a + z, b + z], fill=(255, 255, 255, rnd.randint(40, 190)))
    if kind == 'planet':
        ring = Image.new('RGBA', im.size); q = ImageDraw.Draw(ring); q.ellipse([cx - r * 1.9, cy - r * .42, cx + r * 1.9, cy + r * .42], outline=(*map(int, rgb(sun)), 170), width=max(2, int(s / 150))); ring = ring.rotate(18, center=(cx, cy), resample=Image.BICUBIC)
        back = Image.new('L', im.size, 255); ImageDraw.Draw(back).pieslice([cx - r, cy - r, cx + r, cy + r], 162, 342, fill=0); ring.putalpha(ImageChops.multiply(ring.getchannel('A'), back)); im.paste(ring, (0, 0), ring)
    for layer in range(4):  # hills, each darker and closer, moving a little more than the one behind
        t = (layer + 1) / 4; base = h * (.6 + .1 * layer); amp = h * (.13 if kind == 'peaks' else .07) * (1.15 - t * .4); ph = [rnd.random() * 9 for _ in range(5)]; move = shift * w * .05 * (layer + 1)
        def line(x):
            u = (x + move) / s
            if kind == 'peaks': return base - amp * (abs((u * 1.7 + ph[0]) % 2 - 1) * 1.3 + .35 * abs((u * 5.1 + ph[1]) % 2 - 1) - .6)
            if kind == 'sea': return h * (.55 + .1 * layer) + math.sin(u * (9 + layer * 3) + ph[0]) * h * .005
            return base - amp * (math.sin(u * 2.1 + ph[0]) + .5 * math.sin(u * 4.7 + ph[1]) + .15 * math.sin(u * 11 + ph[2]))
        near = rgb(low) * (1 - t) * .62 + rgb(hill) * (t + (1 - t) * .38); tone = tuple(int(v) for v in near); step = max(2, w // 500)
        points = [(x, line(x)) for x in range(-step, w + step * 2, step)]; d2 = ImageDraw.Draw(im, 'RGBA'); d2.polygon([*points, (w + 9, h), (-9, h)], fill=(*tone, 235 if kind == 'sea' else 255))
        if kind == 'pines' and layer > 0:
            for k in range(int(40 * w / s)): z, g = rnd.random(), rnd.random(); x = (k + z) * s / 24 - move; b = line(x); t2 = s * (.05 + .035 * layer) * (.7 + g * .6); d2.polygon([(x, b - t2), (x - t2 * .2, b + 6), (x + t2 * .2, b + 6)], fill=tone)
        if kind == 'city':
            x = -s * .1
            while x < w + 20: b = s * (.03 + rnd.random() * .06); z = s * (.06 + rnd.random() * .17) * (1.1 - t * .5); d2.rectangle([x, line(x) - z, x + b, h], fill=tone); [d2.rectangle([x + b * .25 * i, line(x) - z + s * .018 * j, x + b * .25 * i + s * .004, line(x) - z + s * .018 * j + s * .006], fill=(255, 214, 140, 170)) for i in (1, 2, 3) for j in range(1, 7) if rnd.random() < .3]; x += b * 1.12
    if kind == 'lights':
        g = Image.new('RGBA', im.size); q = ImageDraw.Draw(g)
        for _ in range(26): a, b, z = rnd.random() * w, h * (.12 + rnd.random() * .6) - shift * h * .06, s * (.006 + rnd.random() * .012); q.ellipse([a - z, b - z * 1.3, a + z, b + z * 1.3], fill=(255, 200, 110, 255))
        soft = g.filter(ImageFilter.GaussianBlur(s * .014)); im = Image.alpha_composite(Image.alpha_composite(im.convert('RGBA'), soft), g).convert('RGB')
    grain = np.random.default_rng(seed).normal(0, 3.2, (h, w, 1)); return Image.fromarray(np.clip(np.asarray(im, float) + grain, 0, 255).astype('uint8'))

def type_(size, weight=800): f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([weight]); return f
def main():
    metas = []
    for n, film in enumerate(FILMS + SHOWS):
        name, year, minutes, genres, text, *_ = film; id = f'tt90100{n:02d}'
        poster = paint(film, 500, 750, n); d = ImageDraw.Draw(poster, 'RGBA'); words = name.upper().split(); f = type_(62 if max(map(len, words)) < 9 else 46 if max(map(len, words)) < 12 else 40)
        for i, word in enumerate(reversed(words)): d.text((250, 655 - i * f.size * 1.02), word, font=f, anchor='ms', fill=(255, 255, 255, 245))
        poster.save(OUT / f'{id}-poster.jpg', quality=90); paint(film, 1920, 1080, n).save(OUT / f'{id}-wide.jpg', quality=90)
        logo = Image.new('RGBA', (900, 260)); q = ImageDraw.Draw(logo); f = type_(96); short = name.upper(); lines = [short] if q.textlength(short, f) < 880 else [' '.join(short.split()[:-1]), short.split()[-1]]
        for i, one in enumerate(lines): q.text((0, 250 - (len(lines) - 1 - i) * 100), one, font=f, anchor='ls', fill='white')
        logo.crop(logo.getbbox()).save(OUT / f'{id}-logo.png')
        metas.append({'id': id, 'type': 'movie' if n < len(FILMS) else 'series', 'name': name, 'year': year, 'releaseInfo': str(year), 'runtime': f'{minutes} min', 'genres': genres, 'description': text, 'imdbRating': f'{7 + (n * 7 % 19) / 10:.1f}'})
    (OUT / 'films.json').write_text(json.dumps(metas))
    if '--film' in sys.argv:
        from concurrent.futures import ThreadPoolExecutor
        list(ThreadPoolExecutor(2).map(film_, (0, 2)))

def film_(n):
    ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1280x720', '-r', '12', '-i', '-', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-vf', 'minterpolate=fps=24:mi_mode=blend', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', str(OUT / f'tt90100{n:02d}.mp4')], stdin=subprocess.PIPE, creationflags=0x08000000)
    for frame in range(300): ff.stdin.write(paint(FILMS[n], 1280, 720, n, frame / 60).tobytes())
    ff.stdin.close(); ff.wait()
main()
