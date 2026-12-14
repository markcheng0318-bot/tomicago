// Gemini 圖片 API 的共用函式：讀金鑰（環境變數或 ~/.config/tomicago/gemini.env）、呼叫、重試、存檔。金鑰絕不印出來。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function loadKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const f = path.join(os.homedir(), '.config', 'tomicago', 'gemini.env');
  if (fs.existsSync(f)) {
    const m = fs.readFileSync(f, 'utf8').match(/^\s*GEMINI_API_KEY\s*=\s*(.+?)\s*$/m);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  return null;
}
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';

export async function listModels(key) {
  const r = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
  if (!r.ok) throw new Error(`列出模型失敗：HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
}

// parts：[{text}, {inlineData:{mimeType,data}}...]；回傳 {buf, mime, text}
export async function generateImage({ key, model = DEFAULT_MODEL, parts, aspect }) {
  const body = { contents: [{ parts }], generationConfig: { responseModalities: ['IMAGE'] } };
  if (aspect) body.generationConfig.imageConfig = { aspectRatio: aspect };
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`${BASE}/models/${model}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 429 || r.status >= 500) { await sleep(4000 * (attempt + 1)); continue; }
    const txt = await r.text();
    if (r.status === 400 && body.generationConfig.imageConfig && /imageConfig|aspect/i.test(txt)) { delete body.generationConfig.imageConfig; parts[0].text += ` Aspect ratio ${aspect}.`; continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${txt.slice(0, 300)}`);
    const j = JSON.parse(txt);
    const cand = j.candidates && j.candidates[0];
    const ps = (cand && cand.content && cand.content.parts) || [];
    const img = ps.find(p => p.inlineData && p.inlineData.data);
    if (img) return { buf: Buffer.from(img.inlineData.data, 'base64'), mime: img.inlineData.mimeType, text: ps.filter(p => p.text).map(p => p.text).join(' ') };
    const why = (cand && cand.finishReason) || (j.promptFeedback && j.promptFeedback.blockReason) || 'no image';
    if (attempt < 2 && why === 'no image') { await sleep(2000); continue; }
    throw new Error(`沒有收到圖片（${why}）${ps.map(p => p.text).filter(Boolean).join(' ').slice(0, 200)}`);
  }
  throw new Error('重試多次仍失敗');
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
