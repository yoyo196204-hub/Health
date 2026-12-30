// What the web app hands the phone's screens, step by step: node test/record.js OUT.json opens the page as the Android
// app does (native.js SHELL), walks a script of taps and typed values, and writes each message, toast and change to the
// data. The native app's core (android engine/core) replays the same steps in CoreParityTest.kt and must answer the same.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), pw = require('playwright-core');
const SC = require('./record-steps.js');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const out = process.argv[2] || path.join(root, 'android/app/src/test/resources/core'), only = process.argv[3];

// Runs in the page. Finds a control on the native page by its label, the way a finger would.
const LIB = `
window.__find = (m, label, n = 0) => {
  const hits = [], P = [m.sheet && m.sheet.blocks ? m.sheet : null, m.page, m.add && m.add.form, m.heart && (m.heart.cardio || m.heart.am), m.insights && m.insights.page].filter(Boolean);
  for (const p of P) for (const b of p.blocks) {
    const hit = (l, i) => { if (l === label && i != null) hits.push([p.sig, i]); };
    if (b.t === 'btns') b.b.forEach(x => hit(x.l, x.i)); else if (b.t === 'seg') b.o.forEach(x => hit(x.l, x.i));
    else if (['row', 'tog', 'det', 'in', 'sel'].includes(b.t)) hit(b.l, b.i);
    else if (b.t === 'amt') { hit('−', b.dn); hit('+', b.up); }
    else if (b.t === 'h' && b.why) hit(b.why.l, b.why.i);
    if (b.a) b.a.forEach(x => hit(x.l, x.i));
  }
  return hits[n] || null;
};
// Every word on a part or a sheet the app now draws itself, as the page shows it: a folded part's words stay out.
window.__words = m => {
  const sh = document.querySelector('#sheet aside.sheet'), tab = m.insights && m.insights.page || m.heart && m.heart.cardio;
  const roots = sh && (m.sheet && m.sheet.kind === 'gen' || m.cover) ? [sh] : tab ? [...document.querySelector('#view').children].filter(c => !c.matches(PG_SKIP)) : [];
  const out = [], walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) out.push(c.textContent); else if (c.nodeType === 1 && !c.hidden && !c.matches('svg, script, .chev, .scrim') && !(n.nodeName === 'DETAILS' && !n.open && c.nodeName !== 'SUMMARY')) { out.push(' '); walk(c); out.push(' '); } } };
  roots.forEach(walk); return roots.length ? out.join('').split(/\\s+/).filter(Boolean) : undefined;
};
window.__sec = () => JSON.parse(JSON.stringify(S));
`;
async function record(browser, port, sc) {
  const now = new Date(sc.now);
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, colorScheme: 'dark', reducedMotion: sc.motion ? 'no-preference' : 'reduce', timezoneId: 'Asia/Kolkata' });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.dismiss().catch(() => {}));
  await p.clock.install({ time: now });
  await p.addInitScript(([s, stub]) => {
    if (!localStorage.getItem('health.v1')) { localStorage.setItem('health.v1', s); localStorage.setItem('health.gesthint2', '1'); }
    window.__sh = []; window.__toast = []; window.__calls = [];
    const log = n => (...a) => { window.__calls.push([n, ...a.map(x => typeof x === 'string' && x.length > 400 ? x.slice(0, 400) : x)]); };
    const N = { info: () => stub.info || '{"version":"3.390","code":490,"zepp":true,"gb":false,"ble":true,"fontScale":1}', haptic: () => true, shell: m => { window.__sh.push(JSON.parse(m)); }, shellToast: m => { window.__toast.push(JSON.parse(m)); },
      batteryFree: () => true, audio: () => '{"ringer":"normal","media":8,"mediaMax":15}', ringer: () => 'normal', setTheme: () => {}, scrAllowed: () => false, remindAllowed: () => true, updAutoOn: () => true };
    for (const k of ['saveFile', 'saveFileChecked', 'share', 'remind', 'remindAsk', 'hcRequest', 'hcRead', 'hcWriteWeights', 'bleConnect', 'bleAuto', 'bleDisconnect', 'bleForget', 'keepAwake', 'backupPick', 'backupWrite', 'devPick', 'devUnlink', 'devWrite', 'devScan',
      'ogPick', 'ogUnlink', 'ogCheck', 'ogWrite', 'openOpenGym', 'scrOpen', 'scrRead', 'updOnline', 'updScan', 'updPick', 'updForget', 'updAllow', 'updInstall', 'updAuto', 'openZepp', 'openGadgetbridge', 'copy', 'notifyNow', 'batteryAsk', 'usageWrite']) N[k] = log(k);
    N.backupStatus = () => stub.backup || '{"folder":null}'; N.devStatus = () => stub.dev || '{"folder":null,"me":"Pad ab12"}'; N.ogStatus = () => stub.og || '{"folder":null}';
    N.hcStatus = () => setTimeout(() => window.__fromNative('hc-status', stub.hc || null), 0);
    window.HealthNative = N;
  }, [JSON.stringify(sc.state), sc.stub || {}]);
  await p.goto(`http://localhost:${port}/index.html#today`); await p.waitForSelector('#view header');
  await p.evaluate(LIB); await p.waitForTimeout(400);
  const steps = []; let prev = null;
  for (const st of [['start'], ...sc.steps]) {
    const r = await p.evaluate(async ([st]) => {
      window.__toast.length = 0; window.__calls.length = 0; const n0 = window.__sh.length;
      const last = window.__sh[n0 - 1], [op, a, b, c] = st; let miss = null;
      const F = window.__fromNative;
      if (op === 'go') location.hash = a;
      else if (op === 'act') F('act', { act: a, d: b || {}, href: c });
      else if (op === 'tap') { const h = window.__find(last, a, b || 0); if (!h) miss = a; else F('act', { act: 'pgtap', d: { i: String(h[1]), s: h[0] } }); }
      else if (op === 'set') { const h = window.__find(last, a, c || 0); if (!h) miss = a; else F('act', { act: 'pgset', d: { i: String(h[1]), s: h[0], v: b } }); }
      else if (op === 'scrub') F('act', { act: 'pgscrub', d: { k: a, v: String(b) } });
      else if (op === 'query') F('query', { q: a });
      else if (op === 'ev') F(a, b);
      else if (op === 'undo') F('toastAct', {});
      else if (op === 'back') history.back();
      return miss;
    }, [st]);
    await p.waitForTimeout(st[0] === 'wait' ? st[1] : 420);
    const m = await p.evaluate(() => { shellSync(); return new Promise(r => setTimeout(() => r({ msg: window.__sh[window.__sh.length - 1], toast: window.__toast.slice(-1)[0] || null, calls: window.__calls.slice(), S: window.__sec(), miss: PGS.miss, words: window.__words(window.__sh[window.__sh.length - 1]), errs: errList().map(e => e.m) }), 30)); });
    if (r) errs.push(`step ${JSON.stringify(st)}: no control "${r}"`);
    const ch = {}; for (const k in m.S) { const j = JSON.stringify(m.S[k]); if (!prev || prev[k] !== j) ch[k] = m.S[k]; }
    prev = Object.fromEntries(Object.entries(m.S).map(([k, v]) => [k, JSON.stringify(v)]));
    const M = m.msg; for (const k of Object.keys(M)) if (M[k] == null) delete M[k];
    steps.push({ st, msg: M, toast: m.toast, calls: m.calls.filter(c => !/^(remind|devScan|haptic)$/.test(c[0])), words: m.words, ch: st[0] === 'start' ? undefined : ch, miss: M.cover ? m.miss : undefined });
  }
  const log = await p.evaluate(() => errList().map(e => `${e.m} @${e.at}`));
  await ctx.close();
  return { name: sc.name, now: sc.now, state: sc.state, stub: sc.stub || {}, steps, errs: errs.concat(log) };
}
(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
  }).listen(0);
  fs.mkdirSync(out, { recursive: true });
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--headless=new', '--disable-gpu'] });
  const list = SC.scenes().filter(s => !only || only.split(',').includes(s.name)), t0 = Date.now();
  let i = 0; const work = async () => { while (i < list.length) { const sc = list[i++]; const R = await record(browser, srv.address().port, sc);
    fs.writeFileSync(path.join(out, `${sc.name}.json`), JSON.stringify(R)); console.log(sc.name, R.steps.length, 'steps', (fs.statSync(path.join(out, `${sc.name}.json`)).size / 1024).toFixed(0) + ' KB', R.errs.slice(0, 5).join(' | ')); } };
  await Promise.all([work(), work(), work()]);
  await browser.close(); srv.close(); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
})().catch(e => { console.error(e); process.exit(1); });
