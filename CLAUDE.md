# Health: rules for agents

A personal fat-loss, training and recovery app for one person. Read `README.md` for the screens and
`CONTRIBUTING.md` for the full rules. The hooks in `.claude/settings.json` enforce the rules marked **(hook)**.

## How it is built

- **The web engine and page** are plain JavaScript with no build step, in the repo root. They run in Chrome and in a
  WebView inside the Android app.
- **The native app** is in `android/`. Compose draws every screen (`Shell.kt`). Its core
  (`android/app/src/main/java/app/health/core`) holds your data, does what each tap asks, saves, and works out what the
  screens show, with no page involved: the five tabs, adding food, the barcode, the weigh-in, the log, training and cardio,
  a day in detail, the timeline, the watch pages, the evidence sheets and the goal, training, profile and app settings.
- **Still the page's, in a hidden WebView**: the live strap and its lab, recordings and beat explorer, the data, sources,
  records and checks pages, every importer, Health Connect's sync, device sync, backups, and the words of the reminders and
  widgets. The core hands those over by name (`Phone.web`), and `native.js` gives the shell their figures. Say so
  wherever the app describes itself: never call a part native until it runs without the page.
- The core answers each tap as the web app does: `node test/record.js` records the web app step by step, and
  `CoreParityTest.kt` replays it. After changing a screen the core owns, change both and record again
  (`test/record-steps.js` holds the scripts; the recordings are gzipped in `android/app/src/test/resources/core`).
- **The Kotlin engine** is in `android/app/src/main/java/app/health/engine`. It is a port of the JS engine.
  It must give the web engine's exact
  figures: `TZ=UTC node test/parity.js` writes the fixtures and `ParityTest.kt` checks the Kotlin against them. After changing
  any engine file listed in `test/parity.js`, rewrite the fixtures in the same commit. `test/run.js` fails if they are
  stale. **(hook)**
- Kotlin tests run with `gradle -p android testReleaseUnitTest --offline` (there is no `./gradlew`).
  `-Pshots` renders Compose screens to PNGs. CI runs the Kotlin tests on every push.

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
node test/run.js        # engine, stamp, dead code and parity fixtures (~30 s)
node test/contradict.js # 300+ generated days, no two verdicts disagree (~5 s)
node test/fit.js        # layout at every size
BUDGET=1 node test/profile.js # speed budget
node test/css.js        # styles.css
node test/browser.js    # screens in a real browser (Playwright): run after UI changes
node test/robust.js     # impossible data, in a browser
node test/copy.js       # word budget, in a browser
```

CI (`.github/workflows/android.yml`) runs all of them and the Kotlin tests, then builds and signs the APK. On the
default branch (`claude/friendly-gates-pmjrxy`) it publishes a release, which the app picks up by itself. Never touch `android/release.p12` or the signing steps.
