'use strict';
// Data safety: is what was read from disk whole, and is there a checked copy somewhere else.
//
// On open, every copy the app can read is checked before one is used (checkCopy): that it parses, that it is this
// app's data, and that no record was lost when it was cleaned (a half-written record is dropped by sanitize(), and is
// counted here as lost). Each save also writes a small census (how many records, at which save), so a copy that is
// whole but missing records it once had is caught as well. A damaged copy is repaired from the newest good restore
// point: what the damaged copy still holds wins, and what it lost comes back from the point (safeRepair). The repair
// keeps a copy of the damaged state first, so the one-line notice it shows can be undone.
//
// Backups are read back after they are written and compared by checksum (bkSum) before they count as done. Storage
// health (You › Backup and data, and a dot on Today when something needs you) says when the data was last saved, the
// last checked backup and where, the size, the restore points, the sync, and any recent problem with the data.

const CENSUS = KEY + '.census', BK_STALE = 3;
const SAFE = { report: null, undo: null, future: 0 };

// The records in a state: one per day of each dated series, one per nested entry, one per whole section (as sync.js
// counts them). Sections that are not objects count nothing, so a damaged file cannot make this throw.
function unitKeys(st) {
  const out = new Set();
  if (!obj(st)) return out;
  for (const s of DEV_DATED) if (obj(st[s])) for (const k in st[s]) out.add(`${s}|${k}`);
  for (const s of DEV_NESTED) if (obj(st[s])) for (const sub in st[s]) if (obj(st[s][sub])) for (const k in st[s][sub]) out.add(`${s}.${sub}|${k}`);
  for (const s of DEV_WHOLE) if (st[s] != null) out.add(`${s}|*`);
  return out;
}
// Records a user made, for whether a backup is worth asking about.
function ownRecords(st = S) { return ['food', 'weights', 'lifts', 'waist', 'hrv', 'cardio'].reduce((a, s) => a + Object.keys(st[s] || {}).length, 0); }
// A checksum of a text: FNV-1a over its UTF-16 units, then its length (Files.kt computes the same on what it reads back).
function bkSum(text) {
  const t = String(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + t.length.toString(36);
}

// One copy, checked. src names it for the notice; text is the file as read.
// Returns { src, ok, st, seq, n, lost: [records sanitize dropped], why }.
function checkCopy(text, src = '') {
  const r = { src, ok: false, st: null, seq: -1, n: 0, lost: [], why: '' };
  if (typeof text !== 'string' || text.length < 2) { r.why = 'missing'; return r; }
  let raw;
  try { raw = JSON.parse(text); } catch (e) { r.why = 'unreadable'; return r; }
  // A restore point taken before a change wraps the state: { at, why, data }.
  if (obj(raw) && obj(raw.data) && raw.why !== undefined) raw = raw.data;
  if (!obj(raw) || (raw.v != null && !(raw.v <= VERSION))) { r.why = 'not this app’s data'; return r; }
  try { r.st = sanitize(raw); } catch (e) { r.why = 'unreadable'; logError(e, 'safe:check ' + src, true); return r; }
  r.seq = r.st.meta.seq || 0;
  const have = unitKeys(r.st);
  r.n = have.size;
  // A record in the file that cleaning dropped was damaged. Only files written by this version are judged: an
  // older one may hold what this version no longer keeps. A value sane.js holds back is moved, not lost.
  if (raw.v === VERSION) for (const u of unitKeys(raw)) {
    if (have.has(u)) continue;
    const [s, k] = u.split('|');
    if (!have.has(`held.${s}|${k}`) && !(s.startsWith('held.') && have.has(`${s.slice(5)}|${k}`))) r.lost.push(u);
  }
  r.ok = true;
  return r;
}
// What the census says about a checked copy: fewer records than the save that wrote it had.
function censusGet() { try { const c = JSON.parse(localStorage.getItem(CENSUS)); return obj(c) && num(c.seq, 0, 1e12) != null ? c : null; } catch (e) { return null; } }
function censusPut(st) { try { localStorage.setItem(CENSUS, JSON.stringify({ seq: st.meta.seq || 0, n: unitKeys(st).size, at: Date.now() })); } catch (e) { logError(e, 'safe:census'); } }
function censusShort(c, census = censusGet()) {
  // Judged only against the very save the census counted: that copy must hold exactly as many records. An older
  // copy (a save that never reached it) or one written by something else is not judged by it.
  if (!c.ok || !census || c.seq !== census.seq) return 0;
  return Math.max(0, census.n - c.n);
}
function damaged(c, census) { return c.ok && (c.lost.length > 0 || censusShort(c, census) > 0); }

// The copies a repair can come from, newest first by save counter (never by file time, which a clock jump can
// reverse): the app's restore points and the copies kept before recent changes, or in a browser the day's backup and
// the copies kept before recent changes.
function repairSources() {
  const out = [];
  if (VH) {
    for (const p of vaultPoints().slice(0, 8)) { try { out.push(checkCopy(VH.vaultPoint(p.kind, p.name), `${p.kind}|${p.name}`)); } catch (e) { logError(e, 'safe:read point', true); } }
  } else {
    try { out.push(checkCopy(localStorage.getItem(KEY + '.bak'), 'bak')); } catch (e) { logError(e, 'safe:read backup', true); }
  }
  for (const s of snapList().slice(0, 4)) { const d = snapData(s.id); if (d) out.push(checkCopy(JSON.stringify(d), `snap|${s.id}`)); }
  return out.filter(c => c.ok && !c.lost.length).sort((a, b) => b.seq - a.seq);
}
// Repairs a damaged state from a good one: everything the damaged copy still holds is kept as it is, and each record
// it lost comes back from the good copy. Returns how many came back.
function safeMerge(bad, good) {
  const have = unitKeys(bad);
  let n = 0;
  for (const [u, v] of devUnits(good)) if (!have.has(u)) { devSet(bad, u, JSON.parse(JSON.stringify(v))); n++; }
  return n;
}
// When the copy read on open is damaged: repaired from the newest good restore point, with a one-line notice and an
// Undo that goes back to the copy as it was read. Returns the state to use.
function safeRepair(c, census) {
  const short = censusShort(c, census), lost = c.lost.length;
  logError(new Error(`The saved copy (${c.src}) was damaged: ${lost ? `${lost} records unreadable` : ''}${lost && short ? ', ' : ''}${short ? `${short} records missing` : ''}`), 'safe:open', true);
  const from = repairSources()[0];
  if (!from) return c.st;
  const st = c.st, before = JSON.stringify(st), n = safeMerge(st, from.st);
  if (!n) return st;
  st.meta.seq = Math.max(c.seq, from.seq);
  const sid = snapPut({ at: Date.now(), why: 'Before repairing on open' }, false, before);
  SAFE.report = { n, from: from.src, at: Date.now() };
  SAFE.undo = sid;
  loadNote = `Some saved data was damaged. ${plural(n, 'record')} brought back from a restore point.`;
  return st;
}

// A clock that jumped: the time of the last edit cannot be in the future, or a later sync would always pick this
// device's version. Records dated after tomorrow are kept and counted, for Storage health.
function clockCheck(st, now = Date.now()) {
  if (st.meta.edit && st.meta.edit > now + DAY) { logError(new Error(`Last edit was dated ${new Date(st.meta.edit).toISOString().slice(0, 10)}: the clock had jumped`), 'safe:clock', true); st.meta.edit = now; }
  const after = shift(dk(new Date(now)), 1);
  let n = 0;
  for (const s of DEV_DATED) for (const k in st[s] || {}) if (k > after) n++;
  SAFE.future = n;
  return st;
}

// ---------- backups, checked ----------
// A backup counts as done once it has been read back and matches what was written. S.meta.bkv: when, where, whether
// it matched, and its checksum.
function bkDone(ok, where, sum) {
  S.meta.bkv = { at: Date.now(), ok: !!ok, where: str(where, 60), sum: str(sum, 24) };
  if (!ok) logError(new Error(`A backup to ${where} did not read back the same`), 'safe:backup check', true);
  save();
}
// The file as written in a browser cannot be read again once the download starts, so the text handed to it is read
// back from the same Blob and checked: its checksum, and that it parses into the same records.
function bkCheckText(text, blob, where) {
  const sum = bkSum(text), n = unitKeys(S).size;
  return (blob ? blob.text() : Promise.resolve(text)).then(t => {
    const c = checkCopy(t, 'export');
    bkDone(bkSum(t) === sum && c.ok && !c.lost.length && c.n === n, where, sum);
  }).catch(e => { logError(e, 'safe:backup read back', true); bkDone(false, where, sum); });
}
function bkAge(now = Date.now()) { const b = S.meta.bkv; return b?.ok ? Math.floor((now - b.at) / DAY) : null; }

// ---------- storage health ----------
// Problems with the data itself in the last week, from the error log.
function dataErrors(days = 7, now = Date.now()) { return errList().filter(e => e.d && now - e.t < days * DAY); }
// What needs you, most serious first: [{ line, why }]. Cheap enough for Today.
function safeAttention(now = Date.now()) {
  const out = [];
  if (saveFailed || (VH && VAULT.ok === false)) out.push({ line: 'Saving is failing', why: VH ? VAULT.err : 'storage full or blocked' });
  const b = S.meta.bkv, age = bkAge(now);
  if (b && !b.ok) out.push({ line: 'Last backup failed its check' });
  else if (age != null && age >= BK_STALE) out.push({ line: `Last checked backup ${plural(age, 'day')} ago` });
  else if (!b && ownRecords() >= 5) out.push({ line: 'No backup yet' });
  const errs = dataErrors(7, now).length;
  if (errs) out.push({ line: `${plural(errs, 'storage problem')} this week` });
  return out;
}
// Today: a small dot with one line, only when something needs you.
function storeDot() {
  const A = safeAttention();
  return A.length ? `<a class="syncdot storedot err" href="#set-data"${A[0].why ? ` title="${esc(A[0].why)}"` : ''}><i></i>${esc(A[0].line)}</a>` : '';
}
// You › Backup and data: the card.
function healthCard(now = Date.now()) {
  const V = VH ? vaultStats() : null, b = S.meta.bkv, age = bkAge(now), A = safeAttention(now);
  const savedAt = VH ? V?.saved || VAULT.at : SAVED.at;
  const saved = saveFailed || (VH && VAULT.ok === false) ? ['Failing', true] : savedAt ? [ago(savedAt), false] : ['Not yet', false];
  const bk = b ? [`${b.ok ? ago(b.at) : 'Failed its check'}${b.where ? ` · ${esc(b.where)}` : ''}`, !b.ok || age >= BK_STALE] : ['Never checked', ownRecords() >= 5];
  let size = 0;
  try { size = VH ? (V?.state || 0) + (V?.recs || 0) : new Blob([JSON.stringify(S)]).size; } catch (e) { logError(e, 'safe:size'); }
  const pts = (VH ? vaultPoints().length : (localStorage.getItem(KEY + '.bak') ? 1 : 0)) + snapList().length;
  const dev = typeof devHealth === 'function' ? devHealth(now) : null, errs = dataErrors(7, now);
  const row = (k, [v, bad]) => trow(k, bad ? `<span class="bad">${v}</span>` : v);
  const now1 = NATIVE ? (BACKUP.folder ? 'bknow' : 'bkpick') : 'export';
  return `${A.length ? '' : `<p class="savedline">${ic('check')} All copies checked</p>`}
    ${table([row('Last save', saved), row('Last backup', bk), trow('Data size', size ? bytes(size) : DASH),
      trow('Restore points', pts ? fmt(pts) : 'None yet'),
      ...(NATIVE ? [row('Sync', dev ? [esc(dev.line), dev.bad] : ['Not set up', false])] : []),
      ...(errs.length ? [row('Problems this week', [`${errs.length} · <a href="#set-checks">see log</a>`, true])] : []),
      ...(SAFE.report ? [trow('Repaired on open', plural(SAFE.report.n, 'record'))] : []),
      ...(SAFE.future ? [row('Dated after today', [`${plural(SAFE.future, 'entry', 'entries')}: check the phone’s clock`, true])] : [])])}
    <div class="rowb"><button class="solid" data-act="${now1}">Back up</button></div>`;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('safe.js');
