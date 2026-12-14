#!/usr/bin/env python3
"""把遊戲裡每條賽道的真實路線畫成「黑底白線」參考圖（ref/<id>.png），給 Gemini 畫地圖插圖時照著這條線畫。"""
import base64, json, os, re, struct
from PIL import Image, ImageDraw
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '..', '..', 'index.html'), encoding='utf-8').read()
m = re.search(r'^const RACER_DATA = (\{.*\});\s*$', src, re.M)
data = json.loads(m.group(1))
os.makedirs(os.path.join(here, 'ref'), exist_ok=True)
S = 1024
for tid, d in data.items():
    raw = base64.b64decode(d['map']); vals = struct.unpack('<%dh' % (len(raw) // 2), raw)
    pts = [(vals[i] / 4000 * (S - 160) + 80, vals[i + 1] / 4000 * (S - 160) + 80) for i in range(0, len(vals) - 1, 2)]
    img = Image.new('RGB', (S, S), (0, 0, 0)); dr = ImageDraw.Draw(img)
    path = pts + ([pts[0]] if d.get('loop') else [])
    dr.line(path, fill=(255, 255, 255), width=14, joint='curve')
    x, y = pts[0]; dr.ellipse((x - 16, y - 16, x + 16, y + 16), fill=(0, 255, 0))
    if not d.get('loop'): x, y = pts[-1]; dr.ellipse((x - 16, y - 16, x + 16, y + 16), fill=(255, 0, 0))
    img.save(os.path.join(here, 'ref', tid + '.png'))
print('已輸出', len(data), '張參考線稿到', os.path.join(here, 'ref'))
