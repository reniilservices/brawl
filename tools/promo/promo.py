# Brawl promo video (30 s, 1080x1080, 30 fps). Usage: python3 promo.py stills | python3 promo.py render
import sys, math, random, subprocess, os, json
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W = H = 1080; FPS = 30
REPO = '/home/claude/brawl-repo'
F = lambda n, s: ImageFont.truetype(f'/home/claude/promo/{n}.ttf', s)
CYAN, PURPLE, PINK, YEL, INK, WHITE = (0, 222, 249), (172, 13, 237), (244, 11, 116), (255, 210, 61), (7, 6, 12), (243, 240, 255)
TRAITS = json.load(open(f'{REPO}/nft/pixel/traits.json'))
_sprites = {}
def sprite(i, size):
    k = (i, size)
    if k not in _sprites: _sprites[k] = Image.open(f'{REPO}/nft/img/{i}.png').convert('RGB').resize((size, size), Image.NEAREST)
    return _sprites[k]
COIN = Image.open(f'{REPO}/brand/brawl-token-512.png').convert('RGBA')

ease = lambda t: 1 - (1 - max(0, min(1, t))) ** 3
def pop(t): t = max(0, min(1, t)); return 1 + 0.25 * math.sin(t * math.pi) * (1 - t) if t < 1 else 1
def lerp(a, b, t): return a + (b - a) * t

def gradient_text(img, xy, text, font, anchor='mm', colors=(CYAN, PURPLE, PINK), shadow=True):
    xy = (int(xy[0]), int(xy[1])); d = ImageDraw.Draw(img); box = [int(v) for v in d.textbbox(xy, text, font=font, anchor=anchor)]
    w, h = box[2] - box[0] + 8, box[3] - box[1] + 8
    g = Image.new('RGB', (w, h)); gd = ImageDraw.Draw(g)
    for x in range(w):
        t = x / max(1, w - 1); c = [int(lerp(colors[0][j], colors[1][j], t * 2)) if t < .5 else int(lerp(colors[1][j], colors[2][j], (t - .5) * 2)) for j in range(3)]
        gd.line([(x, 0), (x, h)], fill=tuple(c))
    m = Image.new('L', (w, h)); ImageDraw.Draw(m).text((xy[0] - box[0] + 4, xy[1] - box[1] + 4), text, font=font, anchor=anchor, fill=255)
    if shadow:
        sh = Image.new('L', (w, h)); ImageDraw.Draw(sh).text((xy[0] - box[0] + 4, xy[1] - box[1] + 4), text, font=font, anchor=anchor, fill=180)
        img.paste((0, 0, 0), (box[0] - 4 + 6, box[1] - 4 + 8), sh.filter(ImageFilter.GaussianBlur(6)))
    img.paste(g, (box[0] - 4, box[1] - 4), m)

def text(img, xy, s, font, fill=WHITE, anchor='mm'):
    d = ImageDraw.Draw(img); d.text((xy[0] + 3, xy[1] + 4), s, font=font, fill=(0, 0, 0), anchor=anchor); d.text(xy, s, font=font, fill=fill, anchor=anchor)

def bg(t, tint=PURPLE):
    img = Image.new('RGB', (W, H), INK); d = ImageDraw.Draw(img)
    for r in range(760, 0, -40):
        k = r / 760; c = tuple(int(INK[j] + (tint[j] - INK[j]) * (1 - k) * .28) for j in range(3))
        d.ellipse([W / 2 - r * 1.3, H * .62 - r, W / 2 + r * 1.3, H * .62 + r], fill=c)
    # rays
    rays = Image.new('L', (W, H)); rd = ImageDraw.Draw(rays); cx, cy = W / 2, H * 1.05
    for i in range(24):
        a = i * math.pi / 12 + t * .15
        rd.polygon([(cx, cy), (cx + math.cos(a - .05) * 1800, cy + math.sin(a - .05) * 1800), (cx + math.cos(a + .05) * 1800, cy + math.sin(a + .05) * 1800)], fill=18)
    img.paste(tint, (0, 0), rays)
    d.rectangle([0, H - 10, W, H], fill=CYAN); d.rectangle([W // 3, H - 10, 2 * W // 3, H], fill=PURPLE); d.rectangle([2 * W // 3, H - 10, W, H], fill=PINK)
    return img

# ---------------- scenes (t = seconds inside the scene) ----------------
def s_hook(t):  # 0-4 s
    img = bg(t, PINK)
    # dim grid of fighters behind
    for k, i in enumerate([7, 42, 69, 101, 222, 300, 13, 88, 150]):
        x, y = (k % 3) * 360 + 30, (k // 3) * 360 + 30
        sp = sprite(i, 300).copy(); sp = Image.blend(sp, Image.new('RGB', sp.size, INK), .8); img.paste(sp, (x, y))
    a = ease(t / .5)
    if t > .1: gradient_text(img, (W / 2, 390 - (1 - a) * 80), 'YOUR DEAD', F('anton', 150))
    if t > .5: gradient_text(img, (W / 2, 545), 'PULSECHAIN NFTs', F('anton', int(120 * pop((t - .5) / .4))))
    if t > 1.6:
        b = ease((t - 1.6) / .4); text(img, (W / 2, 720 + (1 - b) * 60), 'ARE FIGHTERS NOW.', F('anton', int(104 * pop((t - 1.6) / .4))), YEL)
    return img

def s_wall(t):  # 4-10 s: 369 pixel fighters scrolling
    img = Image.new('RGB', (W, H), INK); size, gap = 200, 12; step = size + gap
    ids = list(range(1, 370)); random.Random(7).shuffle(ids)
    off = t * 90
    for col in range(6):
        dirn = 1 if col % 2 else -1
        for row in range(-1, 7):
            y = row * step + ((off * dirn) % step) - 40; i = ids[(col * 11 + row * 5 + int(off * dirn // step) * 6) % 369]
            img.paste(sprite(i, size), (col * step - 60, int(y)))
    ov = Image.new('RGB', (W, H), INK); m = Image.new('L', (W, H)); md = ImageDraw.Draw(m)
    md.rounded_rectangle([110, 330, W - 110, 770], 40, fill=225); img.paste(ov, (0, 0), m.filter(ImageFilter.GaussianBlur(30)))
    gradient_text(img, (W / 2, 450), '369', F('anton', int(190 * pop(t / .5))))
    text(img, (W / 2, 590), 'PIXEL BRAWL FIGHTERS', F('anton', 78))
    if t > 1.5: text(img, (W / 2, 690), 'every one a one-of-one', F('inter-800', 40), CYAN)
    if t > 3:
        tags = ['ZOMBIE', 'ALIEN', 'ROBOT', 'GOLD']; k = min(4, int((t - 3) / .5) + 1)
        for j in range(k):
            x = W / 2 + (j - 1.5) * 215; d = ImageDraw.Draw(img); d.rounded_rectangle([x - 95, 800, x + 95, 860], 14, fill=[(143, 191, 122), (127, 214, 230), (169, 179, 196), (245, 197, 66)][j]); d.text((x, 830), tags[j], font=F('inter-800', 30), fill=INK, anchor='mm')
        if t > 4.5: text(img, (W / 2, 910), 'rare skins', F('inter-600', 30), (190, 180, 230))
    d = ImageDraw.Draw(img); d.rectangle([0, H - 10, W, H], fill=PURPLE)
    return img

def s_fight(t):  # 10-17 s: a fight, #36 vs #134
    img = bg(t, CYAN); d = ImageDraw.Draw(img)
    # floor
    d.polygon([(0, 820), (W, 820), (W, H), (0, H)], fill=(20, 12, 40));
    for k in range(12): d.line([(W / 2 + (k - 6) * 60, 820), (W / 2 + (k - 6) * 260, H)], fill=(60, 30, 110), width=3)
    A, B = 36, 134; size = 320
    # timeline of hits: (time, attacker 0/1, damage)
    hits = [(0.9, 0, 18), (1.7, 1, 22), (2.5, 0, 25), (3.2, 1, 14), (3.9, 0, 30), (4.6, 0, 40)]
    hp = [100, 100]; shake = 0; flash = None
    for ht, who, dmg in hits:
        if t >= ht: hp[1 - who] = max(0, hp[1 - who] - dmg)
        if 0 <= t - ht < .25: shake = (1 - (t - ht) / .25) * 18; flash = 1 - who
    ko = hp[1] <= 0
    def pose(side):
        base = 80 if side == 0 else W - 80 - size
        bob = math.sin(t * 6 + side) * 8; lunge = 0
        for ht, who, _ in hits:
            dt = t - ht + .15
            if who == side and 0 <= dt < .3: lunge = math.sin(dt / .3 * math.pi) * 150
        x = base + (lunge if side == 0 else -lunge); y = 440 + bob
        if side == 1 and ko and t > 4.6: y += min(90, (t - 4.6) * 300)
        return int(x + (random.Random(int(t * 30)).uniform(-shake, shake) if flash == side else 0)), int(y)
    for side, i in ((0, A), (1, B)):
        sp = sprite(i, size)
        if side == 1: sp = sp.transpose(Image.FLIP_LEFT_RIGHT)
        if flash == side: sp = Image.blend(sp, Image.new('RGB', sp.size, WHITE), .45)
        x, y = pose(side)
        m = Image.new('L', sp.size, 255)
        if side == 1 and ko and t > 4.6: sp = Image.blend(sp.convert('L').convert('RGB'), Image.new('RGB', sp.size, INK), min(.7, (t - 4.6) * 1.5))
        img.paste(sp, (x, y))
    # hit sparks
    for ht, who, dmg in hits:
        dt = t - ht
        if 0 <= dt < .35:
            cx = W / 2 + (170 if who == 0 else -170); cy = 600
            for k in range(14):
                a = k / 14 * 2 * math.pi; r = 30 + dt * 500; s = 18
                d.rectangle([cx + math.cos(a) * r - s / 2, cy + math.sin(a) * r - s / 2, cx + math.cos(a) * r + s / 2, cy + math.sin(a) * r + s / 2], fill=[YEL, PINK, CYAN][k % 3])
            text(img, (cx, cy - 120 - dt * 80), f'-{dmg}', F('anton', 70), YEL)
    # HP bars
    for side in (0, 1):
        x0 = 60 if side == 0 else W / 2 + 30; w = W / 2 - 90
        d.rounded_rectangle([x0, 60, x0 + w, 110], 12, fill=(40, 20, 60)); fw = w * hp[side] / 100
        if fw > 0: d.rounded_rectangle([x0 if side == 0 else x0 + w - fw, 60, (x0 + fw) if side == 0 else x0 + w, 110], 12, fill=CYAN if side == 0 else PINK)
        text(img, (x0 + (10 if side == 0 else w - 10), 145), ['#36 · TANK', '#134 · MAGE'][side], F('inter-800', 34), WHITE, 'lm' if side == 0 else 'rm')
    text(img, (W / 2, 85), 'VS', F('anton', 64), YEL)
    if ko and t > 4.8: gradient_text(img, (W / 2, 330), 'K.O.!', F('anton', int(220 * pop((t - 4.8) / .4))), colors=(YEL, PINK, PURPLE))
    if t > 5.6: text(img, (W / 2, 960), 'Versus anytime · Tournaments every 3 hours', F('inter-800', 38))
    return img

def s_features(t):  # 17-23 s
    img = bg(t, PURPLE)
    gradient_text(img, (W / 2, 150), 'PLAY FREE. FIGHT REAL PLAYERS.', F('anton', 72))
    items = [('🎮', 'Guest play: no wallet needed'), ('⚔️', 'Versus 1v1 · 2v2 · 3v3'), ('🏆', 'Weekly Collection Cup'), ('📅', 'Monthly Seasons & badges'), ('🥊', 'Your NFTs become fighters')]
    for k, (_, s) in enumerate(items):
        tt = t - .35 - k * .45
        if tt < 0: continue
        a = ease(tt / .35); y = 300 + k * 135; x = lerp(-700, 0, a)
        d = ImageDraw.Draw(img); d.rounded_rectangle([130 + x, y, W - 130 + x, y + 105], 22, fill=(26, 16, 48), outline=[CYAN, PURPLE, PINK, YEL, CYAN][k], width=4)
        sp = sprite([7, 42, 69, 101, 222][k], 85); img.paste(sp, (int(150 + x), y + 10))
        d.text((260 + x, y + 53), s, font=F('inter-800', 42), fill=WHITE, anchor='lm')
    return img

def s_token(t):  # 23-27 s
    img = bg(t, CYAN)
    s = int(330 * pop(t / .5)); c = COIN.resize((s, s), Image.LANCZOS); img.paste(c, (W // 2 - s // 2, 150 + (330 - s) // 2), c)
    gradient_text(img, (W / 2, 560), '$BRAWL', F('anton', 150))
    lines = ['1B fixed supply · no mint · no owner', '1% of every transfer burned', 'Launch liquidity locked · team locked 365 days', 'Stake · lock liquidity · earn']
    for k, l in enumerate(lines):
        if t > .8 + k * .5: text(img, (W / 2, 690 + k * 70), l, F('inter-800', 40), [WHITE, YEL, WHITE, CYAN][k])
    return img

def s_end(t):  # 27-30 s
    img = bg(t, PINK)
    ids = [36, 2, 134, 207, 47]
    for k, i in enumerate(ids):
        a = ease((t - k * .12) / .4); sz = 190; x = W / 2 + (k - 2) * 200 - sz / 2; y = lerp(1100, 150, a)
        img.paste(sprite(i, sz), (int(x), int(y)))
    gradient_text(img, (W / 2, 520), 'BRAWL', F('anton', int(230 * pop(t / .5))))
    text(img, (W / 2, 690), 'Every PulseChain NFT is a fighter.', F('inter-800', 46))
    if t > .8:
        d = ImageDraw.Draw(img); d.rounded_rectangle([250, 780, W - 250, 880], 50, fill=CYAN); d.text((W / 2, 830), 'brawlonpulse.xyz', font=F('anton', 64), fill=INK, anchor='mm')
    if t > 1.3: text(img, (W / 2, 950), 'Play free · no wallet needed', F('inter-600', 36), (200, 190, 240))
    return img

SCENES = [('hook', s_hook, 4), ('wall', s_wall, 6), ('fight', s_fight, 7), ('features', s_features, 6), ('token', s_token, 4), ('end', s_end, 3)]
XF = 0.35   # crossfade into each scene, done inside that scene's file

def frame(si, t):
    name, fn, dur = SCENES[si]; img = fn(t)
    if si > 0 and t < XF:                      # fade from the last frame of the previous scene
        pn, pf, pd = SCENES[si - 1]; img = Image.blend(pf(pd - 1 / FPS), img, t / XF)
    if si == len(SCENES) - 1 and t > dur - .4: img = Image.blend(img, Image.new('RGB', (W, H), INK), (t - (dur - .4)) / .4 * .0)
    return img

if __name__ == '__main__':
    if sys.argv[1] == 'stills':
        for si, t in [(0, 2.5), (1, 4), (2, 3.95), (2, 5.9), (3, 5.5), (4, 3.5), (5, 2.5)]:
            frame(si, t).save(f'/home/claude/promo/still-{SCENES[si][0]}-{t}.jpg', quality=88)
        print('stills done')
    else:
        parts = []
        for si, (name, fn, dur) in enumerate(SCENES):
            out = f'/home/claude/promo/{name}.mp4'; tmp = out.replace('.mp4', '.part.mp4')
            p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                                  '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', str(FPS), tmp], stdin=subprocess.PIPE)
            for n in range(int(dur * FPS)): p.stdin.write(frame(si, n / FPS).tobytes())
            p.stdin.close(); assert p.wait() == 0, name; os.replace(tmp, out); parts.append(out); print('scene', name, 'done', flush=True)
        open('/home/claude/promo/list.txt', 'w').write(''.join(f"file '{x}'\n" for x in parts))
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '/home/claude/promo/list.txt', '-c', 'copy', '/home/claude/promo/silent.mp4'], check=True)
        print('joined')
