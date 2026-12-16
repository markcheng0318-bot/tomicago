#!/usr/bin/env python3
"""把 Gemini 的原圖（tools/gemini/raw/）處理成遊戲用的小圖（assets/gen/）：
   車輛：洋紅色背景去背、裁到車身範圍、縮小、存成帶透明的 webp；天空與地圖：縮小存 webp。
   最後寫 assets/gen/manifest.json，遊戲只會載入「確實存在」的圖。"""
import json, os, sys
from PIL import Image
import numpy as np
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..')
raw_dir = os.path.join(here, 'raw'); out_dir = os.path.join(root, 'assets', 'gen')

def key_magenta(img, purple_body=False):
    from scipy import ndimage
    im = img.convert('RGB').copy()
    # 右下角的 Gemini 星形浮水印：先塗成洋紅，一起被去背
    w, h = im.size; s = int(min(w, h) * 0.11)
    im.paste((255, 0, 255), (w - s, h - s, w, h))
    a = np.asarray(im).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # 洋紅度：紅藍都比綠高很多（包含背景上深紫色的地面陰影）
    m = np.minimum(r, b) - g
    bg = m > 40
    if purple_body:  # 紫色車身跟洋紅背景相連：背景只認「紅≈藍且很亮」的真洋紅，免得車身被當成背景
        bg = (m > 60) & (r > 170) & (b > 170) & (np.abs(r - b) < 40)
    # 只有「與圖片邊緣相連」的洋紅才算背景，車窗內透出的粉紅色會保留
    lab, n = ndimage.label(bg)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    border = border[border > 0]
    bgc = np.isin(lab, border)
    bgc = ndimage.binary_dilation(bgc, iterations=1) & (m > (45 if purple_body else 25))  # 邊緣再吃一圈洋紅暈
    alpha = np.where(bgc, np.clip((90 - m) / 60.0, 0, 1), 1.0)
    alpha = np.where(bgc & (m > 90), 0.0, alpha)
    # 車底與輪子之間被圍住的洋紅陰影：只處理車身最下方 25%、且紅≈藍（真洋紅，不是紫色車身）的像素
    rows = np.where((alpha > 0.5).any(axis=1))[0]
    if len(rows):
        y0 = int(rows[0] + (rows[-1] - rows[0]) * 0.75)
        pocket = (m > 40) & (np.abs(r - b) < 50) & (np.arange(alpha.shape[0])[:, None] >= y0)
        alpha = np.where(pocket, np.clip((95 - m) / 55.0, 0, 1), alpha)
        bgc = bgc | pocket
    # 去洋紅溢色：邊緣半透明像素把紅藍超出綠的部分壓回去
    spill = np.clip(np.minimum(r, b) - g, 0, 255)
    edge = bgc & (alpha > 0)
    out = a.copy()
    out[..., 0] = np.where(edge, r - spill * 0.9, r); out[..., 2] = np.where(edge, b - spill * 0.9, b)
    # 車窗／尾翼縫隙透出的洋紅背景：先處理「被圍住的純洋紅」（綠色接近 0），一律改成深色玻璃
    mn = np.minimum(r, b)
    pure = (~bgc) & (m > 70) & (g < 0.25 * mn) & (r > 190) & (b > 190) & (np.abs(r - b) < 40)  # 真正的洋紅（紅≈藍且很亮），紫色車身不是
    for c, v in enumerate((30, 34, 42)): out[..., c] = np.where(pure, v, out[..., c])
    # 淡粉紅玻璃（透過玻璃看到的洋紅）：紫色車身（galant）的紫跟粉紅太接近，這台跳過，只靠上面的純洋紅規則
    if len(rows) and not purple_body:
        top = (np.arange(alpha.shape[0])[:, None] <= int(rows[0] + (rows[-1] - rows[0]) * 0.46))
        glass = (~bgc) & (m > 22) & (r > 135) & (b > 135) & (np.abs(r - b) < 60)
        faint = top & (~bgc) & (r > 95) & (b > 80) & (m > 14) & (np.abs(r - b) < 75)
        gl = glass | faint
        for c, v in enumerate((g * 0.80 + 14, g * 0.85 + 18, g * 0.95 + 24)): out[..., c] = np.where(gl, v, out[..., c])
    # 車底陰影帶的洋紅色偏（很暗的紫色）：改成中性的黑灰陰影
    if len(rows):
        low = (np.arange(alpha.shape[0])[:, None] >= y0)
        shade = low & (m > 10) & (np.maximum(r, b) < 95) & (np.abs(r - b) < 40)
        for c in range(3): out[..., c] = np.where(shade, g, out[..., c])
    out = np.clip(out, 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([out, (alpha * 255).astype(np.uint8)]))

def trim_border(im):
    # 地圖插圖外圍偶爾有白邊／黑邊（模型畫出紙張或陰影）：逐邊裁掉幾乎純色的列與行，最多各裁 14%
    a = np.asarray(im.convert('L')).astype(np.float32); h, w = a.shape
    def flat(v): return v.std() < 20 and (v.mean() > 212 or v.mean() < 40)
    t = b = l = r = 0
    while t < h * 0.14 and flat(a[t, l:w - r or None]): t += 1
    while b < h * 0.14 and flat(a[h - 1 - b, :]): b += 1
    while l < w * 0.14 and flat(a[:, l]): l += 1
    while r < w * 0.14 and flat(a[:, w - 1 - r]): r += 1
    if t + b + l + r == 0: return im
    return im.crop((l + 3 if l else 0, t + 3 if t else 0, w - r - 3 if r else w, h - b - 3 if b else h))

def key_green(img):
    # 綠幕版（紫色車身用）：去背、去綠色溢色，車窗透出的綠改成深色玻璃
    from scipy import ndimage
    im = img.convert('RGB').copy()
    w, h = im.size; s = int(min(w, h) * 0.11)
    im.paste((0, 255, 0), (w - s, h - s, w, h))  # 右下角浮水印
    a = np.asarray(im).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = g - np.maximum(r, b)
    lab, _ = ndimage.label(m > 40)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bgc = np.isin(lab, border[border > 0])
    bgc = ndimage.binary_dilation(bgc, iterations=1) & (m > 15)
    alpha = np.where(bgc, np.clip((90 - m) / 75.0, 0, 1), 1.0)
    alpha = np.where((m > 90) & (g > 150), 0.0, alpha)  # 輪子間、車底被圍住的純綠
    out = a.copy()
    spill = m > 0  # 紫色車身本來就不會 g > max(r,b)，整張壓掉綠色溢色很安全
    out[..., 1] = np.where(spill, np.maximum(r, b), g)
    glass = (~bgc) & (alpha > 0) & (m > 14)
    lum = np.maximum(r, b)
    for c, v in enumerate((lum * 0.75 + 12, lum * 0.80 + 15, lum * 0.90 + 20)): out[..., c] = np.where(glass, v, out[..., c])
    out = np.clip(out, 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([out, (alpha * 255).astype(np.uint8)]))

def is_green_bg(img):
    r, g, b = img.convert('RGB').getpixel((4, 4))
    return g > 150 and r < 120 and b < 120

def crop_alpha(im, pad=6):
    bbox = im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
    if not bbox: return im
    x0, y0, x1, y1 = bbox
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))

# 產圖模型常把左右弄反，這裡依實際檢查結果修正。規定：rearL＝車頭朝左（看得到左側），rearR＝車頭朝右。
# 'swap'＝兩張檔名對調；'rearL'/'rearR'＝該張左右鏡像（兩張朝同一邊時）。重產某張圖後要重新檢查這張表。
FACING = {'crown': 'rearR', 'ae86': 'rearR', 'integra': 'rearR', 'skyline': 'rearL', 'civic': 'rearL',
          'bluebird': 'swap', 'galant': 'rearR',
          'rx7': 'swap', 'lancer': 'rearR'}

manifest = {'cars': {}, 'sky': [], 'map': []}
for kind in ('cars', 'sky', 'map'):
    base = os.path.join(raw_dir, kind)
    if not os.path.isdir(base): continue
    for dp, _, fs in os.walk(base):
        for f in sorted(fs):
            if not f.endswith('.png'): continue
            rel = os.path.relpath(os.path.join(dp, f), base)[:-4]
            im = Image.open(os.path.join(dp, f))
            dst = os.path.join(out_dir, kind, rel + '.webp'); os.makedirs(os.path.dirname(dst), exist_ok=True)
            if kind == 'cars':
                cid, view = rel.split(os.sep)
                fix = FACING.get(cid)
                if fix == 'swap' and view in ('rearL', 'rearR'):
                    view = 'rearR' if view == 'rearL' else 'rearL'
                    dst = os.path.join(out_dir, kind, cid, view + '.webp')
                elif fix == view:
                    im = im.transpose(Image.FLIP_LEFT_RIGHT)
                    # 鏡像後浮水印跑到左下角，先蓋掉
                    s = int(min(im.size) * 0.11); im = im.convert('RGB'); im.paste((0, 255, 0) if is_green_bg(im) else (255, 0, 255), (0, im.height - s, s, im.height))
                im = crop_alpha(key_green(im) if is_green_bg(im) else key_magenta(im, purple_body=(cid == 'galant'))); w = 720 if view in ('side', 'front34') else 560
                im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS); im.save(dst, 'WEBP', quality=84, method=6)
                manifest['cars'].setdefault(cid, []).append(view)
            else:
                w = 1792 if kind == 'sky' else 900
                im = im.convert('RGB')
                if kind == 'map': im = trim_border(im)
                if kind == 'sky': im = im.crop((0, 0, im.width, round(im.height * (0.52 if rel in ('jp-akina', 'tw-yangjin') else 0.66))))  # 前兩張山路圖是俯瞰角度，只取遠山
                im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS); im.save(dst, 'WEBP', quality=80, method=6)
                manifest[kind].append(rel)
# 同一台車各視角的車色不一致時（模型每張深淺不同），以車尾那張為準調整車身的色相／飽和度／亮度
TONE = {'silvia': (125, 180)}  # 車身色相範圍（PIL 的 H：0-255）
def tone_stats(a, hsv, lo, hi):
    mask = (a[..., 3] > 200) & (hsv[..., 0] >= lo) & (hsv[..., 0] <= hi) & (hsv[..., 1] > 50) & (hsv[..., 2] > 50)
    return mask, np.median(hsv[mask], axis=0)
for cid, (lo, hi) in TONE.items():
    def load(view):
        im = Image.open(os.path.join(out_dir, 'cars', cid, view + '.webp')).convert('RGBA')
        return np.asarray(im).astype(np.float32), np.asarray(im.convert('RGB').convert('HSV')).astype(np.float32)
    if 'rear' not in manifest['cars'].get(cid, []): continue
    _, ref = tone_stats(*load('rear'), lo, hi)
    for view in manifest['cars'][cid]:
        if view == 'rear': continue
        a, hsv = load(view); mask, cur = tone_stats(a, hsv, lo, hi)
        new = hsv.copy()
        new[..., 0] = hsv[..., 0] + (ref[0] - cur[0])
        new[..., 1] = hsv[..., 1] * (ref[1] / cur[1])
        new[..., 2] = hsv[..., 2] * (ref[2] / cur[2])
        u = np.clip(new, 0, 255).astype(np.uint8)
        rgb = np.asarray(Image.merge('HSV', [Image.fromarray(u[..., i]) for i in range(3)]).convert('RGB')).astype(np.float32)
        out = a.copy(); out[..., :3] = np.where(mask[..., None], rgb, a[..., :3])
        Image.fromarray(out.astype(np.uint8)).save(os.path.join(out_dir, 'cars', cid, view + '.webp'), 'WEBP', quality=84, method=6)
# ── 賽道材質（做成可無縫拼接）與路邊樹木（去背）──
def seamless(a):
    h, w = a.shape[:2]
    ramp = lambda n: np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / (n * 0.22), 0, 1)
    wt = (ramp(h)[:, None] * ramp(w)[None, :])[..., None]
    rolled = np.roll(a, (h // 2, w // 2), axis=(0, 1))
    mean = a.mean(axis=(0, 1))
    mix = (a - mean) * wt + (rolled - mean) * (1 - wt)
    norm = np.sqrt(wt ** 2 + (1 - wt) ** 2)  # 混合會讓對比變淡，補回來
    return np.clip(mean + mix / norm, 0, 255)

def key_tree(img):
    im = img.convert('RGB').copy(); w, h = im.size; s = int(min(w, h) * 0.11)
    im.paste((255, 0, 255), (w - s, h - s, w, h))
    a = np.asarray(im).astype(np.float32); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = np.minimum(r, b) - g
    alpha = np.clip((60 - m) / 45.0, 0, 1)
    out = a.copy(); spill = np.clip(m, 0, 255)
    out[..., 0] = r - spill; out[..., 2] = b - spill
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), alpha * 255]).astype(np.uint8))

tex_dir = os.path.join(raw_dir, 'tex')
if os.path.isdir(tex_dir):
    manifest['tex'] = []
    os.makedirs(os.path.join(out_dir, 'tex'), exist_ok=True)
    for f in sorted(os.listdir(tex_dir)):
        if not f.endswith('.png'): continue
        n = f[:-4]; im = Image.open(os.path.join(tex_dir, f)); dst = os.path.join(out_dir, 'tex', n + '.webp')
        if n.startswith('tree_'):
            im = crop_alpha(key_tree(im), pad=2)
            im = im.resize((round(im.width * 512 / im.height), 512), Image.LANCZOS); im.save(dst, 'WEBP', quality=86, method=6)
        else:
            c = im.convert('RGB').crop((0, 0, round(im.width * 0.88), round(im.height * 0.88)))  # 避開右下角浮水印
            c = Image.fromarray(seamless(np.asarray(c.resize((512, 512), Image.LANCZOS)).astype(np.float32)).astype(np.uint8))
            c.save(dst, 'WEBP', quality=86, method=6)
        manifest['tex'].append(n)

for k in manifest['cars']: manifest['cars'][k].sort()
manifest['sky'].sort(); manifest['map'].sort()
os.makedirs(out_dir, exist_ok=True)
json.dump(manifest, open(os.path.join(out_dir, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
print('manifest：車', sum(len(v) for v in manifest['cars'].values()), '張、天空', len(manifest['sky']), '張、地圖', len(manifest['map']), '張')
