# CLOUDREAD — guidelines for coding agents

CLOUDREAD is an 85-second booth mini game for the browser. Plain HTML + JavaScript, Canvas 2D, no build step, no dependencies, no network calls.

## Layout
- `index.html` — game page. `leaderboard.html` — booth leaderboard page.
- `src/sim.js` — deterministic game simulation. Pure functions, no DOM.
- `src/game.js` — rendering, input, screens (title, play, results, name entry).
- `src/board.js` — local leaderboard storage.
- `test/` — Node tests, no framework.

## Rules
- Run `npm test` before and after every change. All tests must pass.
- Do not change `src/sim.js` balance numbers unless the task says so; if you do, state the before/after numbers.
- Canvas 2D primitives only. No external assets, fonts, CDNs, images or audio files.
- No third-party trademarks, team names, player names or logos in code, text or art.
- No `alert`, `confirm` or `prompt`.
- Keep changes small: one task, one commit. Add or update a test when the task has testable behaviour.
- Keyboard, mouse and touch must all keep working; the booth runs on a touch screen.

## Done means
- `npm test` passes.
- The change is described in the commit message: what changed, why, how it was verified.
