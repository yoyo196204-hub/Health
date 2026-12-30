# Health

A personal fat-loss, training and recovery app for one person, built on published evidence and on that person's own
data. Every number on screen has a "why" link to its reasoning and the studies behind it; those evidence sheets, not
this file, are where the app explains itself.

Everything is worked out on the phone from what is stored on it: the energy you actually burn (learned from your scale
and food log, with its 95% interval), one recovery number made of signals each read against your own usual, the
regularity of your sleep, and what moves what in your own day-to-day data. The more you log, the narrower the
intervals get. The calorie target follows that burn once it is reliable (14 complete days and a narrow interval), by at
most 150 kcal a week and with a note of why; You › Goal has the off switch. The step target starts at your own median and
grows an eighth a fortnight when you meet it, or stays where you fix it.

You lift in [openGym](https://github.com/DuarteSantos8/openGym); Health plans the training and reads it back. Amazfit
watch data comes through Health Connect, and a Polar H9 chest strap connects over Bluetooth for the morning HRV check,
cardio and the strap lab.

## The screens

- **Today**: a Next card with the one thing worth doing now (the morning check, the meal due, protein, a session, the
  weigh-in), then recovery, calories left and sleep as three rings, what is due, the meals, training, last night, and
  weight and steps. In the Android app the top of Today is Recovery instead, as one thing in three sizes: a glance; a tap
  grows it into a card with the signals behind it; another tap fills the screen and says what each one tells you. Pull
  down or go back to shrink it. What to do next sits in a slim bar above the tabs on every screen: tap to do it, push it
  aside to skip it for now, + to log anything. Slide the pill under the tabs and the screens move with it; every row of
  choices slides the same way.
  When protein is behind for the hour it names the gap and offers three Indian foods (paneer, dahi, eggs, soya, dal, whey,
  Amul high-protein packs, and what you log often), sized to close it at the next meal and one tap each; a skipped meal
  is never offered. A paired strap's morning check is offered first thing, with the days since the last.
- **Food**: the day's diary, the week as rings, and each meal one tap from adding (search, plates, barcode, quick kcal).
  A meal you usually have alike is one tap ("Your usual"), from at least four logged days.
  Swipe a logged food right to log it again (from a past day, for today) or left to remove it, each with Undo.
- **Heart**: recovery and its four signals, sleep, and cardio with the strap.
- **The day as a timeline** (the wave icon at the top of Today and Food, or Timeline on a night's sheet): one day on one
  axis of real time, from waking to sleep: meals as dots sized by their kcal (the protein share inside; hollow when the
  time was not logged), sessions as blocks, heart rate as a line, steps an hour as bars, and the nights either side. A
  finger along it moves a cursor that is drawn onto each event with a detent, and the readout says what was so then;
  two fingers (or a double tap, or the zoom button) open a 2-hour window. The header band, the arrows and Page Up/Down
  turn the days. One sentence says what the day shows (the longest stretch without protein, or the stillest hours),
  against your own usual and how sure, only when there is something to see. A day the clocks change is 23 or 25 hours.
- **Insights**: the last four weeks as Do more / Cut down / Keep, the burn learned from your data, the body trend, the
  long game against the cohort studies, and the links that hold in your own data. **Tests** tries one change (protein at
  breakfast, last caffeine by 2 pm, a step target, bed 30 minutes earlier, dinner by 8 pm) for 14, 21 or 28 days and
  reads one outcome (resting heart rate, HRV, sleep, the weight trend or steps) against your own 28 days before it:
  too little data, no clear change, or a likely change with its size and 95% interval, and never a verdict before the
  last day. Each day shows as a dot, kept or not.
- **The weekly review**: from Sunday evening, Today's week card has Review: one short sheet of what moved, what was
  logged and missed (a dot a day), one thing to keep and one to change. Done saves it as seen; Insights › Week keeps it.
- **How sure**: every derived figure (the burn, the targets, the weight trend, the day's verdict, a test's result) says
  in words what stands behind it and how sure it is ("30 complete days · sure"), worked out once in `facts.js`.
- **You**: targets, goal, training, data sources, data checks, backup, reminders and the evidence library.

Things that move, each with a plain button or key that does the same (and each off under You › Feel's motion setting): the
weigh-in is a wheel you spin, opening at your last reading (a soft tick every 0.1 kg, a firmer one each kilo; tap the number
to type it instead, and nothing implausible is kept); the kcal ring on Today holds water that stays level as the phone tilts,
sloshes when it is flicked, parts under a finger drawn through it (then a tap drops a drop), and pours in as you log, with
protein as a denser layer at its bottom (a plain tap still opens Food); pinch a logged food and its portion snaps to ½, 1, 1½ or 2 with the kcal and protein changing under
your fingers; protein on Food is stacked as blocks of ten grams that drop in, with the target as a line that glows the first
time you cross it each day; a Due card you finish squashes once with the done haptic; and the strap's morning check has a
breathing orb that beats with your heart (the breathing guide in it is off unless you turn it on). Confetti is kept for the
first protein target of a week and a weekly goal kept; ordinary logs never get it.

Hold + (on any tab) for the three foods you log most at the meal due: slide onto one and let go, or tap one. Tap the
tab you are on to go back to its top, and on Food, back to today.

Each kind of swipe has its own place (`zones.js`). Slide a finger along the tab bar to scrub between tabs. Swipe the
title band at the top of a tab to turn the page: the next tab lies beside it and follows the finger exactly (on Food
the band turns the days; on You or a setting it goes back). A sideways swipe anywhere else moves only the row under
the finger. Hold a night or a workout to peek at its detail, slide up to keep it open. Pull down at the top to sync.
The screen's edges are left to the phone's back gesture. You › Feel lists every gesture with the tap or key that does
the same; shake to undo is there too, off unless turned on.

On a tablet, a phone on its side, or any window 900 px or wider, the tabs and the log button move into a rail down the
left edge and each tab's cards are laid out in balanced columns (size.js): two on a phone on its side and the Pad
upright, three on the Pad in landscape, where Today opens with a summary zone (what is next, last week, the rings) two
columns wide. The phone's font size is followed up to 1.3×, the size every screen is tested at. Food
shows the day's diary and adding side by side, so logging needs no page of its own. In landscape, a night, an entry,
a data check's record, an evidence page or a strap recording opens in a panel down the right edge, beside the list it
came from; back, Escape or a swipe to the right closes it. Where cards sit in columns there is no whole-page swipe:
the rail is the way between tabs, and a finger slid down it scrubs them. With a keyboard: 1–4 the tabs, ← and → turn
the page, N the log sheet, / food search, Escape closes.

## Install and update

Every version is built on GitHub and signed with the app's one permanent key, so each new version installs over the
last and keeps everything in it. No computer is needed.

- **Install or update**: open the [latest release](https://github.com/yoyo196204-hub/Health/releases/latest) on the
  phone, tap `health.apk`, then Install or Update.
- **Only install from the Releases page.** A build made anywhere else is named "Health test", has its own ID and
  installs separately; it cannot replace or touch the real app.
- **In Chrome** (`index.html` on GitHub Pages): the same screens, with the H9 over Web Bluetooth and watch data from
  an export file. You › Data sources › "Move my data to the app" hands everything to the Android app in one step.
- **Moving from version 2** (one time only): version 3 is a separate app. In the old app, You › Backup › Export; in the
  new one, Today › Import a backup, check your history, then uninstall the old app.

### Updates without opening GitHub

The Android app checks this repository's newest release itself: once a day when you open it (You › Updates › **Daily
check** turns that off) and whenever you tap **Check now**. When a newer `health.apk` is there it downloads it, and
Today shows **Update ready** with what changed. It can also install one that is already on the phone: You › Updates ›
**Choose folder** (pick Download), and from then on a newer `health.apk` there or in the sync folder is offered too.

Either way, the app only offers a file that is Health, newer than the running version, and signed with the permanent
key (SHA-256 `7d9dfafd…682c6650`); it installs it through Android's own installer, with progress, and Android asks once
for permission to install from Health. The check uses https only, talks only to `api.github.com`, `github.com` and
GitHub's two download hosts (redirects included), and sends nothing but the request itself.

Another way to get each new `health.apk` onto the phone is
[Obtainium](https://github.com/ImranR98/Obtainium) (free, open source; from its GitHub releases or F-Droid). Add the app
with the URL `https://github.com/yoyo196204-hub/Health`; Obtainium watches the Releases page, notifies you of each new
version and can install it directly. If you prefer to let Health install it, set Obtainium to only download the APK
(into Download) and Health picks it up the next time it opens.

In the Android app, reminders (morning check, weekly waist, evening food log) arrive only while the thing is undone; a
home-screen widget shows the three rings; long-pressing the icon gives Log food, Weigh in and Morning check.

## Privacy

- The Android app uses the internet for one thing only: asking GitHub for a newer version of itself (see Updates). Nothing
  you log, and nothing from the watch or strap, is sent. The screens inside the app are served from the app itself and
  cannot reach the internet at all.
- In Chrome, everything stays in that browser on that device. Nothing is sent anywhere.
- Barcode and food lookups use lists bundled with the app; nothing is fetched.

## Your data

- **Android app**: plain files in the app's private storage (`Vault.kt`), limited only by free space. Only uninstalling
  or **Clear storage** removes them. Each save is written, forced to disk, read back and swapped in, so a crash keeps
  the last whole copy.
- **Restore points**: the end of each of the last 14 days and the start of each month for two years, plus a copy before
  any large removal. Restore from You › Backup and data, with undo.
- **Daily backup**: a copy in a folder you choose survives uninstalling and a new phone. Export and import a file at any
  time.
- **Browser**: localStorage and IndexedDB both hold it; export a backup now and then.
- **Checked on open**: every copy is checked before it is used. A damaged one is repaired from the newest good restore
  point, with a one-line notice and Undo (`safe.js`).
- **Checked backups**: each backup and export is read back and compared by checksum before it counts. Storage health
  (You › Backup and data) shows the last save, last checked backup, size, restore points and sync; Today shows a dot
  when a backup is over 3 days old or something failed.
- Removing old data, erasing and importing all keep a copy first and offer Undo; removals need a press and hold.
- You › All your data lists every record: tap to change it, swipe left to delete it. What you delete stays deleted when
  the watch syncs again, and a typed value always wins over the watch.
- You › Data checks runs fixed rules over the last 90 days and lists anything that does not add up, one tap from where
  to fix it.

## Data sources

- **Health Connect** (Android app): steps, distance, energy, sleep with stages, heart rate, resting heart rate, HRV,
  weight, body fat, workouts, blood oxygen, breathing rate, VO2max, skin temperature in sleep and more. Read when the app
  opens, every five minutes while open, on pull to refresh, and (where allowed) about once an hour in the background.
  After each sync it reads 90 more days back until Health Connect has nothing older.
- **History files** (You › Data sources › History files), read on the phone:
  - **Gadgetbridge**: Data management › Export zip, or Export Data for the database alone. Every minute it kept.
  - **Zepp**: Profile › Settings › Account › Export data. Pick the emailed zip as it is and type its password.
  - **Health Connect backup**: Health Connect's settings › Export. Every app's records, as far back as it has them.

  Files are recognised by their contents, previewed before import, and never overwrite what you typed.
- **Polar H9**: connects over the phone's Bluetooth and is remembered. Morning check, cardio with zones and α1, the
  stand-up test, resonance finder, spot checks and Live sessions. Others can wear the strap under their own name; their
  readings stay apart from yours.
- **openGym**: You › Training makes `Health plan for openGym.json` (your programme, loads, rest times, backup exercises,
  warm-ups and an 8-week block); import it in openGym. Sets come back through openGym's backup folder and Health Connect.
- **Your other device** (Android app): a phone and a tablet share one diary. Pick one folder on each (You › Data
  sources › Your other device) and keep it the same on both with a folder-sync app such as Syncthing, which stays on
  your own Wi-Fi. Each device writes only its own file, `Health sync - <device>.json`, and reads the other's when the
  app opens, every two minutes while open, on pull to refresh, and 20 s after a change. The merge is record by record:
  a change made on one device wins, food logged on both is kept, an edit beats a deletion, and the first meeting
  deletes nothing and lets the device with more history win. Each merge can be undone from its toast.
  Each device also keeps a small `Health status - <device>.json`: when the app was last on screen there, and which of
  today's reminders are done. A reminder shows only on the device used last, and one done on either device is cleared
  on the other. Every 15 minutes while the app is closed (battery not low) the app checks the folder, keeps its status
  current and reads a changed file ahead; the merge itself waits for the next open. Today shows when it last synced,
  in red when the folder cannot be read or the other device has not been heard from for two days.
- **Reminders** (Android app): type today's weight straight into the weigh-in reminder, or log yesterday's breakfast
  again from the food-log reminder, without opening the app. The answer waits in the app's private storage and is
  taken in once on the next open. A morning check that finishes with the screen off ends in one notification with the
  day's verdict.
- **Usage log** (You › Usage): how the app is used, kept on the phone. At least once a day it is also written as
  `Health usage - <device>.md` into the sync folder (so a folder-sync app can carry it to Google Drive, where Claude can
  read it), or, with no folder, into the app's own storage; Export file saves it anywhere. The app sends nothing itself.
- **Restore points**: before each sync, import, restore or clean-up a copy is kept; You › Backup and data › Restore
  lists them (8 in the app, of which at most 4 from syncs; 3 in a browser), and undoing one wipes none of the others.
- **Sync safety**: each sync file carries its device's save counter and a checksum. A file caught mid-write is read again
  later; an older copy put back by a folder-sync app is skipped; two edits in the same moment settle the same way on both.
- **Halftone**: You › Backup and data › Bring in Halftone adds a Halftone backup's sessions, shoulder reports,
  bodyweight and cardio.

## Build and test

Plain JavaScript, no build step. `index.html` loads the scripts in order; `view-*.js` holds one screen each, `data.js`
the foods and the evidence library (`EVID`), `words.js` the wording shared between screens, and `app.js` state, routing
and rendering. The Android project in `android/` copies the web files from the repository root into the app, so there
is one copy of the code.

```
node test/run.js        # engine tests, no browser needed
node test/browser.js    # the screens in a real browser (needs Playwright)
node test/copy.js       # the word budget: at most 6 words a heading and 25 a card body
node test/fit.js        # every screen at 320–1,413 px, text at 1.3×, phone on its side, Pad both ways: nothing cut off or left empty
node test/shots.js DIR [screen …]   # screenshots at 412 × 915 (W=360 for a narrower phone, TIME=07:30 for a time of day)
node test/profile.js    # every screen and gesture on a year of data, CPU slowed 4×, at phone and tablet size
```

After changing any web file, run `node test/stamp.js`: it stamps every file in `index.html` and `sw.js` with a version,
so a phone never mixes a new page with old files. The tests fail if the stamp is out of date.

GitHub Actions (`.github/workflows/android.yml`) runs the tests and builds the APK on every push. On the default branch
it is signed with `android/release.p12`, checked against the permanent certificate (SHA-256 `7d9dfafd…682c6650`) and
published as a release. The key's password lives only in the repository secret `HEALTH_KEYSTORE_PASSWORD`; without it
a build is signed with a throwaway key and becomes "Health test". The release notes in the app come from commit
subjects; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

- The typeface is [Inter](https://github.com/rsms/inter) by Rasmus Andersson, SIL Open Font License 1.1
  (`licenses/Inter-OFL.txt`), bundled so the app never fetches anything.
- `opengym-ids.js` lists exercise numbers from [openGym](https://github.com/DuarteSantos8/openGym)'s catalogue, with
  names and muscles from ExerciseDB v1 by AscendAPI via
  [hasaneyldrm/exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset) (MIT; the notice is in the file).
  No openGym code, descriptions, pictures or animations are copied into Health.
- Packaged foods in `products.js`: [Open Food Facts](https://world.openfoodfacts.org), Open Database License
  (`licenses/OpenFoodFacts-ODbL.txt`).
- Indian recipes in `indb.js`: [INDB](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-) (Vijayakumar,
  Jaacks et al., 2024; `licenses/INDB.txt`), computed from IFCT 2017.
- Raw staples: IFCT 2017 (ICMR-NIN) values via
  [@ifct2017/compositions](https://www.npmjs.com/package/@ifct2017/compositions) (MIT).
- Whole foods in `whole.js`: [OpenNutrition](https://www.opennutrition.app), Open Database License
  (`licenses/OpenNutrition-ODbL.txt`), only foods traced to a national food table.
- Muscle map outlines in `body-data.js`: react-body-highlighter (MIT).
