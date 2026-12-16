"""Colour-vision check of the real-browser screenshots made by tools/device-check.js.

Simulates protanopia, deuteranopia and tritanopia (Machado, Oliveira & Fernandes 2009, severity 1.0,
applied in linear RGB) and measures, for every pair of things a player must tell apart, the CIEDE2000
difference and the WCAG contrast ratio in each simulated vision.

An element passes against its background when at least one of its own colours (fill or outline)
reaches dE2000 >= 10 AND contrast >= 3:1 there. The scout and the crosshair are drawn two-tone on
purpose (bright fill + navy outline) so one of the two always carries the edge.

Run: python tools/cvd_check.py   (needs Pillow, numpy, scikit-image)
Writes docs/device-check/cvd-report.json, cvd-compare.png, cvd-main-zoom.png
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from skimage.color import deltaE_ciede2000, rgb2lab

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'docs', 'device-check')

MACHADO = {
    'protanopia': np.array([[0.152286, 1.052583, -0.204868],
                            [0.114503, 0.786281, 0.099216],
                            [-0.003882, -0.048116, 1.051998]]),
    'deuteranopia': np.array([[0.367322, 0.860646, -0.227968],
                              [0.280085, 0.672501, 0.047413],
                              [-0.011820, 0.042940, 0.968881]]),
    'tritanopia': np.array([[1.255528, -0.076749, -0.178779],
                            [-0.078411, 0.930809, 0.147602],
                            [0.004733, 0.691367, 0.303900]]),
}
VISIONS = ['normal'] + list(MACHADO)


def to_lin(c):
    c = np.asarray(c, dtype=float) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(l):
    l = np.clip(l, 0, 1)
    return np.where(l <= 0.0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - 0.055) * 255.0


def simulate(rgb, vision):
    """rgb: (..., 3) array 0-255 -> simulated (..., 3) 0-255."""
    rgb = np.asarray(rgb, dtype=float)
    if vision == 'normal':
        return rgb
    return to_srgb(to_lin(rgb) @ MACHADO[vision].T)


def contrast(a, b):
    def lum(c):
        l = to_lin(c)
        return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def de2000(a, b):
    la = rgb2lab(np.array([[a]]) / 255.0)
    lb = rgb2lab(np.array([[b]]) / 255.0)
    return float(deltaE_ciede2000(la, lb)[0, 0])


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=float)


def mean_region(img, box):
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    return img[y0:y1, x0:x1].reshape(-1, 3).mean(axis=0)


def mean_mask(img, center, radius, target, tol=60):
    """Mean colour of pixels within `radius` of `center` that are close to `target` (the drawn colour)."""
    h, w, _ = img.shape
    yy, xx = np.mgrid[0:h, 0:w]
    near = (xx - center[0]) ** 2 + (yy - center[1]) ** 2 <= radius ** 2
    close = np.linalg.norm(img - target, axis=2) < tol
    m = near & close
    return img[m].mean(axis=0), int(m.sum())


def judge(name, parts, bg, note=''):
    """parts: {label: rgb}; bg: rgb. Every vision: best part must reach dE>=10 and contrast>=3."""
    row = {'pair': name, 'note': note, 'visions': {}}
    ok_all = True
    for v in VISIONS:
        b = simulate(bg, v)
        comps = {}
        best_ok = False
        for label, rgb in parts.items():
            f = simulate(rgb, v)
            d, c = de2000(f, b), contrast(f, b)
            comps[label] = {'dE2000': round(d, 1), 'contrast': round(c, 2)}
            best_ok = bool(best_ok or (d >= 10 and c >= 3))
        row['visions'][v] = {'parts': comps, 'pass': best_ok}
        ok_all = ok_all and best_ok
    row['pass'] = ok_all
    return row


def main():
    meta = json.load(open(os.path.join(OUT, 'browser-results.json'), encoding='utf8'))
    main_img = np.asarray(Image.open(os.path.join(OUT, 'main.png')).convert('RGB'), dtype=float)
    board_img = np.asarray(Image.open(os.path.join(OUT, 'results-board.png')).convert('RGB'), dtype=float)
    lb_img = np.asarray(Image.open(os.path.join(OUT, 'leaderboard.png')).convert('RGB'), dtype=float)
    m = meta['screens']['main']
    if not m['scouts']:
        sys.exit('main.png has no scout in open sky; rerun tools/device-check.js')
    sc = m['scouts'][0]
    cx, cy = m['crosshair']['x'], m['crosshair']['y']
    ORANGE, NAVY = hexrgb('#ffb21f'), hexrgb('#003366')
    pairs = []

    WHITE = hexrgb('#ffffff')
    # 1. scout vs the sky around it (sampled above and below the scout, away from its trail)
    fill, nf = mean_mask(main_img, (sc['x'], sc['y']), 24, ORANGE)
    edge, ne = mean_mask(main_img, (sc['x'], sc['y']), 24, NAVY)
    halo, nh = mean_mask(main_img, (sc['x'], sc['y']), 26, WHITE, tol=40)
    sky = (mean_region(main_img, (sc['x'] - 20, sc['y'] - 55, sc['x'] + 20, sc['y'] - 35)) +
           mean_region(main_img, (sc['x'] - 20, sc['y'] + 35, sc['x'] + 20, sc['y'] + 55))) / 2
    parts = {'fill': fill, 'outline': edge}
    if nh:
        parts['halo'] = halo
    pairs.append(judge('scout vs sky beside it (screenshot)', parts, sky,
                       'pixels: fill %d, outline %d, white halo %d' % (nf, ne, nh)))
    # The scout flies anywhere between y=96 and y=664 and the sky is a dark-to-light gradient, so scan
    # the whole band (sky column x=40..200 of the same screenshot, decoration clouds included).
    scout_parts = {'fill': ORANGE, 'outline': NAVY}
    if nh:
        scout_parts['halo'] = WHITE
    band = [judge('y=%d' % y, scout_parts, mean_region(main_img, (40, y - 4, 200, y + 4))) for y in range(100, 661, 10)]
    worst = {}
    for v in VISIONS:
        rowv = min(band, key=lambda r: max(c['contrast'] for c in r['visions'][v]['parts'].values()))
        best = max(rowv['visions'][v]['parts'].items(), key=lambda kv: kv[1]['contrast'])
        worst[v] = {'at': rowv['pair'], 'carried by': best[0], **best[1]}
    pairs.append({'pair': 'scout vs sky, whole flight band y=100..660 (57 samples)', 'note': 'worst sample per vision',
                  'visions': {v: {'parts': {worst[v]['carried by'] + ' @ ' + worst[v]['at']:
                                            {'dE2000': worst[v]['dE2000'], 'contrast': worst[v]['contrast']}},
                                  'pass': all(r['visions'][v]['pass'] for r in band)} for v in VISIONS},
                  'pass': all(r['pass'] for r in band),
                  'failing samples': [r['pair'] for r in band if not r['pass']]})
    # (scouts are drawn BEHIND the cloud, so scout-vs-cloud never occurs on screen)

    # 2. crosshair vs cloud: the navy core carries it, the white arms match the cloud by design
    core, nc = mean_mask(main_img, (cx, cy), 22, NAVY)
    ring_bg = mean_region(main_img, (cx + 30, cy - 10, cx + 60, cy + 10))
    pairs.append(judge('crosshair vs cloud (screenshot)', {'navy core': core, 'white arms': WHITE}, ring_bg,
                       'core pixels %d' % nc))
    for y in (110, 440, 650):
        pairs.append(judge('crosshair vs sky at y=%d' % y, {'navy core': NAVY, 'white arms': WHITE},
                           mean_region(main_img, (40, y - 4, 200, y + 4))))
    # nerve ring + multiplier text (drawn while a scout is hidden), checked over cloud and over the band
    nerve = {'orange': ORANGE, 'navy edge': NAVY, 'white halo': WHITE}
    pairs.append(judge('nerve ring + multiplier vs cloud', nerve, ring_bg))
    pairs.append(judge('nerve ring + multiplier vs mid sky y=440', nerve, mean_region(main_img, (40, 436, 200, 444))))

    # 3. miss marker vs scout: identical colours by design (it marks where that scout WAS)
    shape = {}
    for label, (x, y) in (('scout', (sc['x'], sc['y'])), ('miss marker', (m['shot']['tx'], m['shot']['ty']))):
        _, n = mean_mask(main_img, (x, y), 16, ORANGE)
        shape[label] = n
    row = {'pair': 'miss marker vs scout', 'pass': None,
           'note': 'same colours in every vision, also normal vision (dE 0): told apart by SHAPE, not colour',
           'visions': {v: {'parts': {'marker vs scout': {'dE2000': 0.0, 'contrast': 1.0}}, 'pass': None} for v in VISIONS},
           'shape': {'orange pixels within 16 px': shape,
                     'scout': 'solid filled arrowhead, points along flight, keeps moving',
                     'miss marker': 'hollow 3 px X + growing ring + dashed line + MISS label, static, fades in 1 s'}}
    pairs.append(row)
    marker = {'orange': ORANGE, 'navy': NAVY, 'white halo': WHITE}
    pairs.append(judge('miss marker vs mid sky y=440', marker, mean_region(main_img, (40, 436, 200, 444))))
    # MISS pop-up text over the sky
    popup_bg = mean_region(main_img, (m['shot']['sx'] + 75, m['shot']['sy'] - 50, m['shot']['sx'] + 100, m['shot']['sy'] - 30))
    pairs.append(judge('MISS pop-up vs sky beside it', marker, popup_bg, 'orange text, navy outline, white halo'))

    # 4. results / board screen (dimmed)
    dim = mean_region(board_img, (120, 250, 160, 290))
    panel = mean_region(board_img, (600, 450, 680, 500))
    row_hl = mean_region(board_img, (600, 318, 800, 340))
    pairs.append(judge('results labels #8fd0ff vs dimmed screen', {'text': hexrgb('#8fd0ff')}, dim))
    pairs.append(judge('rank #ffd45a vs dimmed screen', {'text': hexrgb('#ffd45a')}, dim))
    pairs.append(judge('board: your score #ffd45a on highlight row', {'text': hexrgb('#ffd45a')}, row_hl))
    pairs.append(judge('board: other rows #8fd0ff on panel', {'text': hexrgb('#8fd0ff')}, panel))

    # 5. leaderboard.html (second monitor). The new-score row highlight is shown for up to 3 s.
    lb_top = mean_region(lb_img, (700, 95, 900, 115))
    lb_bottom = mean_region(lb_img, (700, 690, 900, 710))
    lb_new = mean_region(lb_img, (500, 150, 800, 195))
    for label, bg in (('top of gradient', lb_top), ('bottom of gradient', lb_bottom)):
        pairs.append(judge('leaderboard gold #ffd45a vs ' + label, {'text': hexrgb('#ffd45a')}, bg))
        pairs.append(judge('leaderboard blue #8fd0ff vs ' + label, {'text': hexrgb('#8fd0ff')}, bg))
    for label, col in (('score #ffd45a', '#ffd45a'), ('rank/pos #8fd0ff', '#8fd0ff'), ('name #ffffff', '#ffffff')):
        pairs.append(judge('leaderboard new-score row: ' + label, {'text': hexrgb(col)}, lb_new))

    report = {'method': 'Machado 2009 severity 1.0 in linear RGB; CIEDE2000 (skimage); WCAG 2 contrast; '
                        'pass = some part of the element reaches dE>=10 and contrast>=3 in that vision',
              'pairs': pairs,
              'failing': [p['pair'] for p in pairs if p['pass'] is False]}
    json.dump(report, open(os.path.join(OUT, 'cvd-report.json'), 'w', encoding='utf8'), indent=1)

    # comparison sheets
    def sim_img(img, v):
        return Image.fromarray(np.uint8(np.round(simulate(img, v))))
    tw, th = 640, 360
    sheet = Image.new('RGB', (tw * 4, th * 3 + 28), (20, 20, 20))
    dr = ImageDraw.Draw(sheet)
    for i, v in enumerate(VISIONS):
        dr.text((i * tw + 8, 8), v, fill=(255, 255, 255))
        for j, img in enumerate((main_img, board_img, lb_img)):
            sheet.paste(sim_img(img, v).resize((tw, th), Image.LANCZOS), (i * tw, 28 + j * th))
    sheet.save(os.path.join(OUT, 'cvd-compare.png'), optimize=True)
    box = (600, int(sc['y']) - 60, 1240, int(sc['y']) - 60 + 300)
    zoom = Image.new('RGB', (640 * 2, 300 * 2 + 40), (20, 20, 20))
    dz = ImageDraw.Draw(zoom)
    for i, v in enumerate(VISIONS):
        x, y = (i % 2) * 640, (i // 2) * 320
        zoom.paste(sim_img(main_img, v).crop(box), (x, y + 20))
        dz.text((x + 8, y + 4), v, fill=(255, 255, 255))
    zoom.save(os.path.join(OUT, 'cvd-main-zoom.png'), optimize=True)

    for p in pairs:
        worst = min(p['visions'].items(), key=lambda kv: max(c['contrast'] for c in kv[1]['parts'].values()))
        best_part = max(worst[1]['parts'].items(), key=lambda kv: kv[1]['contrast'])
        status = 'SHAPE' if p['pass'] is None else ('PASS' if p['pass'] else 'FAIL')
        print('%s  %-52s worst=%-12s %s dE %.1f contrast %.2f' % (status, p['pair'][:52], worst[0], best_part[0],
                                                               best_part[1]['dE2000'], best_part[1]['contrast']))
    print('failing:', report['failing'])


if __name__ == '__main__':
    main()
