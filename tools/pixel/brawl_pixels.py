# Brawl Fighters pixel art generator (Brawl's own art, 2 Jan 2027).
# Draws a 32x32 pixel brawler for each of the 369 fighters from its DNA (tools/pixel/fighters.json, written by export-dna.mjs),
# so the picture matches the fighter's class in the game. Writes nft/img/<id>.png (512x512), nft/pixel/traits.json
# and a preview sheet. Run from the repo root: python3 tools/pixel/brawl_pixels.py [--preview-only]
import json, os, sys, hashlib
from PIL import Image

N = 32
INK = (18, 10, 28)
def hx(s): s = s.lstrip('#'); return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))
def shade(c, k): return tuple(max(0, min(255, int(v * k))) for v in c)

BACKGROUNDS = [('Neon Blue', '#1fb5ff'), ('Hot Pink', '#ff4fa3'), ('Arena Purple', '#8a4dff'), ('Lime', '#7ee05a'), ('Sunset', '#ff8a3d'),
               ('Teal', '#19c9b0'), ('Steel', '#7d8aa6'), ('Gold Rush', '#ffc93d'), ('Crimson', '#e8394d'), ('Midnight', '#2b2f5e')]
SKINS = [('Light', '#f2c9a0'), ('Tan', '#d9a06b'), ('Brown', '#a8693f'), ('Deep', '#6e4124'), ('Olive', '#c7a16d'), ('Pale', '#fbe3cf'),
         ('Zombie', '#8fbf7a'), ('Alien', '#7fd6e6'), ('Robot', '#a9b3c4'), ('Gold', '#f5c542')]
SKIN_W = [16, 16, 16, 14, 12, 10, 5, 4, 4, 3]            # rarer at the end
GLOVES = [('Red Gloves', '#e8394d'), ('Blue Gloves', '#2f7bff'), ('Black Gloves', '#2a2433'), ('White Gloves', '#f1f1f5'), ('Gold Gloves', '#f5c542'),
          ('Pink Gloves', '#ff5fb3'), ('Green Gloves', '#3cc46a')]
GLOVE_W = [22, 20, 16, 14, 6, 12, 10]
HAIR_COL = [('Black', '#1d1626'), ('Brown', '#5b3a22'), ('Blonde', '#f0c85a'), ('Red', '#d2452a'), ('Blue', '#3a7bff'), ('Pink', '#ff6fb8'), ('White', '#eceaf2'), ('Green', '#44c46a')]

def pick(rng_byte, items, weights=None):
    if not weights: return items[rng_byte % len(items)]
    t = sum(weights); r = rng_byte * t // 256; acc = 0
    for it, w in zip(items, weights):
        acc += w
        if r < acc: return it
    return items[-1]

class Canvas:
    def __init__(s, bg): s.px = [[None] * N for _ in range(N)]; s.bg = bg
    def set(s, x, y, c):
        if 0 <= x < N and 0 <= y < N and c is not None: s.px[y][x] = c
    def rect(s, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1): s.set(x, y, c)
    def pts(s, lst, c):
        for x, y in lst: s.set(x, y, c)
    def clear(s, lst):
        for x, y in lst:
            if 0 <= x < N and 0 <= y < N: s.px[y][x] = None
    def outline(s):
        add = []
        for y in range(N):
            for x in range(N):
                if s.px[y][x] is None and any(0 <= x + dx < N and 0 <= y + dy < N and s.px[y + dy][x + dx] not in (None, INK) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    add.append((x, y))
        for x, y in add: s.px[y][x] = INK
    def image(s, scale=16):
        im = Image.new('RGB', (N, N), s.bg)
        for y in range(N):
            for x in range(N):
                if s.px[y][x] is not None: im.putpixel((x, y), s.px[y][x])
        return im.resize((N * scale, N * scale), Image.NEAREST)

def background(c, bgc, style):
    # subtle arena pattern drawn straight onto the background colour
    dark, light = shade(bgc, 0.86), shade(bgc, 1.12)
    im = []
    for y in range(N):
        row = []
        for x in range(N):
            v = bgc
            if style == 0 and (x + y) % 8 == 0: v = light                       # diagonal stripes
            elif style == 1 and y >= 26: v = dark                               # floor
            elif style == 2 and ((x - 16) ** 2 + (y - 12) ** 2) > 250: v = dark # spotlight
            row.append(v)
        im.append(row)
    return im

def draw(f):
    d = bytes.fromhex(f['dna']); b = lambda i: d[i % 32]
    h2 = hashlib.sha256(bytes.fromhex(f['dna']) + b'pixel').digest(); r = lambda i: h2[i % 32]
    cls = f['cls']; T = {'Class': cls}
    bgname, bg = pick(r(0), BACKGROUNDS); bgc = hx(bg); T['Background'] = bgname
    skname, sk = pick(r(1), SKINS, SKIN_W); skin = hx(sk); T['Skin'] = skname
    gname, gl = pick(r(2), GLOVES, GLOVE_W); glove = hx(gl); T['Gloves'] = gname
    hcname, hc = pick(r(3), HAIR_COL); hair = hx(hc)
    c = Canvas(bgc); bgpx = background(c, bgc, r(4) % 3)
    sd, hl = shade(skin, 0.82), shade(skin, 1.1)

    # --- body (by class) ---
    if cls == 'Tank':
        body = hx(['#8d97ab', '#6f7a8f', '#b0822e', '#4f6b8c'][r(5) % 4]); T['Outfit'] = ['Steel Plate', 'Iron Plate', 'Bronze Plate', 'Blue Plate'][r(5) % 4]
    elif cls == 'Warrior':
        body = hx(['#e8394d', '#2f7bff', '#f1f1f5', '#2a2433', '#3cc46a'][r(5) % 5]); T['Outfit'] = ['Red Tank Top', 'Blue Tank Top', 'White Tank Top', 'Black Tank Top', 'Green Tank Top'][r(5) % 5]
    elif cls == 'Assassin':
        body = hx(['#2a2433', '#3b2f55', '#24303f', '#4a1f2e'][r(5) % 4]); T['Outfit'] = ['Black Hoodie', 'Plum Hoodie', 'Night Hoodie', 'Wine Hoodie'][r(5) % 4]
    else:
        body = hx(['#6a3bd6', '#1f4fb8', '#a12e6e', '#11706a'][r(5) % 4]); T['Outfit'] = ['Violet Robe', 'Sapphire Robe', 'Magenta Robe', 'Jade Robe'][r(5) % 4]
    bd, bl = shade(body, 0.78), shade(body, 1.15)
    c.rect(6, 24, 25, 31, body); c.rect(8, 23, 23, 23, body); c.clear([(6, 24), (25, 24)])
    c.rect(19, 24, 25, 31, bd)                                                   # right side in shadow
    if cls == 'Warrior':                                                         # bare shoulders, tank top straps
        c.rect(6, 24, 9, 31, skin); c.rect(22, 24, 25, 31, sd); c.rect(10, 23, 11, 31, body); c.rect(20, 23, 21, 31, bd)
        c.rect(12, 26, 19, 31, body); c.rect(12, 23, 19, 25, skin); c.rect(16, 23, 19, 25, sd)
    elif cls == 'Tank':
        c.rect(5, 23, 10, 26, bl); c.rect(21, 23, 26, 26, body); c.pts([(8, 28), (23, 28), (13, 29), (18, 29)], bd)  # pauldrons + rivets
    elif cls == 'Assassin':
        c.rect(14, 24, 17, 31, bd); c.pts([(15, 26), (16, 26)], bl)              # zip line
    else:
        trim = hx('#f5c542'); c.pts([(15, y) for y in range(24, 32)] + [(16, y) for y in range(24, 32)], trim)

    # --- neck + head ---
    c.rect(13, 21, 18, 23, sd)
    c.rect(10, 8, 21, 20, skin); c.clear([(10, 8), (21, 8), (10, 20), (21, 20)])
    c.rect(18, 9, 21, 19, sd); c.clear([(21, 8), (21, 20)])                      # cheek shadow
    c.pts([(11, 10), (11, 11)], hl)
    c.rect(9, 13, 9, 15, skin); c.rect(22, 13, 22, 15, sd)                       # ears
    if skname == 'Robot': c.pts([(12, 19), (14, 19), (16, 19), (18, 19)], shade(skin, 0.7)); c.pts([(9, 12), (22, 12)], hx('#ff4f4f'))

    # --- eyes ---
    eye = pick(b(3), ['Normal', 'Angry', 'Black Eye', 'Eye Patch', 'Squint', 'Glowing'], [30, 28, 12, 8, 14, 0 if cls != 'Mage' else 40])
    if cls == 'Mage' and b(4) % 3 == 0: eye = 'Glowing'
    T['Eyes'] = eye
    white, pupil = (250, 250, 255), INK
    if eye == 'Glowing':
        g = hx(['#5ff7ff', '#ff5fd7', '#ffe45f'][b(5) % 3]); c.rect(12, 13, 13, 14, g); c.rect(18, 13, 19, 14, g); c.pts([(11, 13), (20, 13)], shade(g, .7))
    elif eye == 'Squint':
        c.rect(12, 14, 13, 14, pupil); c.rect(18, 14, 19, 14, pupil)
    else:
        c.rect(12, 13, 13, 14, white); c.rect(18, 13, 19, 14, white); c.pts([(13, 14), (19, 14)], pupil); c.pts([(13, 13), (19, 13)], pupil)
        if eye == 'Black Eye': c.pts([(17, 12), (20, 12), (17, 15), (20, 15), (17, 13), (17, 14)], hx('#6b3fa0'))
        if eye == 'Eye Patch': c.rect(11, 12, 14, 15, INK); c.pts([(x, 11) for x in range(10, 22)], INK)
    brow = INK if eye in ('Angry', 'Black Eye') else shade(hair, .8)
    if eye == 'Angry' or cls == 'Warrior': c.pts([(11, 11), (12, 11), (13, 12), (20, 11), (19, 11), (18, 12)], brow)
    elif eye != 'Eye Patch': c.pts([(12, 11), (13, 11), (18, 11), (19, 11)], brow)

    # --- nose + mouth ---
    c.pts([(15, 15), (15, 16), (16, 16)], sd)
    mouth = pick(b(6), ['Grin', 'Gritted Teeth', 'Scowl', 'Gold Tooth', 'Mouthguard', 'Smirk'], [20, 20, 18, 8, 16, 18]); T['Mouth'] = mouth
    if mouth == 'Grin': c.pts([(13, 18), (18, 18)], INK); c.rect(14, 19, 17, 19, INK)
    elif mouth == 'Gritted Teeth': c.pts([(13, 18), (18, 18)], INK); c.rect(14, 18, 17, 18, white); c.rect(14, 19, 17, 19, INK); c.pts([(15, 18)], (190, 190, 205))
    elif mouth == 'Scowl': c.rect(14, 18, 17, 18, INK); c.pts([(13, 19), (18, 19)], INK)
    elif mouth == 'Gold Tooth': c.pts([(13, 18), (18, 18)], INK); c.rect(14, 18, 17, 18, white); c.pts([(16, 18)], hx('#f5c542')); c.rect(14, 19, 17, 19, INK)
    elif mouth == 'Mouthguard': c.pts([(13, 18), (18, 18)], INK); c.rect(14, 18, 17, 18, glove); c.rect(14, 19, 17, 19, INK)
    else: c.rect(14, 18, 17, 18, INK); c.pts([(18, 17)], INK)

    # --- extras on the face ---
    extra = pick(b(7), ['None', 'Scar', 'Plaster', 'Earring', 'Freckles', 'Bruise'], [34, 16, 14, 14, 10, 12]); T['Extra'] = extra
    if extra == 'Scar': c.pts([(19, 10), (20, 11), (19, 12)], hx('#b03a3a'))
    elif extra == 'Plaster': c.pts([(14, 16), (17, 16)], hx('#f3e2b5')); c.pts([(15, 16), (16, 16)], hx('#e0c88f'))
    elif extra == 'Earring': c.pts([(22, 16)], hx('#f5c542'))
    elif extra == 'Freckles': c.pts([(12, 16), (13, 17), (18, 16), (19, 17)], shade(skin, .72))
    elif extra == 'Bruise': c.pts([(11, 16), (12, 16), (12, 17)], hx('#7a4fb0'))

    # --- headwear / hair (by class) ---
    if cls == 'Tank':
        hat = pick(b(8), ['Steel Helmet', 'Horned Helmet', 'Visor Helmet', 'Crown'], [40, 24, 30, 6])
        m = hx('#9aa4b8') if hat != 'Crown' else hx('#f5c542'); md = shade(m, .75)
        if hat == 'Crown':
            c.rect(10, 5, 21, 8, m); c.pts([(10, 3), (10, 4), (13, 4), (15, 3), (16, 3), (15, 4), (16, 4), (18, 4), (21, 3), (21, 4)], m); c.pts([(15, 6), (16, 6)], hx('#e8394d')); c.pts([(12, 6), (19, 6)], hx('#2f7bff'))
        else:
            c.rect(9, 5, 22, 11, m); c.rect(18, 5, 22, 11, md); c.clear([(9, 5), (22, 5)]); c.pts([(15, y) for y in range(4, 11)], shade(m, 1.15))
            c.rect(9, 12, 10, 17, md); c.rect(21, 12, 22, 17, md)
            if hat == 'Horned Helmet': c.pts([(8, 4), (7, 3), (7, 2), (23, 4), (24, 3), (24, 2)], hx('#f1e6c8'))
            if hat == 'Visor Helmet': c.rect(11, 12, 20, 12, md)
        T['Head'] = hat
    elif cls == 'Warrior':
        hat = pick(b(8), ['Headband', 'Mohawk', 'Bandana', 'Spiky Hair', 'Bald'], [24, 22, 18, 22, 14])
        band = hx(['#e8394d', '#f1f1f5', '#2f7bff', '#2a2433'][b(9) % 4])
        if hat in ('Headband', 'Spiky Hair', 'Mohawk'):
            c.rect(10, 6, 21, 9, hair); c.rect(18, 6, 21, 9, shade(hair, .8))
        if hat == 'Headband': c.rect(10, 10, 21, 10, band); c.pts([(22, 10), (23, 11), (24, 12), (23, 12)], band)
        if hat == 'Mohawk': c.clear([(x, y) for y in range(6, 10) for x in range(10, 22) if x < 14 or x > 17]); c.rect(14, 2, 17, 9, hair); c.pts([(15, 1), (16, 1)], hair)
        if hat == 'Spiky Hair': c.pts([(10, 5), (11, 4), (13, 4), (14, 3), (16, 3), (17, 4), (19, 4), (20, 5), (21, 5)], hair)
        if hat == 'Bandana': c.rect(10, 5, 21, 10, band); c.rect(18, 5, 21, 10, shade(band, .8)); c.clear([(10, 5), (21, 5)]); c.pts([(12, 7), (17, 8), (14, 9)], shade(band, 1.2)); c.pts([(22, 9), (23, 10), (23, 11)], band)
        if hat == 'Bald': c.pts([(12, 9), (13, 9)], hl)
        T['Head'] = hat + (f' ({hcname})' if hat in ('Mohawk', 'Spiky Hair') else '')
    elif cls == 'Assassin':
        hat = pick(b(8), ['Hood', 'Hood and Mask', 'Ninja Mask', 'Shades and Cap'], [28, 30, 26, 16])
        hood = shade(body, 1.05)
        if hat.startswith('Hood'):
            c.rect(8, 4, 23, 11, hood); c.rect(8, 12, 9, 22, hood); c.rect(22, 12, 23, 22, shade(hood, .8)); c.clear([(8, 4), (23, 4), (9, 4), (22, 4)]); c.rect(19, 4, 23, 11, shade(hood, .8))
        if hat in ('Hood and Mask', 'Ninja Mask'): c.rect(10, 16, 21, 20, INK if hat == 'Ninja Mask' else shade(hood, .6)); c.clear([(10, 20), (21, 20)])
        if hat == 'Ninja Mask': c.rect(10, 7, 21, 11, INK); c.pts([(22, 9), (23, 10), (24, 10)], hx('#e8394d')); c.rect(10, 10, 21, 10, hx('#e8394d'))
        if hat == 'Shades and Cap':
            cap = hx(['#e8394d', '#2a2433', '#2f7bff'][b(9) % 3]); c.rect(10, 5, 21, 9, cap); c.rect(10, 9, 25, 9, shade(cap, .8)); c.rect(11, 12, 20, 14, INK); c.pts([(12, 12), (18, 12)], (120, 120, 160))
        T['Head'] = hat
    else:
        hat = pick(b(8), ['Wizard Hat', 'Hood of Stars', 'Halo', 'Flame Hair', 'Circlet'], [30, 20, 14, 20, 16])
        hatc = shade(body, 1.0)
        if hat == 'Wizard Hat':
            c.rect(8, 8, 23, 9, hatc); c.rect(10, 6, 21, 7, hatc); c.rect(12, 4, 19, 5, hatc); c.rect(14, 2, 18, 3, hatc); c.pts([(18, 1), (19, 0)], hatc)
            c.rect(10, 7, 21, 7, hx('#f5c542')); c.pts([(14, 4), (17, 3)], hx('#fff3a8'))
        elif hat == 'Hood of Stars':
            c.rect(8, 4, 23, 10, hatc); c.rect(8, 11, 9, 21, hatc); c.rect(22, 11, 23, 21, shade(hatc, .8)); c.clear([(8, 4), (23, 4)]); c.pts([(11, 6), (15, 5), (19, 7), (13, 8), (21, 9)], hx('#fff3a8'))
        elif hat == 'Halo':
            c.rect(10, 6, 21, 8, hair); c.pts([(x, 3) for x in range(11, 21)] + [(10, 4), (21, 4)], hx('#ffe45f'))
        elif hat == 'Flame Hair':
            fl = hx(['#ff8a3d', '#5ff7ff', '#c86bff'][b(9) % 3]); c.rect(10, 5, 21, 9, fl); c.pts([(10, 4), (12, 2), (12, 3), (13, 4), (15, 1), (15, 2), (15, 3), (16, 4), (18, 2), (18, 3), (20, 3), (21, 4)], fl); c.pts([(13, 6), (16, 5), (19, 6)], shade(fl, 1.25))
        else:
            c.rect(10, 6, 21, 9, hair); c.rect(10, 10, 21, 10, hx('#f5c542')); c.pts([(15, 10), (16, 10)], hx('#5ff7ff'))
        T['Head'] = hat

    # --- fists up: boxing gloves in guard, in front of the body ---
    gd, gh = shade(glove, .75), shade(glove, 1.2)
    cuff = (245, 245, 250) if gname != 'White Gloves' else hx('#e8394d')
    for x0 in (3, 22):
        c.rect(x0, 21, x0 + 6, 27, glove); c.clear([(x0, 21), (x0 + 6, 21), (x0, 27), (x0 + 6, 27)])
        c.rect(x0 + 4, 22, x0 + 6, 27, gd); c.pts([(x0 + 1, 22), (x0 + 2, 22), (x0 + 1, 23)], gh)
        c.rect(x0 + 1, 28, x0 + 5, 29, cuff); c.pts([(x0 + 1, 24), (x0 + 2, 25)], gd)   # thumb line
    c.outline()
    # paint the background under everything
    im = Image.new('RGB', (N, N))
    for y in range(N):
        for x in range(N): im.putpixel((x, y), c.px[y][x] if c.px[y][x] is not None else bgpx[y][x])
    T['Skill'] = f['skill']
    return im.resize((512, 512), Image.NEAREST), T

if __name__ == '__main__':
    root = os.path.dirname(os.path.abspath(__file__))
    fighters = json.load(open(os.path.join(root, 'fighters.json')))
    out = os.path.join(root, '..', '..', 'nft', 'pixel'); os.makedirs(out, exist_ok=True)
    img = os.path.join(root, '..', '..', 'nft', 'img'); os.makedirs(img, exist_ok=True)
    only_preview = '--preview-only' in sys.argv
    traits, tiles = {}, []
    for f in fighters:
        im, T = draw(f); traits[f['id']] = T
        if not only_preview: im.save(os.path.join(img, f"{f['id']}.png"), optimize=True)
        if f['id'] <= 48: tiles.append(im.resize((160, 160), Image.NEAREST))
    sheet = Image.new('RGB', (8 * 164 + 4, 6 * 164 + 4), (12, 8, 20))
    for i, t in enumerate(tiles): sheet.paste(t, (4 + (i % 8) * 164, 4 + (i // 8) * 164))
    sheet.save(os.path.join(out, 'preview.png'))
    json.dump(traits, open(os.path.join(out, 'traits.json'), 'w'), indent=0)
    print('done', len(traits))
