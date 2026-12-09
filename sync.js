'use strict';
// ---------- your other device: a phone and a tablet kept in step ----------
// The Android app has no internet permission, so two devices meet in a folder instead: you pick one folder on each,
// and a folder-sync app (Syncthing, FolderSync, a cloud drive's "sync this folder") keeps it the same on both. Each
// device writes only its own file there ("Health sync - <device>.json", DeviceSync.kt) and reads the others'.
//
// The merge is record by record (one day's weigh-in, one day's food, one night, your profile …), three-way: for each
// record this device remembers what the other device had and what it had itself the last time they met. A record
// changed on one side only takes that side; changed on both, food lists are joined, steps keep the higher count and
// anything else keeps the newer edit. A record deleted on one side and untouched on the other is deleted on both;
// an edit beats a deletion. The first time two devices meet nothing is deleted, and where both hold a record the
// device with more history wins, so a new tablet never overwrites the phone.

const DEV = { folder: null, me: '', busy: false, at: 0, err: '', peers: [], dirty: false, timer: 0, merging: false };
const DEV_KEY = 'health.devsync';
// Kept per device and never synced: for each other device, the files already merged and the record hashes when last met.
function devMemo() { try { return JSON.parse(localStorage.getItem(DEV_KEY)) || {}; } catch (e) { return {}; } }
function devMemoPut(m) { try { localStorage.setItem(DEV_KEY, JSON.stringify(m)); } catch (e) { /* full: the next meeting is two-way, which deletes nothing */ } }

// The records, by section: dated maps (one record a day or a moment), maps of maps, and sections kept whole.
const DEV_DATED = ['weights', 'waist', 'steps', 'sleep', 'rhr', 'sleepx', 'wx', 'ex', 'food', 'full', 'lifts', 'prehab', 'swaps', 'hrv', 'tags', 'lab', 'hrd', 'cardio', 'pairs', 'calr', 'wmin'];
const DEV_NESTED = ['manual', 'held', 'ok', 'gone'];
const DEV_WHOLE = ['profile', 'settings', 'cleared', 'custom', 'plates', 'people', 'freq'];
function devUnits(st) {
  const m = new Map();
  for (const s of DEV_DATED) for (const k in st[s] || {}) m.set(`${s}|${k}`, st[s][k]);
  for (const s of DEV_NESTED) for (const sub in st[s] || {}) for (const k in st[s][sub] || {}) m.set(`${s}.${sub}|${k}`, st[s][sub][k]);
  for (const s of DEV_WHOLE) if (st[s] != null) m.set(`${s}|*`, st[s]);
  return m;
}
function devSet(st, u, v) {
  const [sec, k] = u.split('|'), [s, sub] = sec.split('.');
  if (k === '*') { if (v !== undefined) st[s] = v; return; }
  const o = sub ? ((st[s] ||= {})[sub] ||= {}) : (st[s] ||= {});
  if (v === undefined) delete o[k]; else o[k] = v;
}
// A short fingerprint of a record (FNV-1a over its JSON). Missing is ''.
function devHash(v) {
  if (v === undefined) return '';
  const t = JSON.stringify(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + t.length.toString(36);
}
// Both devices changed the same record.
function devResolve(u, lv, rv, preferR) {
  if (lv === undefined) return rv;   // an edit beats a deletion
  if (rv === undefined) return lv;
  const s = u.split('|')[0];
  if (s === 'food') {                // a meal logged on each: keep both, once each
    const seen = new Set(), out = [];
    for (const e of lv.concat(rv)) { const id = e.t ? 't' + e.t : JSON.stringify(e); if (!seen.has(id)) { seen.add(id); out.push(e); } }
    return out.slice(0, 80);
  }
  if (s === 'steps') return Math.max(lv, rv);
  if (s === 'freq') {
    const out = {};
    for (const m of new Set([...Object.keys(lv), ...Object.keys(rv)])) { out[m] = Object.assign({}, lv[m]); for (const id in rv[m] || {}) out[m][id] = Math.max(out[m][id] || 0, rv[m][id]); }
    return out;
  }
  if (s === 'custom') {
    const by = new Map((preferR ? lv.concat(rv) : rv.concat(lv)).map(f => [f.id, f]));
    return [...by.values()].slice(0, 300);
  }
  return preferR ? rv : lv;
}
// Merges the other device's state R into L, in place. base: { unit: [their hash, our hash] } from the last meeting,
// or null the first time. Returns what changed here and the base for next time.
function devMerge(L, R, base, rEdit = 0) {
  const lu = devUnits(L), ru = devUnits(R), first = !base;
  const richer = st => DEV_DATED.reduce((a, s) => a + Object.keys(st[s] || {}).length, 0);
  // Who wins a record both changed: the newer edit; on a first meeting, the device with more history.
  const preferR = first ? richer(R) > richer(L) : rEdit > (L.meta?.edit || 0);
  const next = {}, got = { added: 0, changed: 0, removed: 0, days: new Set() };
  for (const u of new Set([...lu.keys(), ...ru.keys()])) {
    const lv = lu.get(u), rv = ru.get(u), lh = devHash(lv), rh = devHash(rv), b = base?.[u];
    let out = lv;
    if (lh !== rh) {
      if (first || !b) out = lv === undefined ? rv : rv === undefined ? lv : devResolve(u, lv, rv, preferR);
      else if (b[0] === rh) out = lv;      // only this device changed it
      else if (b[1] === lh) out = rv;      // only the other device changed it (a deletion too)
      else out = devResolve(u, lv, rv, preferR);
    }
    const oh = devHash(out);
    if (oh !== lh) {
      devSet(L, u, out);
      lv === undefined ? got.added++ : out === undefined ? got.removed++ : got.changed++;
      const k = u.split('|')[1]; if (/^\d{4}-\d\d-\d\d$/.test(k)) got.days.add(k);
    }
    if (rh || oh) next[u] = [rh, oh];
  }
  return { got, base: next };
}

// ---------- the files ----------
function devInfo() { if (NATIVE) Object.assign(DEV, parse(nat('devStatus')) || {}); }
// What goes in this device's file: the data and every recording, the same as a backup, plus who wrote it and when.
function devPayload() { return JSON.stringify({ app: 'health-sync', v: 1, from: DEV.me, at: Date.now(), edit: S.meta.edit || 0, state: backupObj() }); }
// After a change, the file is written once things go quiet (20 s), and at once when the app goes to the background.
function devSoon() {
  if (!NATIVE || !DEV.folder || DEV.merging) return;
  DEV.dirty = true; clearTimeout(DEV.timer);
  DEV.timer = setTimeout(devWrite, 20000);
}
function devWrite() {
  clearTimeout(DEV.timer);
  if (!NATIVE || !DEV.folder || !DEV.dirty) return;
  DEV.dirty = false;
  try { saveFlush?.(); nat('devWrite', devPayload()); } catch (e) { logError(e, 'sync:write'); }
}
// Looks for the other devices' files; ones already merged and unchanged are not read again.
function devScan() {
  if (!NATIVE || !DEV.folder || DEV.busy) return;
  DEV.busy = true;
  nat('devScan', JSON.stringify(devMemo().seen || {}));
  // A folder that never answers (a sync app holding it) frees the button again.
  setTimeout(() => { if (DEV.busy) { DEV.busy = false; renderSoft(); } }, 20000);
}
// One other device's file, read: merged, remembered, and said in one line.
function devTakeIn(f) {
  let P;
  try { P = JSON.parse(f.text); } catch (e) { return null; }   // caught mid-copy: read again when it changes
  if (!obj(P) || P.app !== 'health-sync' || !obj(P.state)) return null;
  const who = str(P.from, 60) || f.name.replace(/^Health sync - |\.json$/g, '');
  const memo = devMemo(), peers = (memo.peers ||= {}), was = peers[f.name];
  const R = sanitize(P.state);
  snapshot(`Before syncing with ${who}`);
  DEV.merging = true;
  let res, recs = { added: 0, newer: 0 };
  try {
    res = devMerge(S, R, was ? was.base : null, num(P.edit, 0, 1e13) || 0);
    if (Array.isArray(P.state.recs)) recs = recMerge(P.state.recs);
  } finally { DEV.merging = false; }
  const n = res.got.added + res.got.changed + res.got.removed + recs.added + recs.newer;
  peers[f.name] = { who, base: res.base, at: Date.now(), wrote: num(P.at, 1e12, 1e13) };
  (memo.seen ||= {})[f.name] = f.at;
  devMemoPut(memo);
  if (n) { S = sanitize(S); S.meta.welcomed = true; save(); devSoon(); }
  return { who, n, days: res.got.days.size, recs: recs.added + recs.newer };
}
NEV.devsync = r => {
  if (!r) return;
  if (r.folder !== undefined) DEV.folder = r.folder;
  if (r.picked) { buzz('done'); DEV.dirty = true; devWrite(); devScan(); }
  if (r.written) DEV.at = r.written;
  if (r.err) { DEV.err = r.err; logError(new Error(r.err), 'sync'); }
  if (r.msg) toast(r.msg);
  if (Array.isArray(r.files)) DEV.peers = r.files.map(x => ({ name: str(x.name, 120), at: num(x.at, 0, 1e13) || 0 }));
  if (r.scanned != null) {
    DEV.busy = false; DEV.err = '';
    const lines = [];
    for (let t, i = 0; i < 6 && (t = nat('devTake')); i++) {
      const f = parse(t);
      const got = f && devTakeIn(f);
      if (got?.n) lines.push(`${devName(got.who)}: ${got.days ? plural(got.days, 'day') + ' updated' : plural(got.n, 'change')}${got.recs ? `, ${plural(got.recs, 'recording')}` : ''}`);
    }
    if (lines.length) toast(`Synced with ${lines.join(' · ')}`, 5000, { label: 'Undo', fn: () => { restoreSnapshot(); render(); toast('Sync undone'); } });
  }
  renderSoft();
};
// The other devices this one has met, newest first, for You › Data sources.
// A device's name as you know it, without the four letters that keep two alike apart.
function devName(s) { return String(s || '').replace(/ [a-z2-9]{4}$/, ''); }
function devPeers() {
  const m = devMemo().peers || {};
  return Object.values(m).sort((a, b) => b.at - a.at);
}
function devBlock() {
  const peers = devPeers();
  const how = `<ol class="sub steps"><li>On both devices, install a folder-sync app (Syncthing is free and stays on your Wi-Fi) and share one folder between them.</li><li>Here, and on the other device: <b>Choose the sync folder</b>.</li></ol>`;
  if (!DEV.folder) return `${para('Use Health on a phone and a tablet with one diary: each writes its own file to a shared folder and reads the other’s.')}${how}
    <div class="rowb"><button class="solid" data-act="devpick">Choose the sync folder</button></div>`;
  const met = peers.length ? `Last synced with ${peers.map(p => `<b>${esc(devName(p.who))}</b> ${ago(p.at)}`).join(', ')}.` : 'No other device’s file here yet.';
  return `${para(`<b>${esc(devName(DEV.me))}</b>, syncing through <b>${esc(DEV.folder)}</b>. ${met}`)}
    ${DEV.err ? para(esc(DEV.err), 'flag') : ''}
    <div class="rowb"><button class="solid" data-act="devnow" ${DEV.busy ? 'disabled' : ''}>${DEV.busy ? 'Syncing…' : 'Sync now'}</button><button class="ghost" data-act="devpick">Change folder</button></div>
    <p class="note"><button class="link" data-act="devunlink">Stop syncing</button>: nothing here is deleted.</p>
    ${peers.length ? '' : `<details class="inner"><summary>How to set it up</summary>${how}</details>`}`;
}
function devAct(a) {
  switch (a) {
    case 'devpick': nat('devPick'); return true;
    case 'devnow': buzz('tick'); DEV.dirty = true; devWrite(); devScan(); renderSoft(); return true;
    case 'devunlink': nat('devUnlink'); DEV.folder = null; buzz('tick'); render(); return true;
  }
  return false;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('sync.js');
