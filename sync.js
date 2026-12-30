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

// ok: when this device last read the folder without trouble. status: the other devices' status files (SyncFolder.kt).
// bg, bgErr: the last check made while the app was closed, every 15 minutes, and what went wrong in it.
// How long after the last change the file is written, and how often the folder is looked at while the app is on screen.
// Listing a folder of a few small files costs a few milliseconds, and a look that finds nothing new repaints nothing.
const DEV_QUIET = 3000, DEV_LOOK = 5000;
const DEV = { folder: null, me: '', busy: false, at: 0, err: '', peers: [], dirty: false, timer: 0, merging: false, ok: 0, status: [], bg: 0, bgErr: '' };
const DEV_KEY = 'health.devsync';
// Kept per device and never synced: for each other device, the files already merged and the record hashes when last met.
function devMemo() { try { return JSON.parse(localStorage.getItem(DEV_KEY)) || {}; } catch (e) { logError(e, 'sync:memo'); return {}; } }
// When it cannot be kept, the next meeting is a first one, which deletes nothing: logged, not shown.
function devMemoPut(m) { try { localStorage.setItem(DEV_KEY, JSON.stringify(m)); } catch (e) { logError(e, 'sync:memo'); } }
// This install's id, made once: a device that is reinstalled starts its save counter again, and the id says so.
function devInst() {
  const m = devMemo();
  if (!m.inst) { m.inst = Math.random().toString(36).slice(2, 10); devMemoPut(m); }
  return m.inst;
}

// The records, by section: dated maps (one record a day or a moment), maps of maps, and sections kept whole.
const DEV_DATED = ['weights', 'waist', 'steps', 'sleep', 'rhr', 'sleepx', 'wx', 'ex', 'food', 'full', 'skip', 'lifts', 'prehab', 'swaps', 'hrv', 'tags', 'lab', 'hrd', 'sth', 'cardio', 'pairs', 'calr', 'wmin', 'stb', 'exps', 'reviews'];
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
// or null the first time. rWho and lWho: the two devices' names. Returns what changed here and the base for next time.
const DEV_SKEW = 5 * 60e3;
function devMerge(L, R, base, rEdit = 0, rWho = '', lWho = '', now = Date.now()) {
  const lu = devUnits(L), ru = devUnits(R), first = !base;
  const richer = st => DEV_DATED.reduce((a, s) => a + Object.keys(st[s] || {}).length, 0);
  // Who wins a record both changed: the newer edit; on a first meeting, the device with more history. A time in the
  // future (a clock that jumped) counts as older than any real edit, so it cannot win every later conflict. A tie (both edited in the
  // same moment, or as much history) goes to the same device on both sides, by name, so the two end up the same.
  const sure = t => (t > now + DEV_SKEW ? 0 : t);
  const rE = sure(rEdit), lE = sure(L.meta?.edit || 0), rR = richer(R), rL = richer(L);
  const tie = String(rWho) > String(lWho);
  const preferR = first ? rR > rL || (rR === rL && tie) : rE > lE || (rE === lE && tie);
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
function devInfo() {
  if (!NATIVE) return;
  const r = parse(nat('devStatus')) || {};
  if (r.folder !== undefined) DEV.folder = r.folder;
  if (r.me) DEV.me = str(r.me, 60);
  devStatusIn(r.peers);
  DEV.bg = num(r.bg, 1e12, 1e13) || 0; DEV.bgErr = str(r.bgErr, 160);
}
function devStatusIn(list) { if (Array.isArray(list)) DEV.status = list.filter(obj).map(x => ({ who: str(x.who, 60), at: num(x.at, 0, 1e13) || 0, fg: num(x.fg, 0, 1e13) || 0 })); }
// What goes in this device's file: the data and every recording, the same as a backup, plus who wrote it and when.
// seq: this device's save counter, which only grows, so a reader can tell an older copy of the file (put back by a
// folder-sync app's conflict copy or a cloud drive's history) from a newer one; inst says which install it counts for.
// sum: a checksum of the state, so a file read while it is still being written is not taken in half.
function devPayload() {
  const state = JSON.stringify(backupObj());
  return `{"app":"health-sync","v":2,"from":${JSON.stringify(DEV.me)},"at":${Date.now()},"edit":${S.meta.edit || 0},"seq":${S.meta.seq || 0},"inst":${JSON.stringify(devInst())},"sum":${JSON.stringify(bkSum(state))},"state":${state}}`;
}
// After a change, the file is written once things go quiet (3 s, and no finger on the screen in the last 4: writing
// every recording out takes a moment), and at once when the app goes to the background.
function devSoon() {
  if (!NATIVE || !DEV.folder || DEV.merging) return;
  DEV.dirty = true; clearTimeout(DEV.timer);
  DEV.timer = setTimeout(function look() {
    if (typeof WARM !== 'undefined' && (WARM.down || performance.now() - WARM.input < 4000)) { DEV.timer = setTimeout(look, 2000); return; }
    devWrite();
  }, DEV_QUIET);
}
function devWrite() {
  clearTimeout(DEV.timer);
  if (!NATIVE || !DEV.folder || !DEV.dirty) return;
  DEV.dirty = false;
  try { saveFlush?.(); nat('devWrite', devPayload()); } catch (e) { logError(e, 'sync:write'); }
  // The reminders this change settles reach the other device with the status file.
  remindPlan();
}
// Looks for the other devices' files; ones already merged and unchanged are not read again.
function devScan() {
  if (!NATIVE || !DEV.folder || DEV.busy) return;
  DEV.busy = true;
  nat('devScan', JSON.stringify(devMemo().seen || {}));
  // A folder that never answers (a sync app holding it) frees the button again.
  setTimeout(() => { if (DEV.busy) { DEV.busy = false; if (ACTS.wait) actIn(); renderSoft(); } }, 20000);
}
// One other device's file, read: merged, remembered, and said in one line.
function devTakeIn(f) {
  let P;
  // Caught mid-copy: read again when it changes.
  try { P = JSON.parse(f.text); } catch (e) { logError(new Error(`${f.name} was not whole`), 'sync:read'); return null; }
  if (!obj(P) || P.app !== 'health-sync' || !obj(P.state)) return null;
  if (typeof P.sum === 'string' && bkSum(JSON.stringify(P.state)) !== P.sum) { logError(new Error(`${f.name} did not match its checksum`), 'sync:read'); return null; }
  const who = str(P.from, 60) || f.name.replace(/^Health sync - |\.json$/g, '');
  const memo = devMemo(), peers = (memo.peers ||= {}), was = peers[f.name];
  // An older copy of a file already taken in (the same install, a lower save counter) would undo what came since:
  // it is left alone, and the next newer copy is read as usual.
  const seq = num(P.seq, 0, 1e12), inst = str(P.inst, 16);
  if (was && inst && was.inst === inst && seq != null && was.seq != null && seq < was.seq) {
    logError(new Error(`An older copy of ${f.name} (save ${seq}, already had ${was.seq}) was skipped`), 'sync:stale', true);
    (memo.seen ||= {})[f.name] = f.at; devMemoPut(memo);
    return { who, n: 0, stale: true };
  }
  const R = sanitize(P.state), before = JSON.stringify(S);
  DEV.merging = true;
  let res, recs = { added: 0, newer: 0 };
  try {
    res = devMerge(S, R, was && (!inst || !was.inst || was.inst === inst) ? was.base : null, num(P.edit, 0, 1e13) || 0, who, DEV.me);
    if (Array.isArray(P.state.recs)) recs = recMerge(P.state.recs);
  } finally { DEV.merging = false; }
  const n = res.got.added + res.got.changed + res.got.removed + recs.added + recs.newer;
  peers[f.name] = { who, base: res.base, at: Date.now(), wrote: num(P.at, 1e12, 1e13), seq, inst };
  (memo.seen ||= {})[f.name] = f.at;
  devMemoPut(memo);
  // A copy of what was here is kept only when the merge changed something, so a quiet sync leaves the copies alone.
  let sid = null;
  if (n) { sid = snapPut({ at: Date.now(), why: str(`Before syncing with ${devName(who)}`, 80) }, true, before); S = sanitize(S); S.meta.welcomed = true; save(); devSoon(); }
  return { who, n, sid, days: res.got.days.size, recs: recs.added + recs.newer };
}
NEV.devsync = r => {
  if (!r) return;
  const was = devSig();
  let quiet = r.scanned != null;
  if (r.folder !== undefined) DEV.folder = r.folder;
  if (r.picked) { buzz('done'); DEV.dirty = true; devWrite(); devScan(); }
  if (r.written) DEV.at = r.written;
  if (r.err) { DEV.err = r.err; logError(new Error(r.err), 'sync'); }
  if (r.msg) toast(r.msg);
  if (Array.isArray(r.files)) DEV.peers = r.files.map(x => ({ name: str(x.name, 120), at: num(x.at, 0, 1e13) || 0 }));
  devStatusIn(r.peers);
  if (r.scanned != null) {
    DEV.busy = false; DEV.err = ''; DEV.ok = Date.now();
    const lines = [];
    let sid = null;
    for (let t, i = 0; i < 6 && (t = nat('devTake')); i++) {
      const f = parse(t);
      const got = f && devTakeIn(f);
      sid ||= got?.sid;   // the first copy: from before every merge of this look
      if (got?.stale) toast(`Skipped an older copy of ${devName(got.who)}’s file`);
      if (got?.n) lines.push(`${devName(got.who)}: ${got.days ? plural(got.days, 'day') + ' updated' : plural(got.n, 'change')}${got.recs ? `, ${plural(got.recs, 'recording')}` : ''}`);
    }
    // Answers from a notification waited for this look in the folder (native.js). Undoing the sync keeps them.
    const took = ACTS.wait && actIn() ? ACTS.took.slice() : [];
    if (lines.length || took.length) quiet = false;
    if (lines.length) {
      // What the other device did may settle a reminder here (weighed in there): the list is worked out again.
      remindPlan();
      toast(`Synced with ${lines.join(' · ')}`, 5000, { label: 'Undo', fn: () => { restoreSnapshot(sid); if (took.length) { actTake(took); save(); } render(); toast('Sync undone'); } });
    }
  }
  // A look that found nothing new, every few seconds while the app is open, leaves the screen alone.
  if (!quiet || devSig() !== was) renderSoft();
};
function devSig() { return JSON.stringify([DEV.folder, DEV.err, DEV.peers, DEV.status]); }
// ---------- the sync chip on Today ----------
// When this device last looked in the folder, and the device it met there. Red when looking fails (here or in the
// check made while the app was closed), or when the other device has not been heard from for two days: its
// folder-sync app may have stopped. Heard from: its sync file or its status file changed, whichever is newer.
const DEV_STALE = 2 * DAY;
function devHealth(now = Date.now()) {
  if (!NATIVE || !DEV.folder) return null;
  const met = devPeers(), heard = [...DEV.peers.map(p => ({ who: p.name.replace(/^Health sync - |\.json$/g, ''), at: p.at })), ...DEV.status];
  const last = heard.reduce((b, p) => (p.at > (b?.at || 0) ? p : b), null), who = devName(last?.who || met[0]?.who || '');
  const err = DEV.err || (DEV.bgErr && DEV.bg >= DEV.ok ? DEV.bgErr : '');
  if (err) return { bad: true, line: 'Sync failing', why: err };
  if (!last?.at) return { bad: false, line: 'Sync set up · no other device yet' };
  if (now - last.at > DEV_STALE) return { bad: true, line: `No sync from ${who} for ${ago(last.at).replace(/ ago$/, '')}` };
  const at = Math.max(DEV.ok, DEV.bg);
  return { bad: false, line: at ? `Synced ${ago(at)} with ${who}` : `Syncing with ${who}` };
}
function devChip() {
  const H = devHealth();
  return H ? `<a class="syncdot devchip ${H.bad ? 'err' : ''}" href="#set-sources"${H.why ? ` title="${esc(H.why)}"` : ''}><i></i>${esc(H.line)}</a>` : '';
}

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
