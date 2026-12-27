# CLOUDREAD

**Shoot what you cannot see.** A booth mini game: 9 clouds, about 85 seconds, one shot per target.

Scouts fly across the sky and vanish into a cloud bank. You read the flight line while it is still
visible, then shoot the spot where the scout *is* while it is hidden. The longer you dare to wait
inside the cloud, the more the shot pays (x1 at the edge, x3 at the last moment), and a streak adds
up to x2 on top. Tag it in the open and you get a token 15 points: no read, no nerve.

The skill is a real one for competitive players: predicting a moving opponent through cover you
cannot see through, and holding your shot until it is worth the most.

Play it: https://tekun.github.io/cloudread/ · Video (a scripted player plays): https://youtu.be/54nz83jPgcw

Status: playable prototype. Tag `v0.1` is the first version; twenty-two follow-up tasks, in four rounds,
were then done with JetBrains Junie CLI (see "Built with JetBrains Junie CLI"). See "Not done yet" at the bottom.

## Play

Open `index.html` in a browser. No install, no build step, no network, no asset files.

On a phone, turn it sideways for a larger picture; playing upright is still possible.

| Input | Aim | Shoot |
|---|---|---|
| Mouse | move | click |
| Touch | - | tap the spot |
| Keyboard | arrows or WASD | Space or Enter |

The keyboard aim moves at a fixed speed (620 px per second on the 1280 px wide field) and shares one
crosshair with the mouse.

`Esc` returns to the title screen from every screen. During play it aborts the session and nothing
is saved. On the tag screen it saves the finished score first, under the tag typed so far (`FAN` if
empty), and skips the board.

### The nine clouds

| # | Name | What changes |
|---|---|---|
| 1 | Clear Lines | straight, slow |
| 2 | Crosswind | diagonals |
| 3 | Arcs | flight bends like a thrown ball |
| 4 | Ricochet | steep flights that turn back at the top or bottom limit, also inside the cloud |
| 5 | Double Up | pairs from opposite sides, the second 0.5 s after the first |
| 6 | Sliders | steady turn |
| 7 | Change of Pace | speeds up or brakes |
| 8 | Crossfire | mixed pairs |
| 9 | Cloud Nine | faster, wider cloud; ricochet, slider, speeding up, arc and diagonal (no plain straight line, no braking) |

Every motion is fully predictable from what was visible before the cloud. Nothing changes course
at random while hidden.

Turning back at the top and bottom limits is not special to Ricochet: every flight kind does it if
it gets that far. The dashed rails on screen are drawn 12 px outside the line where a scout's
centre actually turns.

### Scoring

- Hidden hit: `(60 to 100 by accuracy) x nerve (1.0 to 3.0 by depth) x streak (1.0 to 2.0)`
- Hit in the open (too early or too late): 15, and the streak resets
- Miss (more than 70 px away) or escape: 0, and the streak resets
- One shot per scout. Clicking blindly wastes the scout.

A missed scout turns grey and loses its trail; further dry presses say `ALREADY SHOT` while a missed scout is flying and `NO TARGET` otherwise.

On the results screen, READS is the number of hidden hits. AVG HIT ERROR and NERVE are averages over
those hidden hits only; misses, hits in the open and escapes are left out. With one hidden hit, AVG
HIT ERROR is the distance of that one shot. Its px unit refers to the 1280 x 720 logical field, not
screen pixels; the screen also shows the 70 px hit radius for comparison.

The results screen also loops a small replay of one shot with the cloud removed: the flight path, the
crosshair and the point of impact. It shows the hidden hit with the highest nerve; if the session had
no hidden hit, it shows the shot with the largest error.

Ranks: Fogged In, Cloud Watcher (1000), Wind Reader (2500), Storm Caller (4500), Sky Marshal (7000),
On Cloud Nine (10000).

## Running it at a booth

- **Deliberate presses**: secondary pointers, non-primary mouse buttons and taps in the black bars
  do not fire; held keys and double taps are guarded at screen transitions. A palm that lands before
  a finger is itself the primary pointer and still counts.
- **Time to react**: a wide shot in a scout's first 0.4 s does not spend that scout; it counts for
  the nearest older active scout instead, if there is one. A direct shot still counts immediately.
- **Attract screen**: a scripted player demonstrates shots at full brightness, with a demo-only
  outline revealing hidden scouts. Dark top and bottom bands carry the instructions and today's top 5.
- **Clean reset**: the results screen asks for a tag of up to 5 characters. The on-screen keys are
  A to Z only; digits can be typed on a hardware keyboard. An empty tag is saved as `FAN`. If the
  player walks away from the tag screen the score is saved after 25 s with whatever was typed; the
  board returns to the title after 18 s.
- **What is saved when a player leaves mid-session**: after 20 seconds without mouse, touch or
  keyboard input, play returns to the title and the unfinished score is not saved. `Esc` during
  play does the same at once. Once a session with at least one counted shot has run to its end,
  the score is saved: by the player, by `Esc`, or by the 25 s timeout on the tag screen.
- **Same sky for everyone**: by default the seed is the date, so every fan on the same day plays
  the same 30 flights and scores are comparable. `index.html?seed=random` gives a new sky every
  session; `?seed=1234` fixes one.
- **Local leaderboard, no Wi-Fi**: scores are kept in the browser's `localStorage` on the booth
  machine (500 entries, lowest dropped first). If `localStorage` is not available (some private
  modes), the game says nothing and keeps scores in memory: they show on the game's own board and
  are lost on reload. `leaderboard.html` has no such fallback: it shows "Local storage unavailable"
  and checks again every 3 s. A write that fails (storage full) is not reported.
- **Second monitor**: open `leaderboard.html` in another window of the same browser and drag it to
  the second screen. It updates when a score is saved. `leaderboard.html?admin=1` adds CSV export
  and a clear button.
  For two windows to share scores they must come from the same origin. Serving the folder is the
  reliable way: `python -m http.server 8080` (or any static server), then open
  `http://localhost:8080/` and `http://localhost:8080/leaderboard.html`.
- `?mute=1` turns the sound off.

## Code

```
index.html          the game page
leaderboard.html    second-screen board
src/sim.js          all rules: seeded runs, flight paths, scoring, ranks, scripted player (no DOM)
src/board.js        leaderboard storage
src/game.js         screens, canvas drawing, input, synthesised sound
test/sim.test.js    rules and leaderboard tests
test/smoke.test.js  runs game.js against a fake browser through whole sessions
test/keyboard.test.js  same fake browser, keyboard input only
test/devices.test.js   colour vision, touch targets, second-monitor update (fake browser)
tools/device-check.js  optional: the same checks in a real headless browser (not part of npm test)
tools/cvd_check.py     optional: colour-vision simulation of those screenshots
```

Plain JavaScript and Canvas 2D, no dependencies. `npm test` needs only Node.

## Tests

```
npm test
```

`sim.test.js` checks, over 300 seeds, that every scout is visible first, hidden once, and comes out;
that deeper and closer shots pay more; that streaks reset; that skilled scripted players outscore
sloppy ones and blind clicking earns almost nothing; and that the leaderboard sorts, caps and
survives corrupted storage. `smoke.test.js` drives the real `game.js` with fake pointer and key
events through title, play, name entry and board, 40 sessions back to back. Its sessions aim with
pointer events; one of them fires with Space. It also checks the title and result text contrast
against the brightest possible cloud behind the screen dimmer, the contrast and fade of the
outlined hidden-hit feedback, the 20 s idle reset during play, the first-scout hint, every on-screen
letter key at a 600 px wide window, and that the result screen draws the replay.

`keyboard.test.js` covers keyboard aiming: each arrow key and each of W, A, S, D (either case) moves
the aim its own way and stops on release, two keys give a diagonal, the aim stays inside the field,
Space and Enter shoot from the aim, key auto-repeat shoots once, and losing window focus releases
held keys. It then plays one whole session with keys only, types and saves the tag, and leaves the
board, with no pointer event. The aim position and speed are measured from the coordinates `game.js`
hands to the rules. At that speed, a search finds that all pairs can be read by keyboard on the
checked seeds (including today's default seed), with 0.1 s to spare between shots. The scripted
keyboard player plans its shots and reads 30 of 30 in its session (seed 12345).

`devices.test.js` takes the colours `game.js` actually draws and simulates protanopia, deuteranopia
and tritanopia (Machado 2009, full severity): the scout, crosshair, miss marker, MISS label and
nerve ring must each keep one colour at CIEDE2000 >= 10 and contrast >= 3:1 against every sky colour
of the flight band and the cloud; the same for the leaderboard text. It checks that every on-screen
button is at least 44 CSS px at 1280 x 720 and 1024 x 768, that one tap is one shot or one letter,
and that a saved score reaches `leaderboard.html` through the storage event without a reload.

`npm test` prints 96 `ok` lines, one per check, across the four files.

These tests cannot see pixels and do not run in a browser. `tools/device-check.js` repeats the
touch, second-tab and screenshot checks in headless Edge with emulated touch; results and
colour-vision comparison images are in `docs/device-check/`. Feel, a physical touch screen and a
physical second monitor still have to be checked by a person.

## Built with JetBrains Junie CLI

The JetBrains tool used on this project is **Junie**, the JetBrains AI coding agent, run as
**Junie CLI** 26.12.2 (build 4327.4) in a terminal.

The history has two stages, and the repository keeps them apart:

| Stage | Commits | Built with |
|---|---|---|
| 1. Prototype | up to tag `v0.1` (`fc90595`) | Claude, a different AI coding agent, before Junie was used |
| 2. Junie stage | the twenty-two task commits after `v0.1`, in four rounds (tasks 1 to 9, 10 to 13, 14, then 20, 21, 23, 24, 17A, 15, 16A and 16C; the other numbers were briefs that were not run) | Junie CLI, one task brief per run; task 14 was finished in review |

Size of the Junie stage: the 20 commits add 1,489 lines and remove 148. Most of that is test code; 225 of
the added lines are game code. Junie did not write the core game.

How stage 2 worked:

1. **Brief.** `.junie/AGENTS.md` holds the project rules for the agent. `.junie/tasks/01.md` to
   `14.md`, and the briefs of round 4 (`15.md`, `17A.md`, `20.md`, `21.md`, `23.md`, `24.md`), hold one brief per task: goal, files in scope, acceptance criteria and, except in briefs 2
   and 7, the test that must exist. Briefs 1 to 9 were committed before the first round (`15fa4a9`),
   briefs 10 to 13 before the second (`79c4f32`). Brief 14 was written before Junie ran but committed
   after the run, just before the result (`ca53817`, then `9329011`). The round 4 briefs were
   committed before their runs.
2. **Junie.** Junie CLI ran non-interactively with the brief as its task, once per brief except tasks 1
   and 2, where the launcher restarted it, and 20, whose first start failed before any work was done.
3. **`npm test`.** For tasks 1 to 13 and round 4 the whole test suite ran after each run and the change was kept
   only if it passed. Task 14 was stopped before that point (see the notes below).
4. **Commit.** One commit per task.

| Task | Brief | What Junie changed | Checked by | Commit |
|---|---|---|---|---|
| 1. Title and result screen legibility | `01.md` | One shared, darker screen dimmer behind the title and result text | New smoke-test check: text contrast of at least 7:1 against the brightest cloud | `4b761e5` |
| 2. High-contrast hit feedback | `02.md` | Dark outline on the hit pop-up (score and nerve line) | New smoke-test check: outline present, contrast, fade and expiry (the brief asked for no test) | `16ec435` |
| 3. Leaderboard layout and fallback | `03.md` | `leaderboard.html`: background fills a tall window; "Local storage unavailable" message when storage is blocked, with recovery | New rule test that runs the page script against blocked storage | `d506910` |
| 4. Touch target optimisation | `04.md` | On-screen letter keys from 58 x 60 to 62 x 68 (21% more area) on the same grid | Smoke test taps two corners of all 26 keys and the gaps between them at a 600 px wide window | `0676ec5` |
| 5. Safe score exit | `05.md` | `Esc` on the tag screen saves the score before returning to the title | New keyboard tests: saved with a typed tag, saved as `FAN`, still not saved during play | `d3b71c1` |
| 6. Idle timeout | `06.md` | Play returns to the title after 20 s without mouse, touch or key input | New smoke test on a fake clock; each input kind resets the deadline | `f9c560d` |
| 7. Colour-blind-safe palette | `07.md` | Orange and dark blue for scout, trail, crosshair and miss markers, in place of red and pale yellow | No automated test (the brief asked for none); existing suite passes | `0015964` |
| 8. First-cloud hint | `08.md` | The rules flag an early tag of the first scout on the first counted shot; the game then shows "WAIT UNTIL IT IS INSIDE THE CLOUD" once | New rule test for the flag; new smoke test for mouse, touch and keyboard | `fc0b227` |
| 9. Replay on the results screen | `09.md` | The summary records the highest-nerve hit (or the largest error); the results screen loops that flight without the cloud | New rule test for the recorded shot; smoke test for the replay drawing | `7340f7e` |
| 10. Readable open-tag and escape pop-ups | `10.md` | Dark outline on the "too early" / "too late" and "ESCAPED" pop-ups, fading with the text | New smoke test: early tag low on the screen, late tag, escape; outline width, contrast, fade and expiry | `5f2f848` |
| 11. Results header that survives long scores | `11.md` | Width limit on every text of the results score row; stat columns respaced | New smoke test: text boxes stay apart and clear of the replay panel for scores up to 999,999 and at three window sizes | `1f0954f` |
| 12. Cloud without straight cuts | `12.md` | Inner cloud shading kept inside the cloud body and faded at its edges, in place of a clip that cut it in straight lines; opaque cloud and rules unchanged | New smoke test: cloud shape unchanged; over 60 s no visible puff crosses the body edge or pops | `417002b` |
| 13. Say what AVG ERROR measures | `13.md` | Label AVG HIT ERROR and a legend line saying it covers hidden hits, with the 70 px hit radius for comparison; the statistic is unchanged | Smoke test for the wording, the hit radius, the number drawn and `-` with no hidden hit | `44316b9` |
| 14. Prove every scout is reachable by keyboard | `14.md` | Tests and README only; keyboard speed unchanged | Aim speed measured from `game.js`; all pairs reachable on the checked seeds; keyboard-only session reads 30 of 30 | `9329011` (finished in review) |
| 20. Keep a new score lit on the second screen | `20.md` | `leaderboard.html`: a new score stays highlighted for 8 seconds, however often the page redraws | Device test with a fake clock: lit at 7 s, gone at 9 s, two scores expire separately | `c3f88bb` |
| 21. Count only deliberate presses | `21.md` | `src/game.js`: second fingers, extra mouse buttons, taps in the black bars, held keys and double taps are ignored | Smoke, keyboard and device tests for each case | `d0e2b8d` |
| 23. Ask an upright phone to turn | `23.md` | `index.html`: a hint above the title screen on a narrow, upright phone; the game can still be played upright | Device test: shown at 390 x 844, hidden at 844 x 390 and 1280 x 720, hidden in play | `c5f24f4` |
| 24. A hasty click does not cost the next scout | `24.md` | `src/sim.js`: a wide shot in a scout's first 0.4 s does not spend it | Rule tests in both flight directions; scripted medians unchanged | `8a1bc16` |
| 17A. The real place on the board | `17A.md` | `src/game.js`: places below seventh keep their number; a line says how many points are missing to pass the place above | Drawn text for places 1 to 7 and 15, and for a tie | `fb429d8` |
| 15. A title screen that shows the game | `15.md` | `src/game.js`: the demo runs at full brightness with an outline of the hidden scout; text sits in two bands | Contrast, bands, captions and outline position on recorded draw calls; the outline never appears in play | `6644f0a` |
| 16A. No press without an answer | `16A.md` | `src/game.js`: a spent scout looks spent; a press that cannot count says why | Smoke tests for each kind of press; texts near the top stay below the score bar | `a5136c4` |
| 16C. Feedback texts stay readable | `16C.md` | `src/game.js`: answers no longer cover each other, run off the sides, or sit under the crosshair; an escaped scout looks spent | Smoke test on the boxes of the drawn texts, for presses at the top, the sides and twice in a row | `9a486b1` |

Notes on this table:

- Tasks 6, 13 and 15 have the commit titles "Return idle play sessions to title", "Clarify hit
  error on results screens" and "Show the game on the attract screen" because Junie made those commits itself. The other commits carry
  the title of the brief and were made outside Junie, by the wrapper script or in review.
- Task 14: the machine's low-memory guard stopped Junie during its final `npm test`. In review that
  test failed 29 of 30 (one planned shot landed just after the scout left the cloud). Claude
  fixed the test plan and made the commit.
- `npm test` was re-run on an exported copy of each round 1 commit (tasks 1 to 9) and passed on all of
  them. Tasks 10 to 13 were committed only after it passed.
- In tasks 1, 2 and 6 Junie also updated this README, which those briefs did not list.
- Junie did not write the `v0.1` prototype, the task briefs or this README section. Gemini drafted
  briefs 1 to 9; Claude wrote briefs 10 to 14 and those of round 4.
- The five commits between the two rounds (`39b1043` to `79c4f32`) are review work done with
  Claude, not by Junie. Each says so in its message. They remove a stray file,
  correct this README, add this section, widen the task 8 hint (Junie's version fired only for an
  early tag within the hit radius; it now also fires for an early miss, which is the case the first
  browser session had run into), and add briefs 10 to 13. The four round-2 commits were reviewed
  the same way and needed no fix.
- The screens from tasks 10 to 13 were looked at in headless-browser captures by an AI assistant; no
  person has checked them yet.
- What nobody has done yet is listed under "Not done yet".

## Originality

Names, rules, drawings and sounds are original and made in code. No third-party assets, no
characters, maps, names or art from any existing game.

## Not done yet

- Browser testing so far: on 15 Dec 2026 an AI agent played it in Chrome through screenshots, with
  a mouse, in a 1028 x 693 window. A full session ran from title to results without errors, and a
  saved score appeared on `leaderboard.html` in another tab. In that browser session the keyboard
  was used to start (Space), abort (Esc) and type the tag, not to aim.
- No real playtest yet: the owner tapped through one session on an Android phone held upright without
  trying to play well. Touch, the results and the board worked; the picture was small. Not tested at all: arrow/WASD aiming in a real
  browser, the leaderboard on a physical second monitor, difficulty for real players.
- Found in that session and since changed (see the task table above): text over the dimmed cloud,
  the hit pop-up on the white cloud, no hint to wait for the cloud, small on-screen tag keys, the
  `leaderboard.html` background in a tall window. These changes are covered by automated tests, except the
  `leaderboard.html` background, whose layout has no test. Scripted
  headless-browser captures of the title, play and result screens at 1280 x 720 were looked at once
  during review; no person has checked them on a booth screen yet.
- Tags are not filtered, and the admin page can only clear all scores, not remove one.
- The title screen says "85 SECONDS"; the real length depends on the seed (83.8 to 86.4 s over
  seeds 1 to 300).

## License

MIT, see `LICENSE`.
