# Fluid motion, less scrolling

Approved by the owner from an interactive sketch, 30 Dec 2026. The app is improved, not redesigned: every figure, link
and setting stays, and all five parts keep still when Motion is off.

## What changes

1. **One liquid.** Each ring has its own character: recovery beats at the resting rate, food fizzes, sleep drifts like a
   tide. One sensor reading and one clock serve them all, and swiping between tabs makes them slosh.
2. **Cards that open.** The long Heart and Insights cards are short: a figure and a small graph. A tap grows the card,
   and its graph, into the whole story; a pull down or Back shrinks it.
3. **Tops that shrink.** The title and its buttons fold as the screen scrolls, the ring flies up to become a small one
   beside its figure, and the switches (Recovery, Sleep, Cardio) stay in reach. Settings and the watch fold too.
4. **Playful graphs.** Curves are smooth but never pass a value that was not measured (monotone cubic), "your usual" is a
   soft band, a droplet with its figure follows the finger, and one measure melts into another.
5. **Tabs follow the finger**, and the pill in the bar follows the tabs.

## Speeds

Every movement uses a spring named in `Springs` (Look.kt). None is written where it is used.

## Approaches

- *Compose's own pager and springs, in the existing screens* (chosen): no new libraries, and nested gestures (chart
  reading, the food rows, the findings deck, the day band) keep first claim on a finger.
- *Shared-element transitions from the animation library*: still experimental in this Compose version, and they cannot
  follow a finger closing the card.
- *A new set of screens beside the old*: two of everything to keep right.

## Not done here

Nothing in the data, the engine, the page or the signing changes.
