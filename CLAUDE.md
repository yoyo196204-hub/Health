# Health: rules for agents

A personal fat-loss, training and recovery app for one person. It is plain JavaScript with no build step, runs in
Chrome and inside the Android app, and works everything out on the phone. Read `README.md` for the screens and
`CONTRIBUTING.md` for the full rules. The hooks in `.claude/settings.json` enforce the rules marked **(hook)**.

## Every change

- **Evidence first.** Every number on screen has a "Why" or "How" link to an evidence sheet (`EVID` in `data.js`).
  A new number gets its sheet, with the reasoning and the studies behind it. Never invent a citation. If you cannot
  find a study, say so in the sheet.
- **Read against the person's own data.** Thresholds compare a signal with the person's own usual, not with a
  population norm, unless the sheet says why.
- **Hold back what is impossible.** Values that cannot be true are held back, not believed (`sane.js`; tested by
  `test/robust.js`). A fresh install claims nothing from data it does not have.
- **No contradictions.** No two verdicts or pieces of advice may disagree on the same day. **(hook: `test/contradict.js`
  runs before every commit)**
- **No dead code.** Every top-level function must be used somewhere. A function only tests use needs a reason in
  `PINNED` in `test/dead.js`. **(hook: part of `test/run.js`)**
- **Restamp after changing app files.** Run `node test/stamp.js` after editing any script or stylesheet that
  `index.html` loads. Otherwise `test/run.js` fails. **(hook)**
- **Keep the CSS valid.** **(hook: `test/css.js` runs whenever `styles.css` is edited)**
- **Check the syntax.** **(hook: `node --check` runs on every edited `.js` file)**

## On-screen words

- A card has a heading of at most 6 words and a body of at most 25. Lead with the figure, then what it means, then
  one action. Longer explanations go in the evidence sheet.
- Shared wording lives in `words.js`.
- `test/copy.js` checks the budget in a browser. `UPDATE=1` may only tighten `test/copy-baseline.json`, never
  loosen it.
- Use plain words for one person, not jargon. Use "you", not "the user".

## Commits

The subjects become the app's "What's new", so they are written for the person using the app.

- **The subject is at most 72 characters, in the imperative mood, with no full stop.** Say what changed for the
  user, not how the code changed. **(hook)**
- Explain the why in the body. To word the release note differently, add a `Notes:` trailer in the last paragraph.
- **Tests run before every commit: `node test/run.js` and `node test/contradict.js`.** A failure blocks the
  commit. Fix the cause. Never skip, weaken or delete a test to get past it. **(hook)**

## Tests

```
node test/run.js        # engine, stamp and dead code (~14 s)
node test/contradict.js # 300+ generated days, no two verdicts disagree (~5 s)
node test/css.js        # styles.css
node test/browser.js    # screens in a real browser (Playwright): run after UI changes
node test/robust.js     # impossible data, in a browser
node test/copy.js       # word budget, in a browser
```

CI (`.github/workflows/android.yml`) runs all of them, then builds and signs the APK. On the default branch it
publishes a release. Never touch `android/release.p12` or the signing steps.
