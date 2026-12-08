# Contributing

## Commit messages

The subjects of the commits since the last release become the app's "What's new" (You › Updates), so they are written
for the person using the app.

- **Subject: at most 72 characters, imperative mood**, no full stop: `Add a Next card to Today`, not
  `Added a card that picks the next thing…`.
- Say what changed for the user, not how the code changed.
- Explain the why in the body, after a blank line. The body never reaches the app.
- To word the release note differently from the subject, add a `Notes:` trailer at the end of the body, one per line:

  ```
  Add a Next card to Today

  nextAction() picks from a fixed order: morning check, meal due, protein, session, weigh-in.

  Notes: Today now opens with the one thing worth doing next
  ```

  Trailers must sit in the message's last paragraph (with any `Co-Authored-By` lines), with no blank line between.
  The build uses the trailer when present; otherwise it uses the subject, and leaves out any subject over 90 characters.

## On-screen words

`test/copy.js` holds every card to a heading of 6 words and a body of 25. Lead with the figure, then what it means, then one
action. Longer explanations go in the card's evidence sheet (`EVID` in `data.js`, opened by its "Why" or "How" link).
Shared wording lives in `words.js`.

## Tests

```
node test/run.js        # engine
node test/browser.js    # screens, in a real browser (Playwright)
node test/copy.js       # word budget; UPDATE=1 rewrites test/copy-baseline.json, only ever to tighten it
node test/contradict.js # no two verdicts or pieces of advice disagree, over 300 generated days
node test/css.js        # no stray line that makes a browser drop a block of styles.css
```
