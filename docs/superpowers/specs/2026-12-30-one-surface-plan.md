# Health: the "one surface" plan

Status: a proposal, waiting for the owner's yes. Nothing here is built. Start the new chat from this file.

## What the owner asked for

- Updates must install over the real app. Never send a second "Health test" app again.
- 3.395 does not feel fluid. What is missing is **continuity**: things should turn into each other, not be replaced.
- The bar is Oto Music, Telegram, "Claude duet", Google Pay and Wavelength: apps that feel finished.
- Rethink the existing design instead of repeating it: taps, glides, transitions, motion graphics.
- Say less, group better, save space by combining things. A quick glance must be useful by itself, and the
  expanded version must hold everything.
- One very consistent way of organising, one workflow, one set of buttons.
- Spend tokens on visible improvement.

Still true from before: keep the liquid rings and the tilt, keep every feature and every figure, never delete or
expose health data, never touch `android/release.p12` or the signing steps, plain English, no subagents.

## Why 3.395 still feels unfinished

Read from the code and from pictures of each screen. Not measured on a phone.

1. **There are five ways for something to open.** A page slides from the right, a sheet rises, a card grows, the
   Add screen covers everything, and older screens appear from the web page inside the app. Each has its own top,
   its own close button and its own feel. This is the largest cause.
2. **The old web screens are still there.** Cardio, the strap, recordings, beat-to-beat detail, Long run, Sources,
   Backup and Data checks. Going into one leaves the app's own drawing, so nothing can carry across.
3. **Almost nothing travels.** Only a small graph (into its story) and a ring (into the folded top) move from one
   place to another. Every other tap swaps one screen for another.
4. **Too many sizes.** 29 text sizes, more than 10 corner sizes and about 20 different gaps. The eye reads that as
   unfinished even when each screen is tidy.
5. **Too many motions.** 13 named springs. Neighbouring things move at different speeds, so they look unrelated.
6. **The same fact is shown again and again.** Protein appears five times on Food (figure, blocks, sentence, by
   meal, 14 days). Weight is on Today, two parts of Insights, and You. Calories burned is on Food, Insights, You
   and Today. HRV is in two places on Heart and again on Today.
7. **Every card weighs the same.** White boxes of similar size, one after another, so nothing says "look here".

## The idea: one surface

**Every topic is one object with three sizes. It never gets replaced; it only grows and shrinks.**

| Size | What it shows | Where |
|---|---|---|
| Glance | one figure, one shape, at most 3 words | a tile |
| Card | the figure, its graph, one sentence, one action | the tile, grown in place |
| Full | everything: graph with ranges, history, why, settings for it | the card, grown to the screen |

Tap grows it one size, pull down or Back shrinks it one size. The figure, the shape and the colour are the *same
drawn thing* all the way, so your eye never loses them. This is the mini-player idea from music apps, used for
every topic.

That replaces four of the five ways of opening. The fifth, a small sheet, stays for one purpose only: entering
something (food, weight, waist).

### The live bar

A slim bar sits above the tabs on every screen, like a music app's mini player. It always holds the one thing that
matters now: morning check due, lunch not logged, strap recording with a live pulse, or "All done". Tap it and it
grows into that task; swipe it aside to skip. It replaces the "Next" card on Today and the "Due" card on Food, so
both screens gain that space.

    +------------------------------------+
    |  Good afternoon              (o)   |
    |                                    |
    |        big liquid ring: 51         |   one hero, not three equal rings
    |     Go steady · slept a little less|
    |                                    |
    |  [Food 660 left ] [Sleep 6:06    ] |   glance tiles, two across
    |  [Weight 93.9   ] [Move 1,201    ] |
    |                                    |
    |  This week  o o o o . . .          |
    +------------------------------------+
    |  ~ Log dinner               [ + ]  |   the live bar
    |   Today    Food    Heart  Insights |
    +------------------------------------+

## What goes where

Rule: **a fact has one home.** Anywhere else it is only a glance tile that grows into that home.

| Tab | The question it answers | Hero | Tiles below | Moves or merges |
|---|---|---|---|---|
| Today | How am I, and what now? | Recovery ring with one sentence | Food, Sleep, Weight, Move, then the week | Next goes to the live bar. The four meal boxes go inside the Food tile. "From your data" becomes one line under the hero. |
| Food | What can I still eat? | Calories ring with protein as its outer ring | Four meals as one timeline list, not four cards | Protein figure, blocks, sentence and by-meal bars become **one** protein object. "Where it went" and "14 days" live in its full size. |
| Heart | Is my body recovering? | Recovery ring with the four signals around it | Sleep, HRV, Resting rate, Cardio, Strap | Each signal row *is* the tile for its topic, so the two separate trend cards go. |
| Insights | What should I change? | The one change worth making | Do more, Cut down, Keep, then Body, Long run, Tests | The six weekly figures become a single week strip. Data checks only shows here when something is wrong. |
| You | My plan and the app | Face and plan in one line | Targets, Plan, Data, App: four groups, not 18 boxes | Settings are rows that open in place. |

Nothing is removed. Before building each screen, list every item on it today and tick where it went.

## Words

- Tile: figure plus at most 3 words. Card: one sentence, at most 14 words. The rest belongs to Full.
- Verdict first, reason second, detail on tap.
- Every figure keeps its Why link, in the same corner of Full on every topic (a rule of this repository).
- The same word for the same thing everywhere.

## One set of parts

| Part | Allowed values |
|---|---|
| Text | 5 sizes: 40 hero, 24 title, 17 figure, 14 body, 12 label |
| Corners | 3: 28 surface, 18 tile, full round for buttons |
| Gaps | 4, 8, 16, 24 |
| Colour | one per topic, on the figure and its shape only; surfaces stay neutral |
| Buttons | one filled button per screen (in the live bar or at the bottom of Full); quiet pill for the second choice; round for icons. All at least 48 high |
| Close | always pull down, Back, or the same round button at the top left |
| Hold | always a peek with the same three choices: Open, Why, Edit |

A test fails the build if a screen uses a size that is not in this table, so it cannot drift again.

## Motion

Three springs replace thirteen:

| Name | Used for | Damping / stiffness |
|---|---|---|
| Touch | anything under a finger, presses, the tab pill | 0.75 / 800 |
| Travel | an object growing, shrinking or moving | 0.88 / 380 |
| Settle | liquid, rings filling, lines morphing | 0.70 / 120 |

Fades are only for text that has no counterpart, 90 ms out and 150 ms in. These are starting values, to be tuned on
the owner's phone.

Rules that make it continuous:

1. **Nothing appears from nowhere.** Everything that enters comes out of what was touched, or follows the finger.
2. **The figure, shape and title travel.** They move and resize; they never fade out and back in.
3. **A finger can catch anything mid-way** and turn it round, at the speed it was let go.
4. **Back follows the finger** and shrinks the object toward its tile (Android's predictive back).
5. **What is behind responds**: it sinks a little and its neighbours make room as a tile grows.
6. **Content waits.** The object travels first; graphs and lists inside finish as it lands, never before.
7. **No repeated entrances.** Coming back to a tab shows it as it was left.

Motion graphics, each with a job:

- The ring's liquid **pours** from one tab's ring into the next while swiping, changing colour on the way.
- Logging food **drops** into the calories ring, the level rises and the figure rolls to its new value.
- A tile's tiny line **unrolls** into the full graph; changing the range stretches the same line.
- The morning check's live pulse line **curls into** the recovery ring when it finishes.
- Figures roll digit by digit when they change, and only then.
- One matching vibration for grow, land, log and "limit reached". None for scrolling.

## What each named app contributes

From general knowledge of these apps, not from studying them running. Needs the owner's check.

- **Oto Music**: a small bar growing into a full screen with the same picture travelling.
- **Telegram**: everything can be caught and reversed by a finger; lists make room instead of jumping.
- **Google Pay**: one strong thing per screen, big round targets, a satisfying finish to a task.
- **Wavelength**: not certain which app is meant. "Claude duet": not found. Ask for a screenshot or link of each.

## Building it

Uses the existing app, data and calculations. The figures do not change.

- Move to a newer Compose version, for shared elements that take over a finger's speed (Compose 1.10 lists this).
  Check first that it builds with the current tools; if not, extend the growing-card code already in `Story.kt`.
- One component, `Topic(id, glance, card, full)`, replaces `StoryCard`, pushed pages and most sheets.
- Keep from 3.395: finger-following tabs, neighbour tabs ready early (`Core.beside`), folding tops, `Curve`,
  the shared tilt. Replace: 13 springs, the four page styles, the Next and Due cards.

| Step | What the owner gets on the phone | Done when |
|---|---|---|
| 1. The feel | Recovery on Today and Heart, all three sizes, live bar, new Back. One topic only, perfect | The owner says the *feel* is right. Nothing else starts before that |
| 2. Today and Food | Both rebuilt from the same part; food drop; protein combined | Every old item is ticked off; one thumb logs a meal in 3 taps or fewer |
| 3. Heart and Insights | Signals as tiles; line unrolling; week strip | Same checks |
| 4. The old web screens | Cardio, strap, recordings, Sources, Backup, Checks drawn by the app | No screen opens the web page any more |
| 5. You and finish | Settings, tablet, dark, large text, motion off, vibration | Size test passes on every screen |

Each step is one update. Step 4 is the largest and can be split.

### Judging smoothness honestly

Pictures cannot show fluidity, and this was the mistake with 3.395: it was judged from still pictures and tests. Each step
must include:

- a short film made from consecutive frames, checked for any object that vanishes, jumps or appears from nowhere;
- the owner's 20-second screen recording from the phone, looked at frame by frame before calling it done;
- the existing tests and the two checks (`node test/run.js`, `node test/contradict.js`).

### Sending an update (read this first)

GitHub signs every pushed branch with the permanent key, in about 4 minutes, even if the slower `checks` job
later fails. The version number goes up with each run.

1. Push the branch once, when a step is ready. Do not push small commits: each run uses the owner's minutes.
2. `gh api repos/yoyo196204-hub/health/actions/runs/<run>/artifacts`, download `health-apk`, take `health.apk` out.
3. Check the package is `app.health.personal`, the version is higher, and the certificate starts `7d9dfafd`.
4. Send that file. If GitHub cannot build, say so. Never send a "Health test" build instead.

### Keeping tokens down

- One topic and one step at a time; no rework of screens outside the step.
- Read this file and `Story.kt`, `Head.kt`, `Fluid.kt`, `Shell.kt` first; not the whole app.
- Settle look questions with one picture before writing code.

## Needed from the owner

1. Yes or changes to the live bar and the "one hero per tab" layout.
2. A screen recording of 3.395 showing what feels wrong, and one of an app that feels right.
3. Which apps "Wavelength" and "Claude duet" are.
