#!/usr/bin/env node
// 用法：
//   node tools/gemini/gen.mjs --list-models                 列出你的金鑰可用的模型
//   node tools/gemini/gen.mjs --kind cars --only ae86       只畫一台車（五個視角）
//   node tools/gemini/gen.mjs --kind cars,sky,map           全部（已畫過的會跳過，--force 重畫）
//   node tools/gemini/gen.mjs --dry-run                     只列出要畫什麼、不呼叫 API
// 原圖存在 tools/gemini/raw/（不會進 git），再用 process.py 轉成遊戲用的小圖。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadKey, listModels, generateImage, DEFAULT_MODEL, sleep } from './lib.mjs';
import { carJobs, skyJobs, mapJobs } from './jobs.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), has = f => args.includes(f), val = f => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const key = loadKey();
if (!key && !has('--dry-run')) { console.error('找不到 Gemini 金鑰。請先在終端機執行：bash tools/gemini/setup-key.sh'); process.exit(1); }
const model = val('--model') || DEFAULT_MODEL;
if (has('--list-models')) { const ms = await listModels(key); console.log(ms.filter(m => /image|imagen|flash|pro/i.test(m)).join('\n')); process.exit(0); }
const kinds = (val('--kind') || 'cars,sky,map').split(','), only = val('--only') ? val('--only').split(',') : null;
let jobs = [];
if (kinds.includes('cars')) jobs.push(...carJobs(only ? only.filter(x => !x.includes('/')) .concat([]) : undefined).filter(j => !only || only.includes(j.id.split('/')[0]) || only.includes(j.id)));
if (kinds.includes('sky')) jobs.push(...skyJobs(only));
if (kinds.includes('map')) jobs.push(...mapJobs(only));
const view = val('--view'); if (view) jobs = jobs.filter(j => j.kind !== 'cars' || j.id.endsWith('/' + view));
console.log(`模型：${model}　共 ${jobs.length} 張${has('--dry-run') ? '（dry-run）' : ''}`);
let done = 0, skipped = 0, failed = 0;
for (const j of jobs) {
  const out = path.join(here, 'raw', j.out + '.png');
  if (fs.existsSync(out) && !has('--force')) { skipped++; continue; }
  if (has('--dry-run')) { console.log('•', j.out, '—', j.prompt.slice(0, 90) + '…'); continue; }
  const parts = [{ text: j.prompt }];
  if (j.ref) { const rp = path.join(here, j.ref); if (!fs.existsSync(rp)) { console.warn('✗', j.out, '缺少參考圖，請先執行 python3 tools/gemini/refs.py'); failed++; continue; } parts.push({ inlineData: { mimeType: 'image/png', data: fs.readFileSync(rp).toString('base64') } }); }
  try {
    const r = await generateImage({ key, model, parts, aspect: j.aspect });
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, r.buf); done++;
    console.log('✓', j.out, `(${Math.round(r.buf.length / 1024)} KB)`);
  } catch (e) { failed++; console.warn('✗', j.out, String(e.message).replace(key, '***')); }
  await sleep(1200);
}
console.log(`完成：新畫 ${done}、跳過 ${skipped}、失敗 ${failed}`);
