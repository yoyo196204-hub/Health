'use strict';
// Me: your numbers, and every setting, each on its own page: goal, training, profile, data sources,
// backup and data, and how the app feels.

const SETPAGES = {
  goal: ['Goal and targets', () => vSetGoal()], train: ['Training', () => vSetTrain()], profile: ['Profile', () => vSetProfile()],
  sources: ['Data sources', () => sourcesSection()], data: ['Backup and data', () => vSetData()], remind: ['Reminders', () => vSetRemind()], feel: ['Feel', () => vSetFeel()],
  records: ['All your data', () => vRecords()], update: ['Updates', () => vSetUpdate()], app: ['App settings', () => vSetApp()],
  evid: ['The evidence', () => `<ul class="list evid">${Object.entries(EVID).map(([k, e]) => `<li><a href="#why-${k}"><span class="nm">${e.t} ${pill(e.lv)}</span><span class="sub">${e.g}</span></a></li>`).join('')}</ul>`],
};
// You, on one screen: the numbers as tiles (each opens its reasoning), then every setting as a tile with its state in
// two or three words. A dot marks the one that needs you.
function mtile(href, label, sub, icon, warn) {
  return `<a class="mtile ${warn ? 'warn' : ''}" href="${href}"><span class="ic">${icon}</span><b>${label}</b><span class="sub">${sub}</span></a>`;
}
// Each tile's picture, by name (the shell draws its own of the same name).
const ME_IC = { goal: () => ICON.goal, lift: () => ICON.lift, person: () => ICON.person, link: () => ICON.link, watch: () => `<svg viewBox="0 0 24 24">${IC.watch}</svg>`,
  checks: () => ICON.check, list: () => ICON.list, box: () => ICON.box, gear: () => ICON.gear, book: () => ICON.book };
// You as values: your numbers (each opens its reasoning) and every setting with its state in two or three words, a dot
// on the one that needs you. vMe draws them; the shell's You shows the same. A figure kept in facts.js names its key.
function meData() {
  const p = S.profile, T = targets(), H = hrProfile(), P = prog(), B = burnUsed(T);
  const num = (ev, l, v, u = '', c = '', f = '', key = '') => ({ href: `#why-${ev}`, l, v, u, hi: c === 'hi', s: f ? sureText(f) : '', c, f, key });
  const tile = (href, l, s, icon, warn = false, key = '') => ({ href, l, s, warn: !!warn, icon, key });
  const bk = !NATIVE ? (S.meta.exported ? `Exported ${dateLabel(S.meta.exported, { day: 'numeric', month: 'short' })}` : 'Never exported') : BACKUP.folder ? (S.meta.backup ? `Daily · ${dateLabel(S.meta.backup, { day: 'numeric', month: 'short' })}` : 'Daily') : 'No folder yet';
  const stale = NATIVE && BACKUP.folder && S.meta.backup && gapDays(S.meta.backup, todayKey()) >= 3;
  const synced = !!SYNC.status?.granted?.length;
  return {
    eyebrow: `${Math.floor(ageYears())} years · ${p.h} cm · ${r1(T.wt)} kg`,
    stale: stale ? { t: `No backup since ${dateLabel(S.meta.backup)}.`, b: 'Choose the folder again', href: '#set-data' } : null,
    nums: [num('kcal', 'Calories', factText('kcal'), 'kcal', 'hi', 'kcal', 'kcal'), num('protein', 'Protein', factText('protein'), 'g', 'hi', '', 'protein'), num('spread', 'Per meal', String(T.perMeal), 'g'),
      num('fibre', 'Fibre', String(T.fibre), 'g'), num('steps', 'Steps', factText('stepTarget'), '', '', 'stepTarget', 'stepTarget'), num('burn', B.label, factText('burnUsed'), 'kcal', '', 'burnUsed', 'burnUsed'),
      num('zones', H.restDefault || H.maxSrc === 'formula' ? 'HR zones, est.' : 'HR zones', H.zones.slice(0, 3).join('/'), '', 'tight wide'),
      num('lock', T.locked ? 'Held until' : 'Next update', dateLabel(T.next, { day: 'numeric', month: 'short' }))],
    note: B.note ? `${B.note}.` : '',
    groups: [
      { h: 'Plan', tiles: [tile('#set-goal', 'Goal', `${PACE[S.settings.pace][0]}${PACE[S.settings.pace][1] ? ` · ${PACE[S.settings.pace][1]}%/wk` : ''}`, 'goal'),
        tile('#set-train', 'Training', ogPlanStale() ? 'Send to openGym' : ogOn() ? `${P.short} · ${p.equip === 'home' ? 'home' : 'gym'}` : 'openGym off', 'lift', ogPlanStale()),
        tile('#set-profile', 'Profile', `From ${p.w0} kg`, 'person')] },
      { h: 'Watch and data', tiles: [tile('#set-sources', 'Sources', NATIVE ? (synced ? `Synced ${S.meta.sync ? ago(S.meta.sync) : 'not yet'}` : 'Not connected') : 'Files, H9', 'link', NATIVE && !synced),
        tile('#watch', 'Watch history', 'By week, month', 'watch'),
        tile('#set-checks', 'Data checks', factText('checks'), 'checks', checkSummary().bad > 0, 'checks'),
        tile('#set-records', 'All data', 'See or change', 'list'),
        tile('#set-data', 'Backup', bk, 'box', stale || (!NATIVE && !S.meta.exported))] },
      { h: 'App', tiles: [tile('#set-app', 'Settings', NATIVE ? `Reminders ${remindOn() ? 'on' : 'off'}` : 'Feel, updates', 'gear', buildAge() >= 21 || !!UPD.up),
        tile('#set-evid', 'Evidence', `${Object.keys(EVID).length} topics`, 'book')] },
    ],
    build: NATIVE ? `Health ${APP.version || ''}, build ${BUILD}. The internet is used only to check GitHub for updates: nothing you log leaves this phone.` : `Build ${BUILD}. Everything stays on this device.`,
  };
}
function vMe() {
  setJumped = '';
  const D = meData(), standalone = NATIVE || matchMedia('(display-mode: standalone)').matches;
  const n = x => `<a class="mnum ${x.c}" href="${x.href}"><span>${x.l}</span><b class="num">${x.key ? fact(x.key) : x.v.split('/').map(esc).join('<i>/</i>')}${x.u ? `<i>${x.u}</i>` : ''}</b>${x.f ? sureOf(x.f) : ''}</a>`;
  return `${masthead('You', D.eyebrow, { before: `<button class="nav" data-act="meback" aria-label="Back">${ic('back')}</button>` })}
    ${D.stale ? `<p class="flag banner">${D.stale.t} <a href="${D.stale.href}">${D.stale.b} ›</a></p>` : ''}
    <section class="card mnums"><div class="mnumg">${D.nums.map(n).join('')}</div>${D.note ? `<p class="sub small">${D.note} ${why('burn', 'Why')}</p>` : ''}</section>
    <nav class="mgrid" aria-label="Your plan and your data">${D.groups.map(g => `<div class="mgrp"><h2 class="eyebrow">${g.h}</h2><div class="mrow">` +
      g.tiles.map(t => mtile(t.href, t.l, t.key ? fact(t.key) : esc(t.s), ME_IC[t.icon](), t.warn)).join('') + '</div></div>').join('')}</nav>
    ${standalone ? '' : installEvt ? '<div class="rowb"><button class="solid" data-act="install">Install as an app</button></div>' : '<p class="note">To install: Chrome ⋮ › <b>Add to Home screen</b>.</p>'}
    <p class="note buildno">${esc(D.build)}</p>`;
}
// Reminders, feel and updates are short, so they share one page. Their old addresses still open it, at their part.
const SETJOIN = { remind: 's-remind', feel: 's-feel', update: 's-update' };
// Pages of settings, as against lists of records, flow into two columns where the screen is wide enough.
const SETCOLS = ['goal', 'train', 'profile', 'sources', 'data', 'app', 'remind', 'feel', 'update'];
let setJumped = '';
function vSetApp() {
  const grp = (id, t, body) => `<section class="setgrp" id="${id}"><h2 class="grph">${t}</h2>${body}</section>`;
  return `<nav class="jumps" aria-label="Sections">${[['s-remind', 'Reminders'], ['s-feel', 'Feel'], ['s-update', 'Updates']].map(([id, n]) => `<button class="chip" data-act="dsjump" data-v="${id}">${n}</button>`).join('')}</nav>
    ${grp('s-remind', 'Reminders', part(vSetRemind))}${grp('s-feel', 'Feel', part(vSetFeel))}${grp('s-update', 'Updates', part(vSetUpdate))}`;
}
function vSet(key) {
  const P = SETPAGES[SETJOIN[key] ? 'app' : key];
  if (!P) return vMe();
  if (SETJOIN[key] && setJumped !== key) {
    setJumped = key;
    requestAnimationFrame(() => document.getElementById(SETJOIN[key])?.scrollIntoView({ block: 'start' }));
  }
  return `${masthead(P[0], 'You', { before: `<button class="nav" data-act="close" aria-label="Back">${ic('back')}</button>` })}<div class="setpage ${SETCOLS.includes(key) ? 'cols' : ''}">${part(P[1])}</div>`;
}

// ---------- goal ----------
function vSetGoal() {
  const T = targets(), L = liveTargets();
  return `${sec('Pace', `${seg('pace', Object.entries(PACE).map(([k, v]) => [k, v[0]]), S.settings.pace, 'tight')}
      ${para(PACE[S.settings.pace][2])}
      ${PACE[S.settings.pace][1] ? para(`Deficit <b>${fmt(L.deficit)} kcal a day</b>, about ${r1(L.deficit * 7 / 7700)} kg a week${PACE[S.settings.pace][1] / 100 * T.wt * 1100 > 0.25 * L.tdee + 1 ? ', capped at ¼ of your burn' : ''}.`) : ''}`, { why: ['rate', 'Why these'] })}
    ${sec('Protein', `${seg('protein', [['std', 'Standard · 1.6 g/kg'], ['high', 'Higher · 2.0 g/kg']], S.settings.protein)}
      ${para(S.settings.protein === 'high' ? 'Worth it when the deficit is large or hunger is the struggle.' : 'Where the benefit for muscle levels off. Plenty for most.')}`, { why: ['protein', 'The evidence'] })}
    ${sec('Follow my measured burn', `${seg('followburn', [['on', 'On'], ['off', 'Off']], S.settings.followBurn, 'tight')}
      ${S.settings.followBurn === 'off' ? para('Off: the formula sets it.') : T.reliable ? '' : para(`From ${BURN_FOLLOW.days} complete days.`)}
      ${factOf('kcalNote').word ? para(esc(factOf('kcalNote').word)) : ''}`, { why: ['kcal', 'Why'] })}
    ${sec('Steps', `${seg('stepmode', [['auto', 'Grows with you'], ['fixed', 'Fixed']], S.settings.stepMode, 'tight')}
      ${S.settings.stepMode === 'fixed' ? `<div class="amount"><button class="step" data-act="stepfix" data-d="-1" aria-label="Lower the step target">−</button><b class="num">${fact('stepTarget')}</b><button class="step" data-act="stepfix" data-d="1" aria-label="Raise the step target">+</button></div>${sureOf('stepTarget')}` : ''}`, { why: ['steps', 'Why'] })}
    ${sec('This week', table([
      trow(`Calories${sureOf('kcal')}`, `${fact('kcal')} kcal`, 'strong'), trow('Protein', `${fact('protein')} g`, 'strong'),
      trow('Live estimate today', `${fmt(L.live)} kcal · ${L.liveProtein} g`, 'muted'),
      trow('Next update', dateLabel(T.next, { weekday: 'long', day: 'numeric', month: 'short' }))]) +
      para(`Held for the week. ${why('lock', 'Why')}`) +
      `<div class="rowb"><button class="ghost" data-act="retarget">Recalculate now</button></div>`)}`;
}

// ---------- training ----------
function vSetTrain() {
  const s = S.settings, p = S.profile;
  // With openGym off, everything here is about openGym's plan: only the switch remains.
  if (!ogOn()) return sec('openGym', ogSwitch() + para('Off: watch workouts and strap cardio still count.'));
  return `${sec('Train in openGym', ogSwitch() + part(ogPlanBlock), { why: ['block', 'How the block is set up'] })}
    ${sec('Programme', `<ul class="list picks">${Object.entries(PROGRAMS).map(([k, P]) => `<li>` +
      `<button class="rowbtn ${s.prog === k ? 'on' : ''}" data-act="prog" data-v="${k}"><span class="radio"></span><span class="grow">` +
      `<span class="nm">${esc(P.n)}</span><span class="sub">${esc(P.blurb)}</span></span></button></li>`).join('')}</ul>
      ${para('Changing keeps every session logged.', 'sub small')}`, { why: ['lift', 'Why this plan'] })}
    ${sec('Where you train', seg('equip', [['gym', 'Gym'], ['home', 'Dumbbells at home']], p.equip) + para(p.equip === 'home' ? 'Gym exercises are replaced by the closest dumbbell, band or bodyweight version.' : 'The programme as written.'))}
    ${sec('Shoulder care', `<label class="toggle"><input type="checkbox" data-act="shoulder" ${p.shoulder ? 'checked' : ''}>` +
      `<span class="grow"><b>Protect a sore shoulder</b>` +
      `<span class="sub">No loaded overhead work or flyes, plus a warm-up and a check-in.</span></span><i class="sw"></i>` +
      `</label>`, { why: ['shoulder', 'How it works'] })}
    ${sec('Rest between sets', seg('rest', [[0, 'Auto'], [60, '1:00'], [90, '1:30'], [120, '2:00'], [150, '2:30'], [180, '3:00'],
        [240, '4:00']], s.rest, 'scroll') + para(s.rest ? 'The same rest after every set, in openGym too.'
        : 'Auto: 2:30 after big lifts, 1:30 after small ones.'), { why: ['rest', 'Why'] })}
    ${sec('Smallest dumbbell step', `${seg('dbstep', [[1, '1 kg'], [2, '2 kg'], [2.5, '2.5 kg']], s.dbStep)}${para('How much a dumbbell lift goes up by.')}`)}`;
}

// ---------- profile ----------
function vSetProfile() {
  const p = S.profile, field = (label, id, v, attrs = 'type="number" inputmode="decimal"') => `<label>${label}<input id="${id}" ${attrs} value="${v}"></label>`;
  return `<div class="fgrid">
      <label>Sex<select id="p_sex"><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Male</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Female</option></select></label>
      ${field('Date of birth', 'p_dob', p.dob, 'type="date"')}
      ${field('Height, cm', 'p_h', p.h)}
      ${ogOn() ? `<label title="Set by your programme">Training days a week<b class="num">${trainDays()}</b></label>` : `<label>Training days a week<select id="p_days">${[2, 3, 4, 5, 6].map(n => `<option ${p.days == n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`}
      ${field('Start weight, kg', 'p_w0', p.w0)}
      ${field('Start waist, cm', 'p_waist0', p.waist0)}</div>
    ${para('Start weight and waist begin the progress lines.', 'sub small')}
    <button class="solid wide" data-act="profile">Save profile</button>
    ${sec(bmiLabel(targets().bmi), para(bmiNote(targets().bmi)), { why: ['waist', 'Why waist matters more'] })}`;
}

// ---------- reminders ----------
function vSetRemind() {
  const s = S.settings;
  if (!NATIVE) return para('Reminders need the Android app.');
  const off = REMIND.allowed === false;
  const times = (k, list) => seg(k, [['off', 'Off'], ...list.map(t => [t, t])], s[k], 'scroll');
  return `${para('Each reminder is only sent if the thing is still undone: a morning check already done, or a waist measured this week, is not reminded about. Today also lists everything due.')}
    ${batteryBlock('Reminders are set as alarms.')}
    ${off ? `<p class="flag">Notifications for Health are switched off on this phone.</p><div class="rowb"><button class="solid" data-act="remask">Allow notifications</button></div>` : ''}
    ${sec('Morning check and weigh-in', times('remAm', ['05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00']) + para('At your usual waking time. Type the weight into the notification itself.'), { why: ['checkin', 'Why regularly'] })}
    ${sec('Waist, once a week', seg('remWk', [['off', 'Off'], ['1', 'Mon'], ['3', 'Wed'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']], s.remWk, 'scroll') + para('Fifteen minutes after the morning reminder on that day, or at 08:15.'), { why: ['waist', 'Why the waist'] })}
    ${sec('Food log, evening', times('remPm', ['20:00', '20:30', '21:00', '21:30', '22:00', '22:30']) + para('Skips days with all three meals in. Its button logs yesterday’s breakfast again.'), { why: ['logging', 'Why whole days'] })}
    <p class="note">Android may deliver a reminder a few minutes late to save battery.${DEV.folder ? ' With a sync folder, each shows only on the device you used last.' : ''}</p>`;
}

// ---------- feel ----------
function vSetFeel() {
  const s = S.settings;
  return `${sec('Haptics', seg('haptics', [['full', 'Full'], ['subtle', 'Subtle'], ['off', 'Off']],
      s.haptics) + para(s.haptics === 'off' ? 'No vibration at all.' : s.haptics === 'subtle'
      ? 'Only for saves, finished sets, removals and warnings.' : 'Saves, finishes and warnings, plus a detent as a dial turns. Taps never vibrate.') +
      `<div class="rowb tight">${['detent', 'ok', 'done', 'warn'].map(k => `<button class="mini" data-act="trybuzz" data-v="${k}">${{ detent: 'Dial', ok: 'Saved', done: 'Finished', warn: 'Refused' }[k]}</button>`).join('')}</div>`)}
    ${sec('Sound', seg('sound', [['key', 'Key moments'], ['all', 'Every touch'], ['off', 'Off']], s.sound) + para(s.sound === 'off' ? 'No sounds.' : s.sound === 'all' ? 'A sound with every haptic.' : 'Saves, finishes, the strap and the pacer. Taps stay silent.') +
      (s.sound === 'off' ? '' : `<h3>Loudness</h3>${seg('sndVol', [['soft', 'Soft'], ['normal', 'Normal'], ['loud', 'Loud']],
          s.sndVol)}${NATIVE ? `<h3>Phone on vibrate or silent</h3>${seg('sndRing', [['follow', 'Stay quiet'], ['always', 'Play anyway']],
          s.sndRing)}${para('Sounds play at the media volume.', 'sub small')}` : ''}
      <div class="rowb tight">` +
        `<button class="solid" data-act="trysound" data-v="ok">Play a test sound</button>${[['done', 'Finished'], ['warn', 'Refused'], ['connect', 'Strap'], ['inhale', 'Breathe']].map(([k, l]) => `<button class="mini" data-act="trysound" data-v="${k}">${l}</button>`).join('')}</div>
      <p class="sub small" id="sndwhy" aria-live="polite"></p>`))}
    ${feelGestures()}
    ${sec('Motion', seg('motion', [['system', 'As the phone'], ['full', 'Full'], ['reduced', 'Reduced']], s.motion) + para('Reduced: no motion.'))}
    ${sec('Theme', seg('theme', [['system', 'As the phone'], ['light', 'Light'], ['dark', 'Dark']], s.theme))}
    ${sec('Evening', seg('evening', [['off', 'Off'], ['20', '8 pm'], ['21', '9 pm'], ['22', '10 pm']], s.evening))}
    ${sec('Pet', seg('pet', [['on', 'On'], ['off', 'Off']], s.pet) + para('Bean sits beside the greeting on Today. Its mood is this morning’s recovery and its eyelids are last night’s sleep. Tap it or pull it.'))}
    ${meterSection()}`;
}

// ---------- updates ----------
// The app checks GitHub for a newer version itself (updater.js, Updater.kt). Each build carries its own
// number, date and what changed (release.js, written by the GitHub build); the newest is one tap away on GitHub, and
// Android installs it over this one, keeping everything.
const RELEASES = 'https://github.com/yoyo196204-hub/Health/releases';
function buildAge() { return RELEASE?.at ? gapDays(RELEASE.at, todayKey()) : null; }
function vSetUpdate() {
  const R = RELEASE, age = buildAge();
  const notes = R?.notes?.length ? `<ul class="list notes">${R.notes.map(n => { const [h, ...t] = n.split(': '); return `<li>` +
    `<span class="nm">${esc(t.length ? h : n)}</span>${t.length ? `<span class="sub">${esc(t.join(': '))}</span>` : ''}</li>`; }).join('')}</ul>` : para('This copy was not built by GitHub, so it has no list of changes.');
  return `${sec('This version', table([trow('Version', esc((NATIVE ? APP.version : R?.name) || DASH)), trow('Built', R?.at
      ? dateLabel(R.at, { day: 'numeric', month: 'long', year: 'numeric' }) : DASH), ...(NATIVE && APP.installed ? [trow('Installed',
      dateLabel(dk(new Date(APP.installed)), { day: 'numeric', month: 'long', year: 'numeric' }))] : [])])
      + (age != null && age >= 21 ? para(`Built ${plural(age, 'day')} ago: there is probably a newer version.`, 'flag') : ''))}
    ${sec('What changed', notes)}
    ${updSection()}
    ${sec('Get the newest', `${para(NATIVE
        ? 'Or in your browser: this opens the newest version on GitHub; open the downloaded file and Android installs it over this one, keeping all your data. It is signed with the same key, so nothing else will install over it.'
        : 'In Chrome the app updates itself the next time it is opened online.')}
      <div class="rowb"><a class="solid link" href="${APK}">Download the newest</a><a class="ghost link" href="${RELEASES}">All versions</a></div>`)}`;
}
// After an update: once, what changed.
function updatedNotice() {
  if (!RELEASE?.name || !NATIVE) return;
  const was = S.meta.ver;
  if (was === RELEASE.name) return;
  S.meta.ver = RELEASE.name; save();
  if (was) setTimeout(() => toast(`Updated to ${RELEASE.name}`, 7000, { label: 'What changed', fn: () => { location.hash = 'set-update'; } }), 1200);
}

// ---------- data sources ----------
// Where each watch app turns on its Health Connect link: the apps on this phone, or both when neither is.
function watchSetup() {
  const gb = para('In Gadgetbridge: Settings › External integrations › Health Connect. Turn it on, allow every type, and turn on Sync after device sync.');
  const zepp = para('In Zepp: Profile › Health Connect (under third-party access). Turn on every type, so steps, sleep, heart rate, workouts and weight all flow through.');
  return APP?.gb && !APP?.zepp ? gb : APP?.zepp && !APP?.gb ? zepp : watchApp() === 'Gadgetbridge' ? gb + zepp : zepp + gb;
}
// Where the weigh-ins typed here stand in Health Connect, in one line.
function hcwLine(st) {
  if (S.settings.hcWrite === 'off') return 'Weigh-ins stay in this app and its backup.';
  if (st.writeWeight === false) return 'Not allowed yet: tap Permissions and allow Weight under “Write”.';
  const n = Object.keys(S.meta.hcw || {}).length, err = HCW.last && HCW.last.ok === false && HCW.last.perm !== false ? ` The last write failed (${esc(HCW.last.error || 'unknown')}); it is tried again after the next save.` : '';
  return `${plural(n, 'weigh-in')} written, so other apps and phones reading Health Connect see them. Waist has no Health Connect type: it stays here and in the backup.${err}`;
}
// Which app each figure comes from: the watch you wear (the one supplying sleep and heart rate), the other apps in
// friendly names, and where steps come from, with a choice when more than one app counts them.
function sourcesPick() {
  const W = wornWatch(), others = dataApps().filter(a => a !== W), src = stepSources();
  const line = W ? `Your watch: <b>${esc(W)}</b>, from your sleep and heart rate.${others.length ? ` Also writing: ${others.map(esc).join(', ')}.` : ''}` : '';
  const pick = src.length > 1 ? `<div class="opts"><span class="sub">Steps from</span>${seg('stepsrc', [['auto', 'Auto'], ...src.map(a => [a, esc(appLabel(a))])], S.settings.stepSrc, 'tight scroll')}</div>`
    + para(S.settings.stepSrc === 'auto' ? `Auto: ${W ? esc(W) : 'your watch'}, unless it plainly misses walks it recorded. Never added together.` : 'Only this app’s count is used.', 'sub small') : '';
  return line || pick ? `${line ? para(line) : ''}${pick}` : '';
}
function sourcesSection() {
  const n = o => Object.keys(o).filter(k => gapDays(k, todayKey()) < 30).length;
  const got = `Last 30 days in the app: steps ${n(S.steps)} · sleep ${n(S.sleep)} · resting heart rate ${n(S.rhr)} · watch workouts ${n(S.ex)} · weigh-ins ${n(S.weights)}`;
  let hc;
  if (NATIVE) {
    const st = SYNC.status, granted = st?.granted?.length || 0;
    hc = !st ? para('Checking Health Connect…')
      : st.sdk !== 'ok' ? para(st.sdk === 'update' ? 'Health Connect needs an update from the Play Store.' : 'Health Connect is not available on this phone.', 'flag')
      : `${para(granted ? `${granted} of ${st.all} data types allowed${st.history ? ', including history older than 30 days' : ''}. ${S.meta.sync
          ? `Synced ${ago(S.meta.sync)}.` : 'Not synced yet.'} The app syncs by itself each time you open it.`
          : 'Not connected yet. Allow access and the app fills itself in each time you open it.')}
        ${para(got)}
        ${granted ? para(st.bg === 'on'
            ? `Reading in the background about once an hour while the app is closed${BG.last ? `; last read ${ago(BG.last)}` : ''}. The widget's sleep ring updates from it; recovery and food are worked out when you open the app.${BG.err
            ? ` The last background read failed (${esc(BG.err)}); it is tried again.` : ''}`
          : st.bg === 'off' ? 'Background reading is off: the widget and reminders only move on when you open the app. Tap Permissions and allow “Access data in the background” to read about once an hour while it is closed.'
          : st.bg === 'unavailable' ? 'This phone’s Health Connect cannot read while the app is closed, so data arrives when you open it. A Health Connect update from the Play Store may add it.' : '') : ''}
        ${granted ? `<div class="opts"><span class="sub">Weigh-ins to Health Connect</span>${seg('hcwrite', [['on', 'Write them'], ['off', 'Keep here']], S.settings.hcWrite, 'tight')}</div>${para(hcwLine(st))}` : ''}
        <div class="rowb">${granted ? `<button class="solid" data-act="sync" ${SYNC.busy ? 'disabled' : ''}>${SYNC.busy ? 'Syncing…' : 'Sync now'}</button>` +
          `<button class="ghost" data-act="fullsync">Re-read 90 days</button>` : ''}<button class="${granted ? 'ghost' : 'solid'}" data-act="hcask">${granted ? 'Permissions' : 'Allow access'}</button>` +
          `</div>
        ${sourcesPick()}
        ${watchSetup()}`;
  } else {
    hc = `${para('The Android app gets watch data by itself; here, import a file.')}
      <div class="rowb"><a class="solid link" href="${APK}" download>Get the Android app</a><button class="ghost" data-act="move">Move my data to the app</button></div>
      ${para('Install the app, then tap Move. Nothing is deleted here.', 'sub small')}${sourcesPick()}`;
  }
  const strap = S.meta.h9 && NATIVE ? `${para(`${esc(S.meta.h9.name)} is remembered and reconnects with one tap${HR.battery != null ? `; battery ${HR.battery}%` : ''}.`)}<button class="ghost" data-act="hrforget">Forget this strap</button>`
    : `${para('Not connected yet.')}<div class="rowb"><a class="ghost link" href="#strap-live">Connect the strap</a></div>`;
  // History from files, read on this phone: Gadgetbridge's database or its export zip, Zepp's export (the zip as it
  // arrives, password and all, or the CSV files inside it), or a Health Connect backup. In the app, Health Connect
  // covers the recent weeks; these bring the history before them.
  const how = {
    Gadgetbridge: '<b>Gadgetbridge.</b> Data management › Export zip, or Export Data for the database alone. Every minute it kept comes in: steps, nights in stages, heart rate, HRV, blood oxygen and workouts.',
    Zepp: '<b>Zepp.</b> Profile › Settings › Account › Export data. Zepp emails a zip and shows its password: pick the zip as it is, and type the password here.',
  };
  const order = watchApp() === 'Gadgetbridge' ? ['Gadgetbridge', 'Zepp'] : ['Zepp', 'Gadgetbridge'];
  const files = watchPreview ? watchPreviewBlock() : WZIP.busy || WZIP.need || WZIP.err ? watchZipBlock() : `${NATIVE ? '' : para('Gadgetbridge, Zepp or a Health Connect backup, read on this phone.')}<details class="inner">` +
    `<summary>${NATIVE ? 'Bring in your older history' : 'Where to find each file'}</summary>
      ${order.map(k => para(how[k])).join('')}
      ${para('<b>Health Connect backup.</b> Health Connect’s own settings › Export: the “Health Connect.zip” holds every app’s data, as far back as Health Connect has it.')}
      ${para(`${NATIVE ? 'The daily sync reads at most 120 days; these fill in everything before, for longer baselines and more days for the links in your data. ' : ''}Everything is read on this phone, and days you typed yourself are kept.`)}
      </details><button class="ghost" data-act="wpick">Choose a file</button>`;
  return `<h3>Health Connect ${NATIVE ? '' : '<span class="src">in the app</span>'}</h3>${hc}${NATIVE ? `<h3>Your other device</h3>${part(devBlock)}` : ''}<h3>openGym</h3>${ogSwitch(false)}${ogOn() ? part(ogSourcesBlock) : ''}<h3>Polar H9</h3>${strap}<h3>History files</h3>${files}
    <input type="file" id="wfile" multiple hidden>`;
}

// ---------- backup and data ----------
const CUT = { months: 12, groups: { food: true, activity: true, body: false, training: false } };
function cutDate() { const d = new Date(); d.setMonth(d.getMonth() - CUT.months); return dk(d); }
// Persisted: whether the browser promised not to clear this site's storage under pressure (asked for at start).
let persisted = null;
navigator.storage?.persisted?.().then(v => { persisted = v; }).catch(() => {}); // unknown: the line is left out
function vSetData() {
  const U = usage(), snaps = snapList().filter(x => Date.now() - x.at < 30 * DAY), groups = Object.keys(CUT.groups).filter(g => CUT.groups[g]);
  const pre = groups.length ? prune(cutDate(), groups, true) : { days: 0, n: {} };
  const V = VH ? vaultStats() : null, recN = RSTORE.map.size;
  // ---- where it is ----
  // When the last save was is in Storage health; here only a failure, with what is wrong.
  const saved = VH ? (VAULT.ok === false ? `<span class="bad">Last write failed: ${esc(VAULT.err)}. Retrying.</span>` : '')
    : saveFailed ? '<span class="bad">Not being saved: storage is full or blocked</span>' : '';
  const where = VH ? table([
      trow('Logs, settings and targets', bytes(V?.state || U.bytes)),
      trow('Strap recordings', (V?.recN ?? recN) ? `${plural(V?.recN ?? recN, 'recording')} · ${bytes(V?.recs || 0)}` : 'None yet'),
      trow('Restore points', bytes(V?.points || 0)),
      ...(V?.binN ? [trow('Deleted recordings, kept 30 days', `${V.binN} · ${bytes(V.bin)}`, 'muted')] : []),
      trow('Free on this phone', V?.free ? bytes(V.free) : DASH, 'muted')])
    + para('Private files in the app. Only uninstalling or <b>Clear storage</b> removes them; the backup folder covers that.')
    : table([trow('Logs and settings', bytes(U.bytes)), trow('Strap recordings', plural(recN, 'recording')), trow('Kept when space runs low', persisted ? 'Yes, promised' : persisted === false ? 'Not promised' : DASH, persisted ? '' : 'muted')])
      + (persisted ? '' : para('The browser may clear this when space is short: export a backup now and then.'));
  // ---- backups ----
  const auto = NATIVE ? (BACKUP.folder ? para(`A copy goes to <b>${esc(BACKUP.folder)}</b> once a day${S.meta.backup
      ? `, last on ${dateLabel(S.meta.backup)}`
      : ''}, plus one kept for each month. It survives uninstalling the app.`) + '<div class="rowb"><button class="ghost" data-act="bkpick">Change folder</button><button class="ghost" data-act="bknow">Back up now</button></div>'
    : para('<b>Choose a folder, say Documents.</b> A daily copy there survives uninstalling or a new phone.', 'flag') + '<div class="rowb"><button class="solid" data-act="bkpick">Choose backup folder</button></div>') : '';
  // ---- restore points ----
  const pts = VH ? vaultPoints() : [], KIND = { day: 'End of day', month: 'Start of month', guard: 'Before a large removal' };
  const ptList = pts.length ? `<ul class="list points">${pts.slice(0, 20).map(x => `<li><div class="row"><span class="grow">` +
    `<span class="nm">${KIND[x.kind]} · ${new Date(x.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>` +
    `<span class="sub">${bytes(x.bytes)}</span></span>` +
    `<button class="ghost sm" data-hold="ptrestore" data-v="${x.kind}|${esc(x.name)}">Hold to restore</button></div>` +
    `</li>`).join('')}</ul>`
    : para('The first appears tomorrow. One a day is kept for 14 days, one a month for two years.');
  const binRecs = VH && V?.binN ? (() => { try { return JSON.parse(VH.recBin()).filter(x => x && !RSTORE.map.has(x.id)); } catch (e) { logError(e, 'me:deleted recordings', true); return []; } })() : [];
  const fmtN = n => Object.entries(n).filter(([, c]) => c).map(([k, c]) => `${c} ${({ food: 'food days', full: 'day flags',
      weights: 'weigh-ins', waist: 'waist readings', steps: 'step days', sleep: 'nights', sleepx: 'sleep details',
      rhr: 'resting HR days', wx: 'watch extras', ex: 'watch workout days', hrv: 'morning checks', hrd: 'heart-rate days', sth: 'hourly step days',
      lab: 'lab sessions', lifts: 'lifting sessions', cardio: 'cardio days', prehab: 'warm-ups', swaps: 'swaps' })[k]
      || k}`).join(', ');
  return jumpSecs([
    { chip: 'Health', id: 'ds-health', title: 'Storage health', body: healthCard() },
    { chip: 'Storage', id: 'ds-where', title: 'Where your data is', body: `${saved ? `<p class="savedline">${ic('check')} ${saved}</p>` : ''}${where}` },
    { chip: 'Backups', id: 'ds-backup', title: 'Backups', body: `${auto}${NATIVE ? para(S.meta.exported ? `Last exported to a file ${dateLabel(S.meta.exported)}.` : 'Never exported to a file.') : ''}
      <div class="rowb"><button class="ghost" data-act="export">Export a file</button><button class="ghost" data-act="import">Import a file</button><input type="file" id="imp" accept="application/json,.json" hidden></div>` },
    { chip: 'Restore', id: 'ds-restore', title: 'Restore', body: `${snaps.length ? `<h3>Before recent changes</h3><ul class="list points">${snaps.map(x => `<li><div class="row"><span class="grow">` +
      `<span class="nm">${esc(x.why || 'A copy')}</span><span class="sub">${ago(x.at)}</span></span>` +
      `<button class="ghost sm" data-hold="snaprestore" data-v="${esc(x.id)}">Hold to go back</button></div></li>`).join('')}</ul>` : ''}
      ${VH ? `<h3>Restore points</h3>${ptList}${para('Restoring can be undone. Strap recordings are not changed.', 'sub small')}` : ''}
      ${binRecs.length ? `<h3>Deleted recordings</h3><ul class="list">${binRecs.slice(0, 15).map(r => `<li><div class="row">` +
        `<span class="grow"><span class="nm">${esc(REC_KINDS[r.kind]?.[0] || 'Recording')}</span>` +
        `<span class="sub">${r.t0 ? new Date(r.t0).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</span>` +
        `</span><button class="ghost sm" data-act="recundel" data-v="${esc(r.id)}">Put back</button></div></li>`).join('')}</ul>` : ''}` },
    { chip: 'Bring in', id: 'ds-halftone', title: 'Bring in Halftone', body: `${para('Every set, shoulder report, bodyweight and cardio from a Halftone backup. Days already here are kept.')}
      <div class="rowb"><button class="ghost" data-act="htpick">Choose a Halftone backup</button><input type="file" id="htimp" accept="application/json,.json" hidden></div>` },
    { chip: 'Stored', id: 'ds-stored', title: 'What is stored', body: table(U.groups.map(g => trow(g.label, g.days ? `${fmt(g.days)} days${g.first ? ` <i>since ${dateLabel(g.first, { month: 'short', year: 'numeric' })}</i>` : ''}` : DASH))) },
    { chip: 'Clean up', id: 'ds-cut', title: 'Remove old data', body: `${para('Clears what you pick, older than a date. Settings and foods stay; it can be undone.')}
      <h3>Older than</h3>${seg('cutm', [[3, '3 months'], [6, '6 months'], [12, '1 year'], [24, '2 years']], CUT.months, 'tight')}
      <h3>Which</h3><div class="checks">${Object.entries(STREAMS).map(([g, [label]]) => `<label class="check"><input type="checkbox" data-act="cutg" data-v="${g}" ${CUT.groups[g] ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
      <p class="sub cutsum">${pre.days ? `Before ${dateLabel(cutDate(), { day: 'numeric', month: 'long', year: 'numeric' })}: ${fmtN(pre.n)}.` : `Nothing older than ${dateLabel(cutDate(), { day: 'numeric', month: 'long', year: 'numeric' })} in what you picked.`}</p>
      ${CUT.groups.body ? para('Removing old weigh-ins shortens the weight trend chart; the trend itself uses the last three weeks.', 'flag') : ''}
      <button class="danger wide" data-hold="cut" ${pre.days ? '' : 'disabled'}>Hold to remove ${pre.days ? plural(pre.days, 'day') : ''}</button>` },
    { chip: 'Start again', id: 'ds-erase', title: 'Start again', body: `${para('Erases every log and setting. A copy is kept first; backups are left alone.')}<button class="danger wide" data-hold="erase">Hold to erase everything</button>` },
  ]);
}
function vHalftone(P) {
  const pr = P.profiles[P.pick], c = pr.conv;
  return `<div class="scrim" data-act="importno"></div><aside class="sheet" role="dialog" aria-label="Bring in Halftone" data-key="halftone"><div class="grab"></div>
    <div class="eyebrow">From ${esc(P.from)}</div><h1>Bring in Halftone?</h1>
    ${P.profiles.length > 1 ? `<h3>Whose training</h3>${seg('htpick2', P.profiles.map((x, i) => [i, esc(x.name)]), P.pick)}` : ''}
    ${table([trow('Lifting sessions', fmt(c.days)), trow('Sets', fmt(c.sets)), trow('Bodyweight readings', fmt(Object.keys(c.weights).length)), trow('Cardio days', fmt(Object.keys(c.cardio).length)), c.seeded ? trow('Demonstration sessions left out', c.seeded, 'muted') : ''])}
    ${para('These are added to what is here; any day already logged in Health keeps Health’s version. A copy is kept first, so this can be undone.')}
    <div class="rowb"><button class="solid" data-act="htok" ${c.days || Object.keys(c.weights).length ? '' : 'disabled'}>Add to Health</button><button class="ghost" data-act="importno">Cancel</button></div></aside>`;
}
function vWhy(key) {
  const e = EVID[key];
  if (!e) return '';
  return `${sheetTop(`${pill(e.lv)} ${e.g}`, e.t, `why-${key}`, 'close')}<p>${part(e.b)}</p>
    <ol class="refs">${e.s.map(s => `<li>${s}</li>`).join('')}</ol></aside>`;
}
function vImport(P) {
  return `<div class="scrim" data-act="importno"></div><aside class="sheet" role="dialog" aria-label="Bring in data" data-key="import"><div class="grab"></div>
    <div class="eyebrow">From ${esc(P.from)}</div><h1>Replace with this backup?</h1>
    <p>${importSummary(P.data)}. This replaces what is in the app now; watch data refills on the next sync. A copy of what is here now is kept first, so this can be undone.</p>
    <div class="rowb"><button class="solid" data-act="importok">Replace</button><button class="ghost" data-act="importno">Cancel</button></div></aside>`;
}

// ---------- actions ----------
function setAct(a, el) {
  const v = el.dataset.v, s = S.settings, p = S.profile;
  const set = (k, val, msg) => { s[k] = val; save(); buzz('tick'); render(); if (msg) toast(msg); return true; };
  switch (a) {
    case 'pace': return set('pace', v, `Pace: ${PACE[v][0].toLowerCase()}. Targets recalculated.`);
    case 'protein': return set('protein', v);
    case 'followburn': s.followBurn = v; S.meta.tgt = null; settleTargets(); save(); buzz('tick'); render(); toast(v === 'on' ? `Following your measured burn once it is reliable. Target ${fmt(targets().kcal)} kcal` : `On the formula. Target ${fmt(targets().kcal)} kcal`); return true;
    case 'stepmode': if (v === 'fixed' && !s.stepFixed) s.stepFixed = clamp(Math.round(factOf('stepTarget').value / 100) * 100, 1000, 30000); return set('stepMode', v);
    case 'stepfix': s.stepFixed = clamp(Math.round(((s.stepFixed || factOf('stepTarget').value) + 500 * +el.dataset.d) / 100) * 100, 1000, 30000); save(); buzz('tick'); render(); return true;
    case 'retarget': S.meta.tgt = null; settleTargets(); buzz('ok'); render(); toast(`Target now ${fmt(targets().kcal)} kcal`); return true;
    case 'prog': if (s.prog !== v) { s.prog = v; p.days = PROGRAMS[v].per; } return set('prog', v, `${PROGRAMS[v].short}: ${PROGRAMS[v].per} days a week`);
    case 'equip': p.equip = v; save(); buzz('tick'); render(); return true;
    case 'rest': return set('rest', +v);
    case 'dbstep': return set('dbStep', +v);
    case 'haptics': s.haptics = v; save(); buzz('ok'); render(); return true;
    case 'remAm': case 'remWk': case 'remPm': {
      s[a] = v; save(); buzz('tick');
      if (v !== 'off' && NATIVE && REMIND.allowed !== true) nat('remindAsk');
      remindPlan(); render(); return true;
    }
    case 'remask': nat('remindAsk'); return true;
    case 'battask': nat('batteryAsk'); buzz('tick'); return true;
    case 'trybuzz': { const was = s.haptics; if (was === 'off') toast('Haptics are off'); buzz(v); return true; }
    case 'motion': return set('motion', v);
    case 'pet': return set('pet', v);
    case 'devmeter': meterDevSet(v === 'on'); buzz('tick'); render(); return true;
    case 'meterstart': meterStart(); buzz('tick'); render(); return true;
    case 'meterstop': meterStop(true); return true;
    case 'metercopy': trCopy(meterText()); return true;
    case 'sound': return set('sound', v);
    case 'sndVol': case 'sndRing': s[a] = v; save(); render(); sfx('ok'); return true;
    case 'trysound': {
      audioUnlock();
      const why = sfx(v);
      if (v === 'inhale' && !why) setTimeout(() => sfx('exhale'), 1400);
      // Said plainly when nothing can be heard, with what to change.
      const p = phoneAudio(), el = $('#sndwhy');
      const say = { off: 'Sound is off.', key: '', vibrate: 'The phone is on vibrate (the alert slider), so the app stays quiet. Move the slider to ring, or choose Play anyway above.',
        silent: 'The phone is on silent (the alert slider, or Do Not Disturb), so the app stays quiet. Move the slider to ring, or choose Play anyway above.',
        media: 'Media volume is at zero. Press the volume up key while a sound plays to raise it.', none: 'This browser cannot make sounds.',
        locked: 'Sound was blocked until now. It is unlocked; tap again.' }[why] ?? '';
      if (el) el.textContent = say || `Playing${p && p.media != null ? ` at media volume ${p.media} of ${p.mediaMax}` : ''}. If you hear nothing, raise the media volume.`;
      return true;
    }
    case 'theme': s.theme = v; save(); applyTheme(); buzz('tick'); render(); return true;
    case 'evening': s.evening = v; save(); applyEvening(); buzz('tick'); render(); return true;
    case 'cutm': CUT.months = +v; buzz('tick'); render(); return true;
    case 'welcomed': S.meta.welcomed = true; save(); buzz('tick'); render(); return true;
    case 'bknow': if (NATIVE) { S.meta.backup = null; autoBackup(true); toast('Backing up…'); } return true;
    case 'htpick': $('#htimp').click(); return true;
    case 'dsjump': document.getElementById(v)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); buzz('tick'); return true;
    case 'recundel': {
      let r = null; try { r = JSON.parse(VH.recBin()).find(x => x?.id === v); } catch (e) { logError(e, 'me:deleted recordings'); }
      if (r && recPut(r)) { buzz('ok'); toast('Recording put back'); } else toast('That recording could not be read');
      render(); return true;
    }
    case 'htpick2': pending.pick = +v; buzz('tick'); render(); return true;
    case 'htok': {
      const pr = pending.profiles[pending.pick];
      const sid = snapshot('Before bringing in Halftone');
      const got = halftoneMerge(pr.conv);
      S.meta.imported = 'halftone'; pending = null; save(); buzz('done'); render();
      toast(`Added ${plural(got.days, 'session')}, ${plural(got.weights, 'weigh-in')}`, 6000, { label: 'Undo', fn: () => { restoreSnapshot(sid); render(); toast('Halftone import undone'); } });
      return true;
    }
  }
  return false;
}
ACT_HOLD.cut = () => {
  const groups = Object.keys(CUT.groups).filter(g => CUT.groups[g]);
  if (!groups.length) return;
  const sid = snapshot(`Before removing data older than ${dateLabel(cutDate(), { day: 'numeric', month: 'short', year: 'numeric' })}`);
  const r = prune(cutDate(), groups);
  save(); render();
  toast(`Removed ${plural(r.days, 'day')} of old data`, 7000, { label: 'Undo', fn: () => { restoreSnapshot(sid); render(); toast('Put back'); } });
};
ACT_HOLD.erase = () => {
  const sid = snapshot('Before erasing everything');
  const keep = { meta: { h9: S.meta.h9, welcomed: true, backup: S.meta.backup } };
  S = sanitize(keep); save(); location.hash = 'today'; render();
  toast('Everything erased', 8000, { label: 'Undo', fn: () => { restoreSnapshot(sid); render(); toast('Put back'); } });
};
ACT_HOLD.ptrestore = b => {
  const [kind, name] = String(b.dataset.v || '').split('|'), D = vaultPoint(kind, name);
  if (!D) { buzz('warn'); toast('That restore point could not be read'); return; }
  const sid = snapshot(`Before restoring the point of ${name.replace('.json', '')}`);
  const seq = S.meta.seq; S = D; S.meta.seq = seq; save(); buzz('done'); render();
  toast(`Restored: ${importSummary(D)}`, 7000, { label: 'Undo', fn: () => { restoreSnapshot(sid); render(); toast('Back as it was'); } });
};
ACT_HOLD.snaprestore = b => { if (restoreSnapshot(b?.dataset?.v)) { render(); buzz('ok'); toast('Restored the copy'); } else toast('That copy could not be read'); };
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('view-me.js');
