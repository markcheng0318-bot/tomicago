// 貼進 AI Studio 頁面的 console / javascript_tool 執行：
// 逐一送出提示詞 → 等圖 → 用 POST 丟給本機接收器 (tools/gemini/recv.mjs)。
// 用法：__runQueue([{name:'cars/ae86_rear', prompt:'...'}, ...]) ；進度看 window.__st
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const btn = (re) => $$('button').find((b) => re.test(((b.getAttribute('aria-label') || '') + ' ' + b.innerText).trim()));
  const imgs = () => $$('img').filter((i) => i.src.startsWith('data:image') && i.naturalWidth > 200);

  async function once(job) {
    // 新對話
    const nc = btn(/New chat/);
    if (nc) {
      nc.click();
      await sleep(600);
      const d = btn(/Discard and continue/);
      if (d) d.click();
      await sleep(1500);
    }
    const ta = $$('textarea').find((t) => /prompt/i.test(t.getAttribute('aria-label') || ''));
    if (!ta) throw new Error('no textarea');
    const before = imgs().length;
    ta.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, job.prompt);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(500);
    const run = btn(/^Run/);
    if (!run) throw new Error('no run button');
    run.click();
    const t0 = Date.now();
    while (Date.now() - t0 < 150000) {
      await sleep(1500);
      const tmp = btn(/Cancel and use Temporary chat/);
      if (tmp) tmp.click();
      const now = imgs();
      if (now.length > before) { await sleep(2000); break; }
      const txt = document.body.innerText;
      const bad = txt.match(/.{0,60}(RESOURCE_EXHAUSTED|rate limit|exceeded your|something went wrong|failed to generate|daily limit).{0,60}/i);
      if (bad) throw new Error('quota/error: ' + bad[0].replace(/\s+/g, ' '));
    }
    const im = imgs().pop();
    if (!im) throw new Error('timeout, no image');
    const blob = await (await fetch(im.src)).blob();
    const r = await fetch('http://127.0.0.1:8799/', { method: 'POST', headers: { 'X-Name': job.name }, body: blob });
    return im.naturalWidth + 'x' + im.naturalHeight + ' ' + (await r.text());
  }

  window.__runQueue = async (jobs) => {
    window.__st = { total: jobs.length, done: 0, log: [], running: true };
    for (const j of jobs) {
      try {
        const res = await once(j);
        window.__st.log.push(j.name + ' ' + res);
      } catch (e) {
        window.__st.log.push(j.name + ' ERR ' + e.message);
        if (/quota|error/i.test(e.message)) { window.__st.stopped = true; break; }
      }
      window.__st.done++;
      await sleep(1500);
    }
    window.__st.running = false;
  };
})();
