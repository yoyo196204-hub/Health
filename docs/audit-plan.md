# Health — audit and repair plan (8 Dec 2026)

Everything below was checked against the code at `3db475a` and against the app running on six weeks of seeded data
at phone size (412 × 915). The engine tests pass (124 of 124). With the CPU slowed 4×, the first screen draws in about
0.7 s, and moving between tabs causes no long tasks. Tap targets are big enough, no button is missing a name, and the
Android side is locked down (no INTERNET permission, an asset loader, file access off). **The engineering is sound.
The trouble is in what the app tells the user, and in how much of it there is.**

---

## Part 1: What is wrong

### A. Numbers that disagree with each other (most serious: the user loses trust)

| # | Where | What the user sees | Why it happens |
|---|---|---|---|
| A1 | You › Numbers vs Food and Insights | **"Burn, 100% you: 2,051 kcal"** on You; **"You burn 1,960 ±239"** on Food and Insights. The note under the You tile says "Measured burn 1,960" right below the 2,051. | `liveTargets()` (`model.js:119–120`) clamps the measured burn to ≥ 75% of the formula. The label still says "100% you", so it claims a figure that isn't the user's own. The calorie target comes from 2,051, not from the 1,960 shown everywhere else. |
| A2 | Today, Heart › Recovery | **"86% Recovered"** with three of four signals missing (no resting HR, no sleep, no breathing). | `recoveryScore()` (`insights.js:256`) maps "nothing bad found" to the green band, which starts at 67. One signal with a z-score near zero lands at about 85. The "%" sign makes a banded z-score look like a measurement. |
| A3 | Today vs Insights | Today: **"Train as planned"**. Insights › Last 4 weeks: **"Cut down: Strength volume, 162 min a week · cohort benefit fades past 140."** | `view-review.js:124` applies an all-cause-mortality cohort curve to someone running the app's own 3-day lifting block. The app tells the user to follow its plan, then grades them down for following it. |
| A4 | Strap vs Heart vs Today | One reading gets three names: **"Well recovered"** (strap), **"Recovered"** (Today), **"Train as planned"** (Heart). The range is "your usual" in one place and "normal range" in another. | Three verdict vocabularies (`strap-read.js:44`, `insights.js:285`, `model.js`). In the code: "your usual" ×28, "your normal" ×21, "normal range" ×20, "your range" ×10, "your own normal" ×4. |
| A5 | You vs Insights | Data checks: **"1 off"** on the You tile, **"1 do not add up"** on Insights. | Each screen words the same count its own way. |
| A6 | Insights › Eating | **"±0 kcal day to day"**, **"0/18 within 10%"**, **"difference ±0 kcal, interval 0 to 0"**. | When the data has no variance, the statistics run anyway and print empty results as if they were findings. |

### B. Broken or empty interface

- **B1.** You › Backup and data: the **Restore** card is an empty box with only a heading whenever there is no undo copy, no
  restore points (browser) and no deleted recordings (`view-me.js:245`).
- **B2.** The same page: the **"Clean up"** chip jumps to *What is stored*, not to *Remove old data*. The five chips point at
  `dsec0–4`, and *Remove old data* and *Start again* have no id (`view-me.js:241–251`).
- **B3.** The jump chips wrap onto two lines at phone width ("Clean up" sits alone).
- **B4.** Today › "Yesterday had…": the **"Ill"** chip is a single orphan word on its own row. "Yesterday had… Ill" doesn't read
  as a sentence.
- **B5.** Insights › Links: a whole tab that, after 29 morning checks, says only "nothing holds yet". It is two cards of
  "not clear" and takes a top-level tab slot.
- **B6.** You › "BMI, Indian 27.4 **obese**" sits as a bold label in the user's own number grid. The cut-off is clinically
  right but the label is harsh, and it sits beside the goal tiles with no context.

### C. AI slop: the pattern, measured

1. **Too much copy.** The screens hold **841 on-screen sentences of 8 or more words**, and the longest is 66 words
   (`view-checks.js`). Several cards on the Data page each open with a paragraph of 35–50 words. Most screens explain more
   than they show.
2. **The same thing explained many times.** The "how / why / how it is read / read with care / why it matters / how the
   number is made" links (58 call sites) often repeat what the card already says.
3. **Commit messages are written as essays**: the median subject is 82 characters, and the longest is 244. They go straight
   into the in-app release notes (`android.yml`), so users read the developer's narration as "What's new".
4. **The README is 9,370 words**, mostly feature prose that copies the in-app copy and drifts away from it.
5. **Dead code**: `devicesSection`, `labRate`, `musclesGlyph`, `recRefEntry` and `updateLine` are defined and never called.
   `cleanRR`, `dayCells`, `rollingRmssd` and `rrStats` are used only by tests.
6. **Huge one-line templates**: lines run up to 1,731 characters (`data.js`), 1,075 (`view-strap.js`) and 781
   (`view-today.js`). Whole screens are nested ternaries inside template strings (`app.js:106` is one 600-character line
   of `?:`). They can't be reviewed, diffed or tested piece by piece.
7. **Every name is global**: about 45 scripts load in order into one global scope, with 30–76 top-level names each (`store.js` 76,
   `h9.js` 75). The order of `index.html` holds the whole dependency graph, and the same list is copied by hand into `sw.js`.
8. **`styles.css` is 151 KB** (1,764 lines). No one has measured how much of it is unused.
9. **Errors swallowed silently** in 28 places (`catch {}` / `.catch(() => {})`), the most in `h9.js` (6) and `store.js` (5). *Done in Wave 4 (data safety): each now goes to the error log with where it happened; the ones that touch your data are
   marked and counted in Storage health. The few left quiet (sound, vibration, wake lock, share sheet) are expected and commented.*

### D. Product weaknesses (things that should be better)

- **D1. The score hides its own confidence.** The user can't tell "86 from four signals" from "86 from one".
- **D2. The app explains, but it doesn't decide.** Today shows 8 cards, all the same size. Nothing says *the one thing
  to do now*.
- **D3. Empty states never say what to do.** "No night synced" and "none today yet" give no step to fix them.
- **D4. Insights grades the user without a timeline.** "Do more / Cut down" don't say what changed since last week.

---

## Part 2: The plan

Work in waves. Each wave is one PR, has its own tests, and can ship by itself. Waves 1–2 fix what users see; waves 3–5
make sure it can't come back.

### Wave 1: Make every number agree (A1–A6), about 1 day

*Done (Batch 1, Dec 2026): `facts.js` holds one function per shared figure (burn, burn used for the target, kcal and protein
targets, recovery, verdict, HRV range, sleep, weight trend, data-check count), each returning `{ value, lo, hi, n, sources,
confidence, word }`. Screens print `fact(key)`, marked `data-fact`, and `test/browser.js` renders every screen and fails if
one figure prints two ways. Also from one real backup: the watch is named by the app that supplies sleep and heart rate,
steps far below the watch's own walks are caught and a better source used, confirmed outliers stay out of baselines,
weigh-ins are not bridged across gaps over 30 days, partial days stay out of the burn, and openGym can be switched off.*

The idea is **one source of truth for each figure**. Add `facts.js` with one function per figure the user sees
(`fact.burn()`, `fact.recovery()`, `fact.range()` …). Each returns `{ value, lo, hi, n, sources, confidence, word }`. Every
screen renders from it. A screen can no longer compute its own version.

1. **Burn (A1).** When the 25% clamp kicks in, the tile reads *"Burn used for target: 2,050 (your 1,960 held within 25% of the
   formula)"*, and the "% you" label is dropped. *Better still:* hold the clamp only for the first 3 weeks of calibration,
   then trust the model fully once `M.sd ≤ 150`. The clamp exists because early data is noisy, not because a measured
   number below the formula is wrong.
2. **Recovery (A2, D1).** No score with fewer than 2 of the 4 signals. Show the signal itself instead ("HRV 42 ms, in your
   range"). Drop the "%". Under the ring, add a **signal-coverage pip row (●●○○)** so the user sees what the number rests
   on at a glance.
3. **Strength volume (A3).** Remove the "cut down" rule for anyone on an app-prescribed programme, and turn it into a cap
   on the planner instead (no plan exceeds ~140 min/wk unless chosen). The plan and the grade then come from the same rule.
4. **One vocabulary (A4, A5).** Add `words.js` as a glossary: `RANGE = 'your usual'`, `VERDICT = { go: 'Ready', care: 'Go
   steady', easy: 'Take it easy' }`, `CHECKS_OFF = n => \`${n} off\``. Replace every literal. *Test:* a lint test fails the
   build if a banned synonym ("normal range", "your normal", "Well recovered") shows up in any `.js` file.
5. **Empty statistics (A6).** Every stat helper returns `null` when the variance is under its floor, and the view prints
   "too few different days to tell" instead of "±0".

### Wave 2: Fix the broken interface (B1–B6), about half a day

1. `sec()` in `ui.js` returns `''` when its body is only whitespace, so an empty card can't render anywhere (B1).
2. The jump chips come from the sections themselves (`sections.map(s => chip(s.title, s.id))`), so a chip can't point at the
   wrong card (B2). They scroll sideways instead of wrapping (B3).
3. Day tags become a sentence: **"Last night: Alcohol · Late caffeine · Felt ill · Stressed · None"**, with a fixed 2-row
   grid (B4).
4. **Links merges into Brief** as one line ("No link clear yet · 29 checks, need ~40"). It gets its own card only once
   something holds. Insights drops to three tabs (B5).
5. BMI shows as **"BMI 27.4 (Asian cut-offs)"** and moves into the Profile page. The grid keeps the figures the user acts on (B6).
6. *Regression test:* `test/browser.js` gets a check that **no `.card` is empty** on any screen and that **every jump chip
   lands on a card with its title**.

### Wave 3: Cut the copy by half (C1–C4, D2–D3), about 2 days

The idea is a **word budget as a test**, not a matter of taste.

1. Add a `test/copy.js` that renders every screen on seeded data and counts the visible words per card. Budget: a heading of
   ≤ 6 words, a body of ≤ 25 words, and anything longer behind the existing "how" link. The build fails over budget. A
   baseline file allows today's overruns, and each wave tightens it.
2. Rewrite pass, screen by screen, by one rule: **figure → what it means → one action**. The 66-word wrist-accuracy
   paragraph becomes "Wrist HR runs X bpm off at hard efforts. Pair one session with the strap to fix it." The rest moves
   into the evidence sheet.
3. **Today gets a "Next" slot (D2).** One card at the top picks the single most valuable action from a priority list that
   already exists across the app: morning check not done → protein behind → food not logged → session due → nothing. Every
   other card stays, made smaller.
4. **Every empty state carries a button (D3).** "No night synced" becomes **[Open Zepp, then pull to refresh]**, and "No
   morning check" becomes **[Start 3-min check]**.
5. **Release notes for people.** Commit subjects at most 72 characters, imperative mood. The workflow takes the release
   notes from a `notes:` trailer when present and otherwise drops subjects over 90 characters. Add a `CHANGELOG` voice
   guide.
6. Cut the README to about 1,500 words (install, privacy, data flow, build). Feature details already live in the app's
   evidence sheets.

### Wave 4: Code health (C5–C9), about 2–3 days, no change on screen

1. **Delete the dead code**: the 5 functions never called. Move the 4 used only by tests into `test/`, or keep them if a
   runtime caller is planned. Add `test/dead.js`, which fails on any top-level function referenced only once.
2. **Native ES modules without a bundler** (this keeps the no-build, open-from-GitHub-Pages model). Convert one leaf file
   at a time (`lib.js` → `hrv.js` → `analysis.js` …) to `export`/`import` and load it with `<script type="module">`.
   `sw.js` reads its precache list from a generated `manifest.json` written by `test/stamp.js`, which removes the
   hand-copied list. The asset loader serves modules fine in the WebView.
3. **Split the 600–1,700-character template lines.** Each screen becomes small render functions of under 120 columns.
   The router's view-picker ternary (`app.js:106`) becomes a lookup table `{ lab: vLab, rec: vRec, … }`.
4. **Errors go somewhere.** Swap each silent `catch {}` for `catch (e) { logError(e, 'h9:reconnect') }`, keeping the ones
   where failure is expected and documented. Data checks already has a place to show the error log.
5. **Measure the CSS**: run Playwright's coverage over every screen in both themes, delete the rules never used, and
   split the file by screen if it is still over about 80 KB.

### Wave 5: Go further, about 3–4 days, optional and high value

1. **A test that catches contradictions.** It reads every verdict and recommendation the app produces for a day (Today
   verdict, Insights grades, Brief focus, strap read) and fails if any two disagree (e.g. "train as planned" with
   "cut training"). It runs over 200 generated days (fresh user, ill week, travel week, binge weekend). This is the
   test that would have caught A3.
2. **Confidence drawn the same way everywhere.** Every figure with an interval shows it the same way: a thin bar under the
   number, wider when less sure. This replaces "±239 (95%)", "GOOD" pills and "Calibrating" with one visual language.
3. **"What changed" timeline on Insights (D4).** Each grade carries an arrow and last week's value ("Protein 66 g ↑ from
   58"), so the grades read as progress.
4. **Weekly 30-second review.** On Monday the app replaces Today's top card with three swipeable cards (what moved, what
   held, one focus). It reuses `week.js`, which already computes all of it.

---

## Order and checkpoints

| Wave | Fixes | Gate to merge |
|---|---|---|
| 1 | A1–A6, D1 | Engine tests + new glossary lint pass; Today/You/Insights show one burn and one verdict word |
| 2 | B1–B6 | Browser test: no empty cards, chips land correctly |
| 3 | C1–C4, D2–D3 | Copy budget test passes at baseline −30% |
| 4 | C5–C9 | Same screenshots pixel-for-pixel; dead-code test passes |
| 5 | D4 + extras | Contradiction test passes over 200 generated days |

Waves 1 and 2 are the ones worth doing first: they fix the things a user notices and trusts less because of. Waves 3–5
make sure the slop can't come back, because each fix is backed by a test.
