'use strict';
// The app's words for things it says on more than one screen. Each idea has one wording, kept here, so two screens
// can't name the same reading differently. test/run.js fails if a banned synonym (BANNED) shows up in the app's files.

// The band of your own values (mean ± a part of a standard deviation, over your baseline weeks).
const USUAL_WORD = 'your usual';
const RANGE = USUAL_WORD + ' range';
const upper1 = s => s.charAt(0).toUpperCase() + s.slice(1);

// The day's recovery verdict (readiness() in model.js): one short word for the ring and the zone, and what it means you
// do. The strap's own read and the widget use the same words.
const VERDICT_WORD = { go: 'Ready', care: 'Go steady', easy: 'Take it easy', unknown: 'Learning' };
const VERDICT_DO = {
  go: ['Train as planned', 'Nothing in your data argues against it.'],
  care: ['Train, but listen to your body', 'Not every signal is at your usual. Keep the plan, skip anything extra.'],
  easy: ['Keep today easy', 'Walk, mobility or a light session. Rule out illness if it lasts.'],
  unknown: ['Not enough data yet', 'A week of morning checks with the H9, or a few synced nights, and this fills in.'],
};

// Data checks: what each result is called, and the count line on You and Insights (short: the You tile, which leaves
// out the passed count when something needs you).
const CHECK_WORD = { ok: 'Passed', look: 'Worth a look', bad: 'Off', na: 'Not enough data' };
function checksLine(s, short = false) {
  if (!(s.bad + s.look)) return `All ${s.ok} passed${s.na && !short ? ` · ${s.na} need more data` : ''}`;
  return [s.bad ? `${s.bad} off` : '', s.look ? `${s.look} worth a look` : '', short ? '' : `${s.ok} passed`].filter(Boolean).join(' · ');
}

// A statistic over days that barely differ says nothing (a ±0 spread, an interval of 0 to 0): it is shown as this.
const TOO_FEW = 'too few different days to tell';
// A figure whose inputs look wrong (sane.js): shown instead of it, with the confidence bar empty.
const NO_CLEAN = 'Not enough clean data yet';

// Synonyms that must not come back. Matched case-insensitively against every app file by the test.
const BANNED = ['normal range', 'your normal', 'your range', 'your own normal', 'your own range', 'well recovered', 'do not add up'];


// Day tags: what a day held, asked the next morning as "Yesterday, any of these?". Each reads on its own as an answer.
// [id, chip, what it means in full].
const DAYTAGS = [['alc', 'Alcohol', 'Any alcohol'], ['caf', 'Late caffeine', 'Caffeine after 2 pm'], ['ill', 'Felt ill', 'Felt ill or run down'], ['str', 'Stressed', 'A stressful day'], ['none', 'None of these', 'None of these']];
const DAYTAG_ASK = 'Yesterday, any of these?';
function dayTagChips(k, on, now = false) {
  return `<div class="tagchips grid">${DAYTAGS.map(([v, l, full]) => `<button class="chip ${on.includes(v) ? 'on' : ''}" aria-pressed="${on.includes(v)}" title="${full}" data-act="daytag"${now ? ' data-now="1"' : ''} data-v="${v}" data-k="${k}">${l}</button>`).join('')}</div>`;
}

// BMI, read against the cut-offs for Asian adults (WHO 2004; India's 2008 consensus): lower than the general ones, since
// the same BMI carries more body fat and risk. Shown with its cut-offs named, and its band only on Profile.
const BMI_CUTS = 'Asian cut-offs';
const bmiLabel = bmi => `BMI ${r1(bmi)} (${BMI_CUTS})`;
function bmiNote(bmi) {
  const band = bmi >= 25 ? 'the obese band (25 and over)' : bmi >= 23 ? 'the overweight band (23 to 25)' : bmi >= 18.5 ? 'the healthy band (18.5 to 23)' : 'under 18.5, the underweight band';
  return `In ${band}. Your waist says more about risk than BMI does.`;
}

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('words.js');
