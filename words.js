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
  go: ['Train as planned', 'Nothing in your recovery data argues against it.'],
  care: ['Train, but listen to your body', 'One signal is off. Keep the plan, skip anything extra.'],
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

// Synonyms that must not come back. Matched case-insensitively against every app file by the test.
const BANNED = ['normal range', 'your normal', 'your range', 'your own normal', 'your own range', 'well recovered', 'do not add up'];

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('words.js');
