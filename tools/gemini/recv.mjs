// 本機接收器：瀏覽器端把 AI Studio 產出的圖 POST 過來，存進 tools/gemini/raw/
// 用法：node tools/gemini/recv.mjs  （只監聽 127.0.0.1:8799）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW = path.join(path.dirname(fileURLToPath(import.meta.url)), 'raw');
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Name',
  'Access-Control-Allow-Private-Network': 'true',
};

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.method === 'GET' && req.url.startsWith('/ref/')) { // 地圖用的路線參考線稿（tools/gemini/ref/<id>.png）
    const id = decodeURIComponent(req.url.slice(5)).replace(/\.png$/, '');
    const f = path.join(path.dirname(RAW), 'ref', id + '.png');
    if (!/^[a-z0-9_\-]+$/i.test(id) || !fs.existsSync(f)) { res.writeHead(404, cors); return res.end(); }
    res.writeHead(200, { ...cors, 'Content-Type': 'image/png' }); return res.end(fs.readFileSync(f));
  }
  if (req.method === 'GET' && req.url.startsWith('/jobs')) {
    // /jobs?kind=cars|sky|map&aspect=4:3&only=ae86,crown  → [{name,prompt,aspect}]
    const u = new URL(req.url, 'http://x');
    const kind = u.searchParams.get('kind'), aspect = u.searchParams.get('aspect');
    const only = (u.searchParams.get('only') || '').split(',').filter(Boolean);
    const skip = u.searchParams.get('skipDone') !== '0';
    import('./jobs.mjs').then((m) => {
      const fn = { cars: m.carJobs, sky: m.skyJobs, map: m.mapJobs, tex: m.texJobs }[kind];
      let jobs = fn ? fn() : [];
      if (aspect) jobs = jobs.filter((j) => j.aspect === aspect);
      if (only.length) jobs = jobs.filter((j) => only.some((o) => j.id === o || j.id.startsWith(o + '/')));
      jobs = jobs.map((j) => ({ name: j.out.replace(/\//g, '/').replace(/^(\w+)\/(.+)\/(\w+)$/, '$1/$2_$3'), prompt: j.prompt, aspect: j.aspect, ref: j.ref ? j.id : null }));
      if (skip) jobs = jobs.filter((j) => !fs.existsSync(path.join(RAW, (j.name.startsWith('cars/') ? j.name.replace(/_([a-z0-9]+)$/i, '/$1') : j.name) + '.png')));
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify(jobs));
    });
    return;
  }
  if (req.method !== 'POST') { res.writeHead(404, cors); return res.end(); }
  const name = decodeURIComponent(req.headers['x-name'] || '');
  if (!/^[a-z0-9_\-]+\/[a-z0-9_\-]+$/i.test(name)) { res.writeHead(400, cors); return res.end('bad name'); }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const buf = Buffer.concat(chunks);
    const rel = name.startsWith('cars/') ? name.replace(/_([a-z0-9]+)$/i, '/$1') : name;
    const out = path.join(RAW, rel + '.png');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
    console.log('saved', out, buf.length);
    res.writeHead(200, cors);
    res.end('ok ' + buf.length);
  });
}).listen(8799, '127.0.0.1', () => console.log('listening 127.0.0.1:8799'));
