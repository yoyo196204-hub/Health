'use strict';
// Updates, installed from inside the app (Updater.kt). A newer health.apk comes from GitHub (a daily check when the
// app opens, which can be switched off, or Check now) or from a folder (the browser's Downloads, Obtainium, the sync
// folder). Either way the app checks it is Health, newer and signed with Health's own key, and offers it with what
// changed. The app's only use of the internet is that check: this page itself cannot reach the internet.
// Today shows an "Update ready" card while one is waiting; You › Updates has the folder, the card and the result.

const UPD = { st: null, p: 0, err: '', said: '', net: '', auto: null };
function updOn() { return !!NATIVE && typeof NATIVE.updScan === 'function'; }

NEV.update = r => {
  r = r || {};
  UPD.err = r.err || '';
  if ('folder' in r) UPD.folder = r.folder;
  if ('sync' in r) UPD.sync = r.sync;
  if ('canInstall' in r) UPD.canInstall = r.canInstall;
  if (r.skipped) UPD.skipped = r.skipped;
  if ('auto' in r) UPD.auto = !!r.auto;
  if (r.net) UPD.net = r.net;
  if (r.netAt) UPD.netAt = r.netAt;
  if (r.net === 'latest') toast('Health is up to date.', 2500);
  if (r.state) UPD.st = r.state;
  if (r.update) UPD.up = r.update;
  if (r.state === 'none') UPD.up = null;
  if (r.state === 'installing') UPD.p = 1;
  if (r.state === 'done') toast('Updated. Health restarts as the new version.', 6000);
  if (r.err && UPD.said !== r.err) { UPD.said = r.err; buzz('warn'); }
  renderSoft();
};
// Progress is drawn straight onto the bar: a hundred redraws of the page would be wasted.
NEV.updprog = r => {
  UPD.p = clamp(+r?.p || 0, 0, 1); UPD.st = 'copying';
  const bar = $('#updbar'); if (bar) bar.style.setProperty('--p', UPD.p); else renderSoft();
};

function updNotes(R, max = 6) {
  const n = (R?.notes || []).filter(Boolean);
  if (!n.length) return '';
  return `<ul class="updnotes">${n.slice(0, max).map(x => `<li>${esc(x)}</li>`).join('')}${n.length > max ? `<li class="sub">and ${n.length - max} more</li>` : ''}</ul>`;
}
function updSize(b) { return b > 0 ? `${(b / 1048576).toFixed(b > 10485760 ? 0 : 1)} MB` : ''; }

// The card: what is waiting, what changed, one button, and where it stands while it installs.
function updCard(full = false) {
  if (!updOn() || !UPD.up) return '';
  const u = UPD.up, R = u.release || {}, name = R.name || u.name || 'new version';
  const st = UPD.st, busy = st === 'copying' || st === 'installing' || st === 'confirm';
  const action = st === 'allow' || UPD.canInstall === false
    ? `<button class="solid" data-act="updallow">Allow installing</button>`
    : busy ? '' : `<button class="solid" data-act="updinstall">Install ${esc(name)}</button>`;
  const line = st === 'copying' ? `Preparing… ${Math.round(UPD.p * 100)}%` : st === 'installing' ? 'Handing over to Android…'
    : st === 'confirm' ? 'Confirm on the screen Android shows' : st === 'done' ? 'Installed'
    : st === 'allow' || UPD.canInstall === false ? 'Android needs your OK once to install updates from Health'
    : `${esc(APP?.version ? `${APP.version} → ` : '')}${esc(name)}${R.at ? ` · built ${dateLabel(R.at, { day: 'numeric', month: 'short' })}` : ''}${u.size ? ` · ${updSize(u.size)}` : ''}`;
  return `<section class="card updcard ${busy ? 'busy' : ''}" aria-live="polite">
    <div class="updtop"><span class="updic">${ICON.update}</span><div class="grow"><div class="eyebrow">Update ready</div>
      <b class="updname">Health ${esc(name)}</b><p class="sub">${line}</p></div>${action}</div>
    ${busy ? `<div class="updbar" id="updbar" style="--p:${UPD.p}"><i></i></div>` : ''}
    ${updNotes(R, full ? 40 : 4)}
    ${UPD.err ? `<p class="flag">${esc(UPD.err)}</p>` : ''}
    <p class="sub small">${u.src === 'net' ? 'Downloaded from GitHub' : `Found in ${esc(u.from || 'the folder')}`} · ${esc(u.file || 'health.apk')} · signed with Health’s key. Your data stays as it is.</p></section>`;
}

// You › Updates: GitHub checks, where the app looks, and the card when something is there.
function updAutoOn() { if (UPD.auto == null) UPD.auto = nat('updAutoOn') !== false; return UPD.auto; }
function updNet() {
  if (typeof NATIVE?.updOnline !== 'function') return '';
  const on = updAutoOn(), checking = UPD.net === 'checking' || UPD.net === 'downloading';
  const line = UPD.net === 'checking' ? 'Asking GitHub…' : UPD.net === 'downloading' ? 'Downloading the new version…'
    : UPD.net === 'latest' ? 'You have the newest version.' : '';
  return sec('Updates from GitHub', `${line ? para(esc(line)) : ''}${UPD.net === 'error' && UPD.err ? para(esc(UPD.err), 'flag') : ''}
    <div class="rowb"><button class="solid" data-act="updonline" ${checking ? 'disabled' : ''}>Check now</button>
      <button class="ghost" data-act="updauto" aria-pressed="${on}">${on ? 'Daily check: on' : 'Daily check: off'}</button></div>
    ${para('Health asks GitHub for its newest release, once a day when you open it and whenever you tap Check now. That is the only thing it uses the internet for: nothing you log is sent. A download is installed only if it is Health, newer, and signed with Health’s own key.', 'sub small')}`);
}
function updSection() {
  if (!updOn()) return '';
  const where = UPD.folder ? `Looking in <b>${esc(UPD.folder)}</b>${UPD.sync ? ' and the sync folder' : ''}.` : UPD.sync ? 'Looking in the sync folder.' : 'Pick the folder a new health.apk lands in, usually Download.';
  const skipped = !UPD.up && UPD.skipped ? para(`${esc(UPD.skipped.file)} was not offered: ${esc(UPD.skipped.why)}.`) : '';
  return updNet() + sec('Install from a folder', `${updCard(true)}${UPD.up ? '' : para(`${where} Nothing newer is there now.`)}${skipped}
    ${!UPD.up && UPD.err ? para(esc(UPD.err), 'flag') : ''}
    <div class="rowb"><button class="${UPD.folder ? 'ghost' : 'solid'}" data-act="updpick">${UPD.folder ? 'Change folder' : 'Choose folder'}</button>
      <button class="ghost" data-act="updscan">Look again</button>${UPD.folder ? `<button class="ghost" data-act="updforget">Stop looking</button>` : ''}</div>
    ${para('Or put a health.apk in a folder yourself, for example from the browser’s Downloads.', 'sub small')}`);
}

function updActs() {
  ACT.updinstall = () => { UPD.err = ''; UPD.st = 'copying'; UPD.p = 0; buzz('tick'); nat('updInstall'); render(); };
  ACT.updallow = () => { nat('updAllow'); };
  ACT.updpick = () => { nat('updPick'); };
  ACT.updscan = () => { UPD.err = ''; UPD.skipped = null; nat('updScan'); toast('Looking for an update…', 1500); };
  ACT.updforget = () => { nat('updForget'); };
  ACT.updonline = () => { UPD.err = ''; UPD.net = 'checking'; nat('updOnline'); render(); };
  ACT.updauto = () => { UPD.auto = !updAutoOn(); nat('updAuto', UPD.auto); buzz('tick'); render(); };
}
// After app.js has made ACT (it loads last). The engine tests load this file without a page: nothing to do there.
if (typeof document !== 'undefined' && document.readyState) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updActs); else setTimeout(() => typeof ACT !== 'undefined' && updActs(), 0); }

(self.LOADED ||= []).push('updater.js');
