'use strict';
// What a strap recording means for you, in plain words: one verdict, two or three sentences on why, and one thing to
// do. Everything below it on the recording's page is the evidence; this is the reading of it.
//
// The rules are the ones the rest of the app already uses, said once here so every screen says the same:
//  - A resting reading (morning or spot check) is read against the same person's own usual, same kind and position:
//    ln RMSSD mean ± half an SD, the smallest worthwhile change (Plews 2012, Buchheit 2014). Lower HRV together with a
//    higher resting heart rate is the stronger sign of strain; either alone is weaker (Plews 2013, Buchheit 2014).
//  - Until there are 7 earlier readings there is no usual, so the reading is set against healthy adults (Nunan 2010),
//    which says little about one person and is only offered as a rough frame.
//  - A reading under 90% clean beats is said to be loose, whatever it shows.
//  - Cardio: where the time went by zone, the load against your own sessions, the threshold from α1 (Rogers 2021),
//    and the first-minute heart-rate recovery (Cole 1999).

// tone: good | ok | warn | bad | none. Returns null when there is nothing honest to say.
function recTakeaway(r, R) {
  const A = R?.A, x = r.x || {}, who = r.who === 'me' ? 'you' : personName(r.who), your = r.who === 'me' ? 'your' : `${personName(r.who)}'s`;
  const loose = A && A.q < 90 ? `Only ${A.q}% of the beats came through clean, so read this loosely; wet the electrodes and keep still next time.` : '';
  const out = (tone, head, why, act) => ({ tone, head, why: why.filter(Boolean), act });

  if (['morning', 'spot'].includes(r.kind)) {
    if (!A) return out('none', 'Too few clean beats to read', ['The strap lost contact or the beats were too irregular to measure HRV.'], 'Wet the electrodes, tighten the strap and take it again lying still.');
    const peers = recPeers(r).map(p => recRead(p)?.A).filter(Boolean);
    const O = ownRef(A.ln, peers.map(p => p.ln)), H = ownRef(A.hr, peers.map(p => p.hr));
    const ms = `${r1(A.rmssd)} ms`, bpm = `${Math.round(A.hr)} bpm`;
    const breath = A.br != null && A.br < 9 ? `Breathing was slow (${r1(A.br)} a minute), which raises HRV on its own; breathe normally for a fair reading.` : '';
    const spot = r.kind === 'spot' ? 'A spot check depends on what you were just doing; a morning check on waking is the one to steer training by.' : '';
    if (O.m == null) {
      const [nm, ns] = NORMS.rmssd, z = (A.rmssd - nm) / ns;
      const pop = z < -1 ? 'on the low side of' : z > 1 ? 'on the high side of' : 'inside';
      return out('none', `Learning ${your} usual`, [
        `HRV ${ms} at ${bpm}. That is ${pop} the range for healthy adults (about ${nm - ns}–${nm + ns} ms), but people differ so much that this says little about ${who === 'you' ? 'you' : 'them'}.`,
        `What matters is change against ${your} own usual, which needs ${7 - O.n} more ${REC_KINDS[r.kind][0].toLowerCase()}${7 - O.n === 1 ? '' : 's'}.`, loose, breath],
        r.kind === 'morning' ? 'Take one each morning on waking, lying still, before coffee.' : 'Take a morning check on waking to start a baseline.');
    }
    const band = `${bandTxt(O)} ms`, hrUp = H.word === 'above', hrDown = H.word === 'below';
    // The reading before, against the same band: two low ones in a row say more than one.
    const prevLow = peers[0] && peers[0].ln < O.lo;
    let t;
    if (O.word === 'within') t = out(hrUp ? 'ok' : 'good', `In ${RANGE}`, [
      `HRV ${ms} is inside ${your} usual band of ${band}${hrUp ? `, though heart rate is a little higher than usual (${bpm})` : ` and heart rate is ${hrDown ? 'lower than' : 'about'} usual (${bpm})`}.`,
      hrUp ? 'Heart rate up on its own is a weak signal: caffeine, a warm room or getting up quickly can do it.' : 'Day-to-day wobble inside this band is noise, not a change.'],
      `${VERDICT_DO.go[0]}.`);
    else if (O.word === 'above') t = out(hrUp ? 'ok' : 'good', hrUp ? 'Higher than usual' : 'Recovered', [
      `HRV ${ms} is above ${your} usual band of ${band}, with heart rate ${hrUp ? `higher than usual (${bpm})` : hrDown ? `lower than usual (${bpm})` : `about usual (${bpm})`}.`,
      hrUp ? 'High HRV with a raised heart rate is an unusual mix; it can follow a very hard block or poor sleep, so go by how you feel.' : 'Your body is showing it has recovered from recent load.'],
      hrUp ? 'Train as planned, and ease off if you feel flat.' : 'A good day for a hard session if one is planned.');
    else if (hrUp) t = out('bad', 'Under strain', [
      `HRV ${ms} is below ${your} usual band of ${band} and heart rate is up (${bpm}). Together that is the clearest sign the body has not recovered: hard training, short sleep, alcohol, stress or an illness starting.`,
      prevLow ? 'It is the second low reading in a row, which makes it more than a one-off.' : ''],
      'Keep today easy: rest, a walk or easy cardio. Move any hard session to a day this comes back.');
    else t = out('warn', prevLow ? 'Low two days running' : 'A little low', [
      `HRV ${ms} is below ${your} usual band of ${band}, with heart rate about usual (${bpm}).`,
      prevLow ? 'Two low readings in a row are worth acting on even without a raised heart rate.' : 'One low reading with a normal heart rate is a weak signal on its own.'],
      prevLow ? 'Make today easier than planned and protect tonight\'s sleep.' : 'Train as planned but add nothing extra, and check again tomorrow.');
    t.why.push(loose, breath, spot);
    t.why = t.why.filter(Boolean);
    return dayCall(t, r);
  }

  if (r.kind === 'cardio') {
    const max = hrMaxOf(r.who), L = R.X && max ? hrLoad(R.X, max) : null, avg = x.avg ?? (A ? Math.round(A.hr) : null);
    if (!L && avg == null) return null;
    const why = [], tot = L ? L.z.reduce((a, b) => a + b, 0) : 0;
    let tone = 'ok', head = 'Session logged';
    if (tot > 60) {
      const easy = (L.z[0] + L.z[1]) / tot, hard = (L.z[3] + L.z[4]) / tot, mid = L.z[2] / tot;
      head = hard >= 0.4 ? 'A hard session' : easy >= 0.7 ? 'An easy, aerobic session' : mid >= 0.4 ? 'A steady, moderate session' : 'A mixed session';
      why.push(`${Math.round(easy * 100)}% of the time was easy, ${Math.round(mid * 100)}% moderate, ${Math.round(hard * 100)}% hard.`);
      // Load against the same person's own earlier cardio, the only fair comparison for TRIMP.
      const prev = recPeers(r, 20).map(p => { const P = recRead(p); return P?.X ? hrLoad(P.X, max).trimp : null; }).filter(Number.isFinite);
      if (prev.length >= 3) {
        const m = median(prev), f = L.trimp / m;
        why.push(f > 1.3 ? `Its load (TRIMP ${Math.round(L.trimp)}) is well above ${your} usual session (${Math.round(m)}).` : f < 0.7 ? `Its load (TRIMP ${Math.round(L.trimp)}) is lighter than ${your} usual session (${Math.round(m)}).` : `Its load (TRIMP ${Math.round(L.trimp)}) is about ${your} usual (${Math.round(m)}).`);
        if (f > 1.3 || hard >= 0.4) tone = 'warn';
      }
      tone = tone === 'warn' ? 'warn' : 'good';
    } else if (avg != null) why.push(`Average ${avg} bpm${x.max ? `, highest ${x.max}` : ''}.${max ? '' : ' Add a year of birth to see zones.'}`);
    if (x.vt1) why.push(`α1 put ${your} aerobic threshold near ${x.vt1} bpm today: below it is truly easy, fat-burning work.`);
    if (x.hrr != null) why.push(x.hrr < 12 ? `Heart rate fell only ${x.hrr} bpm in the minute after stopping; under 12 is slower than it should be (Cole 1999). If it repeats, mention it to a doctor.` : `Heart rate fell ${x.hrr} bpm in the minute after stopping${x.hrr >= 20 ? ', a strong recovery' : ', a normal recovery'}.`);
    if (loose) why.push(loose);
    const hardDay = /hard/i.test(head) || tone === 'warn';
    return out(tone, head, why, hardDay ? 'Keep the next day or two easy.'
      : x.vt1 ? `Keep easy sessions under about ${x.vt1} bpm.` : 'Fine to train again tomorrow.');
  }

  if (r.kind === 'ortho' && R.X) {
    const st = (r.marks || []).find(m => /stand/i.test(m[1]))?.[0];
    if (st == null) return null;
    const X = R.X, [a0, a1] = idxAt(X, Math.max(0, st - 90), st - 5), [c0, c1] = idxAt(X, Math.max(st + 30, X.dur - 60), X.dur);
    const Ly = statsRuns(X.rr, runsIn(X, a0, a1)), Sd = statsRuns(X.rr, runsIn(X, c0, c1)), R30 = ratio3015(X, st);
    if (!Ly || !Sd) return null;
    const rise = Math.round(Sd.hr - Ly.hr);
    const big = rise >= 30, ok = R30 && R30.r >= 1.04;
    return out(big ? 'warn' : ok ? 'good' : 'ok', big ? 'A big jump on standing' : ok ? 'A normal response to standing' : 'A muted response to standing', [
      `Heart rate went from ${Math.round(Ly.hr)} lying to ${Math.round(Sd.hr)} standing, a rise of ${rise} bpm${R30 ? `, and the 30:15 ratio was ${R30.r.toFixed(2)}` : ''}.`,
      big ? 'A rise of 30 or more can come from dehydration, a hard day before, or illness; with dizziness on standing, over 10 minutes, it is something a doctor checks.'
        : ok ? 'The nerves that steady heart rate when you stand reacted as expected.' : 'A smaller bounce than typical; it falls with age and after hard training, so compare with your own next tests.', loose],
      big ? 'Drink, take it easy today, and repeat the test tomorrow.' : 'Repeat it now and then, same time of day, to see your own pattern.');
  }

  if (r.kind === 'rf' && x.best) return out('good', `${x.best} breaths a minute is ${your} rate`, [
    'At this pace heart rate swung most with each breath, which is where slow breathing calms the nervous system best (Lehrer & Gevirtz 2014).', loose],
    `Use ${x.best} a minute in Breathe, 10 minutes a day.`);
  if (r.kind === 'breathe' && x.rsa != null) {
    const strong = x.rsa >= 10;
    return out(strong ? 'good' : 'ok', strong ? 'Heart and breath in sync' : 'Some sync with the breath', [
      `Heart rate rose and fell about ${r1(x.rsa)} bpm with each breath${x.share != null ? `, with ${Math.round(x.share)}% of the rhythm at the breath` : ''}. Bigger swings mean slow breathing is doing its job.`, loose],
      strong ? 'Keep the habit; a few minutes before sleep helps most.' : 'Breathe a little slower and deeper, through the nose, with a longer out-breath.');
  }
  if (r.kind === 'hrr' && x.hrr != null) return out(x.hrr < 12 ? 'warn' : 'good', x.hrr < 12 ? 'Slow to come down' : 'Healthy recovery', [
    `Heart rate fell ${x.hrr} bpm in 60 seconds from ${x.hr0 ?? '—'} bpm. ${x.hrr < 12 ? 'Under 12 is slower than expected after effort (Cole 1999); one reading can be off, so repeat it.' : 'Over 12 is normal; it rises as fitness improves.'}`],
    x.hrr < 12 ? 'Repeat it after your next session; if it stays under 12, mention it to a doctor.' : 'Compare it with sessions stopped at a similar heart rate.');
  if (A && (r.kind === 'live' || r.kind === 'raw')) return out('none', 'A free recording', [
    `${clock(A.dur)} at an average ${Math.round(A.hr)} bpm, HRV ${r1(A.rmssd)} ms. Readings like this depend on what you were doing, so they are not set against your usual.`, loose],
    r.marks?.length > 1 ? 'Compare the stretches you marked below.' : 'Add marks next time to compare what you were doing.');
  return null;
}
// Your morning check is one of the things the day's verdict reads (readiness() in model.js), with resting heart rate
// and sleep. So what it tells you to do is the verdict's own words, never a second call that could disagree with
// Today; when the verdict differs from the reading alone, the reason is said.
function dayCall(t, r) {
  const k = r.who === 'me' && r.ref?.s === 'hrv' ? r.ref.k : null, R = k ? readiness(k) : null;
  if (!R || R.level === 'unknown') return t;
  const act = `${VERDICT_DO[R.level][0]}.`;
  if (act !== t.act && R.why[0]) t.why.push(`The day's verdict also reads resting heart rate and sleep: ${R.why[0][1].charAt(0).toLowerCase() + R.why[0][1].slice(1)}.`);
  t.act = act;
  return t;
}
// A usual band in ms, as whole numbers unless that would make it look like one number (59–59).
function bandTxt(O) {
  const a = Math.exp(O.lo), b = Math.exp(O.hi);
  return Math.round(a) === Math.round(b) ? `${a.toFixed(1)}–${b.toFixed(1)}` : `${Math.round(a)}–${Math.round(b)}`;
}
function recTakeawayCard(r, R, facts = '') {
  const t = recTakeaway(r, R);
  if (!t) return '';
  // One reason in sight; the rest is a tap away.
  return `<section class="card take tk-${t.tone}"><span class="eyebrow">What this means</span><h2>${t.head}</h2>
    ${facts}<p>${t.why[0] || ''}</p>${t.act ? `<p class="tkact"><b>What to do</b>${t.act}</p>` : ''}
    ${t.why.length > 1 ? `<details class="fold"><summary><span class="grow"><b>More on this</b></span></summary><div class="panel">${t.why.slice(1).map(s => `<p>${s}</p>`).join('')}</div></details>` : ''}</section>`;
}
(self.LOADED ||= []).push('strap-read.js');
