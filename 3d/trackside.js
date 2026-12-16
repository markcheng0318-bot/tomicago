// 賽道擬真：照片材質的路面／草地／路肩、起伏的緣石、波形護欄、混凝土牆＋防護網、
// 彎道碎石區與輪胎牆、煞車距離牌、煞車胎痕、照片樹木。材質圖在 assets/gen/tex/，載不到就退回單色。
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const NAMES = ['asphalt', 'grass', 'gravel', 'concrete', 'tree_broad', 'tree_pine', 'tree_palm'];

export async function loadTextures() {
  const one = n => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = `/assets/gen/tex/${n}.webp`; setTimeout(() => res(null), 5000); });
  const imgs = await Promise.all(NAMES.map(one));
  return Object.fromEntries(NAMES.map((n, i) => [n, imgs[i]]));
}

function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); draw(g, w, h); return c; }
function texture(c, renderer, linear) {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
}
function tile(g, img, tw, th, W, H, fallback) {
  if (!img) { g.fillStyle = fallback; g.fillRect(0, 0, W, H); return; }
  for (let y = 0; y < H - 0.5; y += th) for (let x = 0; x < W - 0.5; x += tw) g.drawImage(img, x, y, tw + 0.5, th + 0.5);
}
// 把照片變成「細節貼圖」：每個色版除以自己的平均值，顏色交給材質的 color 決定
function detail(g, W, H) {
  const d = g.getImageData(0, 0, W, H), a = d.data, m = [0, 0, 0];
  for (let i = 0; i < a.length; i += 4) { m[0] += a[i]; m[1] += a[i + 1]; m[2] += a[i + 2]; }
  const n = a.length / 4; for (let k = 0; k < 3; k++) m[k] /= n;
  for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) a[i + k] = Math.min(255, a[i + k] / Math.max(1, m[k]) * 200);
  g.putImageData(d, 0, 0); return m;
}
const photoColor = m => new THREE.Color().setRGB(m[0] / 255, m[1] / 255, m[2] / 255, THREE.SRGBColorSpace);
const DETAIL_GAIN = (() => new THREE.Color().setRGB(200 / 255, 200 / 255, 200 / 255, THREE.SRGBColorSpace).r)();

// 草地／地面的顏色：綠色系的賽道往照片的自然綠靠攏（原本的顏色太卡通），沙地、高山岩地維持原色
export function groundColor(hex, photoMean) {
  const c = new THREE.Color(hex); if (!photoMean) return c;
  const hsl = c.getHSL({}); if (hsl.h > 0.19 && hsl.h < 0.45) c.lerp(photoColor(photoMean), 0.7);
  return c;
}
export function makeGroundDetail(TX, renderer) {
  if (!TX.grass) return { tex: null, mean: null, gain: 1 };
  let mean; const c = canvas(512, 512, (g, w, h) => { g.drawImage(TX.grass, 0, 0, w, h); mean = detail(g, w, h); });
  return { tex: texture(c, renderer), mean, gain: 1 / DETAIL_GAIN };
}

export function buildTrackside(ctx) {
  const { scene, renderer, tdef, TX, ground, rr, M, DS, PX, PY, PZ, FX, FZ, W2, loop, groundY, nightK, rain } = ctx;
  const touge = tdef.kind === 'touge', walled = !!tdef.wall && !touge, circuit = !touge && !walled;   // 山道的 wall＝緊貼路邊的護欄，不是混凝土牆
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const idx = k => loop ? ((k % M) + M) % M : clamp(k, 0, M);
  const point = (k, lat, dy) => { const i = idx(k); return [PX[i] - FZ[i] * lat, PY[i] + dy, PZ[i] + FX[i] * lat]; };

  // 沿路線的帶狀曲面。profile = [[橫向位置, 高度, u], …]（橫向往右為正）；k0..k1 是平滑線上的索引範圍
  function strip(profile, vScale, k0 = 0, k1 = M, vFrac = false) {
    const pos = [], uv = [], index = [], n = profile.length, rows = k1 - k0;
    for (let r = 0; r <= rows; r++) {
      const k = k0 + r, v = vFrac ? r / Math.max(1, rows) : k * DS / vScale;
      for (const [lat, dy, u] of profile) { pos.push(...point(k, lat, dy)); uv.push(u, v); }
      if (r < rows) for (let j = 0; j < n - 1; j++) { const a = r * n + j; index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); return g;
  }
  function mesh(geo, mat, name, cast) { const m = new THREE.Mesh(geo, mat); if (name) m.name = name; m.receiveShadow = true; m.castShadow = !!cast; scene.add(m); return m; }
  const std = o => new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide, ...o });
  function instances(geo, mat, list, name, cast) {   // list: [{p:[x,y,z], ry}]
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length); im.name = name; im.castShadow = !!cast; im.receiveShadow = true;
    list.forEach((o, i) => { Q.setFromAxisAngle(UP, o.ry || 0); P.set(...o.p); M4.compose(P, Q, S); im.setMatrixAt(i, M4); });
    im.instanceMatrix.needsUpdate = true; scene.add(im); return im;
  }

  // ───────── 彎道分析：每個點的彎曲半徑與轉向 ─────────
  const radius = new Float32Array(M + 1), turn = new Int8Array(M + 1), span = Math.max(2, Math.round(7 / DS));
  for (let k = 0; k <= M; k++) {
    const a = idx(k - span), b = idx(k + span), dot = clamp(FX[a] * FX[b] + FZ[a] * FZ[b], -1, 1), ang = Math.acos(dot);
    radius[k] = ang > 1e-4 ? (2 * span * DS) / ang : 1e6;
    turn[k] = ((FX[b] - FX[a]) * -FZ[k] + (FZ[b] - FZ[a]) * FX[k]) > 0 ? 1 : -1;   // 1＝右彎
  }
  function corners(maxR, pad = 0, minLen = 6) {   // 連續的彎：{k0,k1,dir,r}
    const out = []; let cur = null;
    for (let k = 0; k <= M; k++) {
      if (radius[k] < maxR && (!cur || cur.dir === turn[k])) { if (!cur) cur = { k0: k, k1: k, dir: turn[k], r: radius[k] }; cur.k1 = k; cur.r = Math.min(cur.r, radius[k]); }
      else if (cur) { if ((cur.k1 - cur.k0) * DS >= minLen) out.push(cur); cur = null; }
    }
    if (cur && (cur.k1 - cur.k0) * DS >= minLen) out.push(cur);
    const p = Math.round(pad / DS); return out.map(c => ({ ...c, k0: Math.max(0, c.k0 - p), k1: Math.min(M, c.k1 + p) }));
  }

  // ───────── 路面 ─────────
  {
    const CW = 1024, CH = 1024, roadW = W2 * 2, TILE = 10 / 3, mx = CW / roadW, my = CH / 10;
    const yellow = ['tw', 'cn', 'us', 'br', 'cl', 'kr', 'no'].includes(tdef.country);
    const c = canvas(CW, CH, g => {
      tile(g, TX.asphalt, TILE * mx, TILE * my, CW, CH, '#77787a');
      g.globalCompositeOperation = 'multiply'; g.fillStyle = touge ? '#a19d98' : '#8b8e95'; g.fillRect(0, 0, CW, CH); g.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 40; i++) { const x = rr() * CW, y = 80 + rr() * (CH - 160), r = 30 + rr() * 50, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rr() < 0.5 ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
      if (touge) {   // 山路：修補痕與裂縫
        for (let i = 0; i < 2; i++) { g.fillStyle = 'rgba(10,10,12,0.22)'; g.fillRect(CW * (0.1 + rr() * 0.6), 100 + rr() * 700, CW * (0.08 + rr() * 0.18), 60 + rr() * 140); }
        g.strokeStyle = 'rgba(12,12,14,0.5)'; g.lineWidth = 2;
        for (let i = 0; i < 5; i++) { let x = rr() * CW, y = 60 + rr() * 800; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 8; j++) { x += (rr() - 0.5) * 70; y += rr() * 22; g.lineTo(x, y); } g.stroke(); }
      }
      for (const u of [0.3, 0.7]) { const gr = g.createLinearGradient((u - 0.11) * CW, 0, (u + 0.11) * CW, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, `rgba(0,0,0,${touge ? 0.2 : 0.32})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect((u - 0.11) * CW, 0, 0.22 * CW, CH); }
      const lw = 0.16 * mx, inset = 0.22 * mx;
      g.fillStyle = 'rgba(236,236,230,0.9)'; g.fillRect(inset, 0, lw, CH); g.fillRect(CW - inset - lw, 0, lw, CH);
      if (touge) {
        if (yellow) { g.fillStyle = 'rgba(232,178,32,0.92)'; g.fillRect(CW / 2 - 0.17 * mx, 0, 0.11 * mx, CH); g.fillRect(CW / 2 + 0.06 * mx, 0, 0.11 * mx, CH); }
        else { g.fillStyle = 'rgba(236,236,230,0.85)'; g.fillRect(CW / 2 - 0.07 * mx, 0, 0.14 * mx, CH / 2); }
      }
      for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(40,40,44,${0.25 + rr() * 0.35})`; const x = rr() * CW, y = rr() * CH; if (x < inset + lw * 1.5 || x > CW - inset - lw * 1.5 || Math.abs(x - CW / 2) < 0.2 * mx) g.fillRect(x, y, 2, 3); }   // 標線磨損
    });
    const mat = new THREE.MeshStandardMaterial({ map: texture(c, renderer), roughness: 0.93 - 0.55 * rain, metalness: 0 });
    if (TX.asphalt) {   // 由照片明暗做法線貼圖，逆光和雨天時看得出顆粒
      const n = 256, src = canvas(n, n, g => g.drawImage(TX.asphalt, 0, 0, n, n)).getContext('2d').getImageData(0, 0, n, n).data;
      const nc = canvas(n, n, g => { const d = g.createImageData(n, n), h = (x, y) => src[(((y + n) % n) * n + (x + n) % n) * 4] / 255;
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = (h(x - 1, y) - h(x + 1, y)) * 3, dy = (h(x, y + 1) - h(x, y - 1)) * 3, l = Math.hypot(dx, dy, 1), i = (y * n + x) * 4; d.data[i] = (dx / l * 0.5 + 0.5) * 255; d.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; d.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; d.data[i + 3] = 255; }
        g.putImageData(d, 0, 0); });
      const nt = texture(nc, renderer, true); nt.repeat.set(roadW / TILE, 3); mat.normalMap = nt; mat.normalScale.setScalar(0.55 - 0.3 * rain);
    }
    mat.color.setScalar(0.9 - 0.3 * rain); mat.envMapIntensity = 0.45 + 0.35 * rain; if (rain > 0.12 && ctx.puddleTex) mat.roughnessMap = ctx.puddleTex;
    mesh(strip([[-W2, 0.04, 0], [W2, 0.04, 1]], 10), mat, 'road');
  }

  // ───────── 路肩與草地 ─────────
  const grassHex = tdef.grass ? tdef.grass[0] : '#4a9a4e';
  const inner = touge || walled ? W2 : W2 + 0.85;   // 山道、街道沒有整圈緣石
  if (walled) {   // 街道賽：路邊是水泥地
    const c = canvas(512, 512, g => { tile(g, TX.concrete, 256, 256, 512, 512, '#b9b7b0'); g.globalCompositeOperation = 'multiply'; g.fillStyle = '#a4a5a8'; g.fillRect(0, 0, 512, 512); g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, 512, 3); });
    const t = texture(c, renderer); t.repeat.set(5, 1);
    [-1, 1].forEach(s => mesh(strip([[s * inner, 0.03, 0], [s * (inner + 22), -1.6, 1]], 4), std({ map: t }), 'shoulder'));
  } else {
    // 8 公尺一段深淺交錯的割草紋（山道不做）
    let mean = null;
    const c = canvas(512, 1024, g => { tile(g, TX.grass, 512, 512, 512, 1024, '#5d8a45'); mean = detail(g, 512, 1024); if (!touge) { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(0, 0, 512, 512); } });
    const t = texture(c, renderer); t.repeat.set(5.5, 1);
    const col = groundColor(grassHex, ground.mean); if (TX.grass) col.multiplyScalar(1 / DETAIL_GAIN);
    const mat = std({ map: t, color: col, roughness: 0.97 });
    [-1, 1].forEach(s => mesh(strip([[s * inner, touge ? 0.02 : 0.0, 0], [s * (inner + 22), -1.6, 1]], 8), mat, 'shoulder'));
  }
  const gravelMat = (() => { const c = canvas(512, 512, g => tile(g, TX.gravel, 512, 512, 512, 512, '#b09a76')); return std({ map: texture(c, renderer), color: 0xe8e2d8, roughness: 1 }); })();
  if (touge) {   // 山道：路邊一小條碎石
    const c = canvas(256, 512, g => { tile(g, TX.gravel, 256, 256, 256, 512, '#8d8577'); g.globalCompositeOperation = 'multiply'; g.fillStyle = '#9b968e'; g.fillRect(0, 0, 256, 512); g.globalCompositeOperation = 'source-over'; });
    const mat = std({ map: texture(c, renderer), roughness: 1 });
    [-1, 1].forEach(s => mesh(strip([[s * W2, 0.035, 0], [s * (W2 + 1.1), 0.0, 1]], 2.2), mat, 'shoulder'));
  }

  // ───────── 緣石（只在彎道，紅白沿行進方向交錯、中間微微拱起）─────────
  if (!touge) {
    const cols = tdef.rumble || ['#d62828', '#f1f1f1'];
    const c = canvas(128, 256, g => {
      for (let i = 0; i < 4; i++) { g.fillStyle = cols[i % 2]; g.fillRect(0, i * 64, 128, 64); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, i * 64, 128, 3); }
      if (TX.concrete) { g.globalCompositeOperation = 'multiply'; tile(g, TX.concrete, 128, 128, 128, 256); g.globalCompositeOperation = 'source-over'; }
      for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(20,20,22,${0.08 + rr() * 0.18})`; g.fillRect(rr() * 46, rr() * 256, 3 + rr() * 8, 8 + rr() * 30); }   // 內側的輪胎擦痕
    });
    const mat = std({ map: texture(c, renderer), roughness: 0.62 });
    for (const k of corners(160, 9)) [-1, 1].forEach(s => mesh(strip([[s * W2, 0.045, 0], [s * (W2 + 0.45), 0.115, 0.5], [s * (W2 + 0.9), 0.02, 1]], 3, k.k0, k.k1), mat, 'kerb'));
    // 直線段：緣石位置補一條白邊
    const edge = std({ color: 0xc9c9c4, roughness: 0.8 });
    [-1, 1].forEach(s => mesh(strip([[s * W2, 0.038, 0], [s * (W2 + 0.9), 0.012, 1]], 3), edge, 'kerb'));
  }

  // ───────── 彎道外側：碎石緩衝區、輪胎牆 ─────────
  if (circuit) {
    for (const k of corners(85, 8)) { const s = -k.dir; mesh(strip([[s * (W2 + 0.95), 0.03, 0], [s * (W2 + 3.0), -0.1, 1]], 2.05, k.k0, k.k1), gravelMat, 'shoulder'); }
    const c = canvas(64, 128, g => { g.fillStyle = '#141518'; g.fillRect(0, 0, 64, 128); for (let i = 0; i < 4; i++) { g.fillStyle = '#2b2d32'; g.fillRect(0, i * 32 + 12, 64, 7); g.fillStyle = '#05060a'; g.fillRect(0, i * 32, 64, 3); } g.fillStyle = tdef.rumble ? tdef.rumble[0] : '#d62828'; g.fillRect(0, 34, 64, 12); g.fillStyle = '#e8e8e8'; g.fillRect(0, 66, 64, 12); });
    const list = [];
    for (const k of corners(48, 2)) { const s = -k.dir, step = Math.max(1, Math.round(1.15 / DS)); for (let i = k.k0; i <= k.k1; i += step) list.push({ p: point(i, s * (W2 + 2.75), 0.45), ry: 0 }); }
    instances(new THREE.CylinderGeometry(0.52, 0.52, 0.98, 14), std({ map: texture(c, renderer), roughness: 0.85 }), list, 'barrier', true);
  }

  // ───────── 護牆／護欄 ─────────
  if (walled) {
    const off = W2 * tdef.wall.off + 0.35, wH = Math.max(0.95, tdef.wall.h / ctx.SEG), cols = tdef.wall.cols;
    const c = canvas(256, 512, g => {   // x：牆腳→牆頂，y：沿路線
      tile(g, TX.concrete, 256, 256, 256, 512, '#c6c4be');
      for (let i = 0; i < 2; i++) { g.fillStyle = cols[i % 2]; g.globalAlpha = 0.92; g.fillRect(176, i * 256, 80, 256); g.globalAlpha = 1; }
      const sh = g.createLinearGradient(0, 0, 96, 0); sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh; g.fillRect(0, 0, 96, 512);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 256, 256, 3);
    });
    const wallMat = std({ map: texture(c, renderer), roughness: 0.78 });
    [-1, 1].forEach(s => mesh(strip([[s * off, 0.03, 0], [s * off, wH, 1]], 8), wallMat, 'barrier', true));
    const top = std({ color: 0xb8b6b0 }); [-1, 1].forEach(s => mesh(strip([[s * off, wH, 0], [s * (off + 0.35), wH, 1]], 8), top, 'barrier'));
    const fc = canvas(128, 128, g => { g.strokeStyle = 'rgba(205,210,218,0.95)'; g.lineWidth = 3; for (let i = -128; i <= 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i, 128); g.lineTo(i + 128, 0); g.stroke(); } g.fillStyle = 'rgba(190,195,205,1)'; g.fillRect(0, 0, 128, 0); g.fillRect(122, 0, 6, 128); });
    const ft = texture(fc, renderer); ft.repeat.set(2, 1);
    const fence = new THREE.MeshBasicMaterial({ map: ft, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: new THREE.Color(0.75, 0.77, 0.8).multiplyScalar(1 - 0.6 * nightK) });
    [-1, 1].forEach(s => mesh(strip([[s * (off + 0.2), wH, 0], [s * (off + 0.2), wH + 2.2, 1]], 2.2), fence, 'fence').receiveShadow = false);
    const posts = [], step = Math.round(4.4 / DS);
    for (let k = 0; k < M; k += step) [-1, 1].forEach(s => posts.push({ p: point(k, s * (off + 0.25), wH + 1.15), ry: Math.atan2(FX[k], FZ[k]) }));
    instances(new THREE.BoxGeometry(0.09, 2.3, 0.09), std({ color: 0x8b919b, metalness: 0.6, roughness: 0.45 }), posts, 'post');
  } else {
    const c = canvas(64, 256, g => { g.fillStyle = '#c3c8cf'; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${rr() < 0.5 ? '255,255,255' : '80,86,96'},${rr() * 0.3})`; g.fillRect(rr() * 64, rr() * 256, 1.5, 3 + rr() * 14); } g.fillStyle = 'rgba(40,44,52,0.45)'; g.fillRect(0, 0, 64, 2); });
    const white = touge && tdef.country === 'jp';   // 日本山道的護欄是白色烤漆
    const railMat = std(white ? { map: texture(c, renderer), color: 0xffffff, metalness: 0.15, roughness: 0.5, emissive: 0x2a2c30 } : { map: texture(c, renderer), metalness: 0.65, roughness: 0.42 });
    const posts = [], refl = [], step = Math.max(1, Math.round(2.2 / DS)), off = touge && tdef.wall ? W2 * tdef.wall.off + 0.35 : W2 + 3.2;
    [-1, 1].forEach(s => {   // 波形護欄：兩道起伏
      const p = [[0, 0.42], [-0.09, 0.5], [-0.01, 0.6], [-0.09, 0.7], [0, 0.8]].map(([d, y], i) => [s * (off + d), y, i / 4]);
      mesh(strip(p, 4), railMat, 'barrier', true);
      for (let k = 0; k < M; k += step) posts.push({ p: point(k, s * (off + 0.08), 0.4), ry: Math.atan2(FX[k], FZ[k]) });
      if (touge) for (let k = 0; k < M; k += step * 4) refl.push({ p: point(k, s * (off - 0.1), 0.62), ry: Math.atan2(FX[k], FZ[k]) });
    });
    instances(new THREE.BoxGeometry(0.11, 0.82, 0.11), std({ color: 0x7d838c, metalness: 0.55, roughness: 0.5 }), posts, 'post', true);
    instances(new THREE.BoxGeometry(0.05, 0.12, 0.09), new THREE.MeshStandardMaterial({ color: 0xff9a1f, emissive: 0xff7a00, emissiveIntensity: 0.3 + nightK * 2.4 }), refl, 'post');
  }

  // ───────── 煞車距離牌（急彎前 150／100／50 公尺）─────────
  const tight = corners(60, 0);
  if (circuit) {
    const boards = { 150: [], 100: [], 50: [] }, poles = [];
    for (const k of tight) for (const d of [150, 100, 50]) {
      const i = k.k0 - Math.round(d / DS); if (!loop && i < 0) continue;
      const j = idx(i); if (radius[j] < 150) continue;
      const p = point(i, -k.dir * (W2 + 2.0), 0); poles.push({ p: [p[0], p[1] + 0.35, p[2]] });
      boards[d].push({ p: [p[0], p[1] + 1.05, p[2]], ry: Math.atan2(-FX[j], -FZ[j]) });
    }
    for (const d of [150, 100, 50]) {
      const c = canvas(128, 96, g => { g.fillStyle = '#f4f4f1'; g.fillRect(0, 0, 128, 96); g.strokeStyle = '#d62828'; g.lineWidth = 7; g.strokeRect(4, 4, 120, 88); g.fillStyle = '#14161a'; g.font = '900 58px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(d), 64, 52); });
      instances(new THREE.PlaneGeometry(1.1, 0.82), std({ map: texture(c, renderer), roughness: 0.6 }), boards[d], 'board', true);
    }
    instances(new THREE.BoxGeometry(0.08, 0.7, 0.08), std({ color: 0x555a63 }), poles, 'post');
  }

  // ───────── 彎道前的煞車胎痕 ─────────
  {
    const c = canvas(32, 256, (g, w, h) => { const along = g.createLinearGradient(0, 0, 0, h); along.addColorStop(0, 'rgba(0,0,0,0)'); along.addColorStop(0.25, 'rgba(0,0,0,0.5)'); along.addColorStop(0.75, 'rgba(0,0,0,0.6)'); along.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = along; g.fillRect(5, 0, w - 10, h); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.6})`; g.fillRect(rr() * w, rr() * h, 1 + rr() * 2, 3 + rr() * 12); } });
    const mat = new THREE.MeshBasicMaterial({ map: texture(c, renderer), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.75 * (1 - 0.6 * rain), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const k of tight) for (let n = 0; n < 2; n++) {
      const k0 = k.k0 - Math.round((14 + rr() * 22) / DS), k1 = k.k0 + Math.round((4 + rr() * 8) / DS); if (k0 < 0 || k1 > M) continue;
      const c0 = (rr() - 0.5) * W2 * 1.1;
      for (const d of [-0.68, 0.68]) mesh(strip([[c0 + d - 0.17, 0.048, 0], [c0 + d + 0.17, 0.048, 1]], 1, k0, k1, true), mat, 'road').receiveShadow = false;
    }
  }
}

// ───────── 照片樹木：兩片十字交叉的去背照片 ─────────
export function billboardTrees(scene, renderer, list, img, maxW, maxH) {
  if (!img || !list || !list.length) return false;
  const asp = img.naturalWidth / img.naturalHeight, h = Math.min(maxH, maxW / asp), w = h * asp;
  const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  const pos = [], uv = [], nrm = [], index = [];
  [[1, 0], [0, 1]].forEach(([cx, cz], q) => {
    const b = q * 4;
    pos.push(-w / 2 * cx, 0, -w / 2 * cz, w / 2 * cx, 0, w / 2 * cz, -w / 2 * cx, h, -w / 2 * cz, w / 2 * cx, h, w / 2 * cz);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1); for (let i = 0; i < 4; i++) nrm.push(0, 1, 0);
    index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(index);
  const m = new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.4, side: THREE.DoubleSide });
  // 背面的法線不要翻轉，兩面受光一致，樹才不會一面全黑
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);'); };
  const im = new THREE.InstancedMesh(g, m, list.length); im.name = 'inst:' + (list.__t || 'tree'); im.castShadow = true; im.receiveShadow = false;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  list.forEach((o, i) => {
    Q.setFromAxisAngle(UP, o.rot); S.setScalar(o.s); P.set(o.x, o.y - 0.1, o.z); M4.compose(P, Q, S); im.setMatrixAt(i, M4);
    const v = 0.82 + ((i * 53) % 13) / 13 * 0.3; im.setColorAt(i, col.setRGB(v * (0.94 + ((i * 37) % 17) / 17 * 0.1), v, v * 0.95));
  });
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; scene.add(im); return true;
}
