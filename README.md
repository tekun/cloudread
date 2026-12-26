# CLOUDREAD

**Shoot what you cannot see.** A booth mini game: 9 clouds, about 85 seconds, one shot per target.

Scouts fly across the sky and vanish into a cloud bank. You read the flight line while it is still
visible, then shoot the spot where the scout *is* while it is hidden. The longer you dare to wait
inside the cloud, the more the shot pays (x1 at the edge, x3 at the last moment), and a streak adds
up to x2 on top. Tag it in the open and you get a token 15 points: no read, no nerve.

The skill is a real one for competitive players: predicting a moving opponent through cover you
cannot see through, and holding your shot until it is worth the most.

Status: playable prototype. Tag `v0.1` is the first version; thirteen follow-up tasks, in two rounds,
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
| 1. Prototype | up to tag `v0.1` (`fc90595`) | a different AI coding agent, before Junie was used |
| 2. Junie stage | the thirteen task commits after `v0.1`, in two rounds (tasks 1 to 9, then 10 to 13) | Junie CLI, one task brief per run |

How stage 2 worked:

1. **Brief.** `.junie/AGENTS.md` holds the project rules for the agent. `.junie/tasks/01.md` to
   `13.md` hold one brief per task: goal, files in scope, constraints, acceptance criteria, the test
   that must exist. Briefs 1 to 9 were written before the first round (commit `15fa4a9`), briefs 10
   to 13 before the second (commit `79c4f32`); none has been edited since.
2. **Junie.** Junie CLI was started once per brief, non-interactively, with the brief as its task.
3. **`npm test`.** A wrapper script ran the whole test suite after each run and kept the change only
   if it passed.
4. **Commit.** One commit per task.

| Task | Brief | What Junie changed | Checked by | Commit |
|---|---|---|---|---|
| 1. Title and result screen legibility | `01.md` | One shared, darker screen dimmer behind the title and result text | New smoke-test check: text contrast of at least 7:1 against the brightest cloud | `4b761e5` |
| 2. High-contrast hit feedback | `02.md` | Dark outline on the hit pop-up (score and nerve line) | New smoke-test check: outline present, contrast, fade and expiry | `16ec435` |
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

Notes on this table:

- Tasks 6 and 13 have the commit titles "Return idle play sessions to title" and "Clarify hit
  error on results screens" because Junie made those commits itself. The other eleven were
  committed by the wrapper script after `npm test` passed, with the title of the brief.
- `npm test` passes on every one of these commits (re-run on an exported copy of each).
- Junie did not write the `v0.1` prototype, the task briefs or this README section.
- The five commits between the two rounds (`39b1043` to `79c4f32`) are review work done with a
  different AI assistant, not by Junie. Each says so in its message. They remove a stray file,
  correct this README, add this section, widen the task 8 hint (Junie's version fired only for an
  early tag within the hit radius; it now also fires for an early miss, which is the case the first
  browser session had run into), and add briefs 10 to 13. The four round-2 commits were reviewed
  the same way and needed no fix.
- The changes from tasks 10 to 13 are checked by automated tests only; nobody has looked at them in
  a browser yet.
- What nobody has done yet is listed under "Not done yet".

## Originality

Names, rules, drawings and sounds are original and made in code. No third-party assets, no
characters, maps, names or art from any existing game.

## Not done yet

- Browser testing so far: on 15 Dec 2026 an AI agent played it in Chrome through screenshots, with
  a mouse, in a 1028 x 693 window. A full session ran from title to results without errors, and a
  saved score appeared on `leaderboard.html` in another tab. In that browser session the keyboard
  was used to start (Space), abort (Esc) and type the tag, not to aim.
- No person has played it yet. Not tested at all: touch on a device, arrow/WASD aiming in a real
  browser, the leaderboard on a physical second monitor, difficulty for real players.
- Found in that session and since changed (see the task table below): text over the dimmed cloud,
  the hit pop-up on the white cloud, no hint to wait for the cloud, small on-screen tag keys, the
  `leaderboard.html` background in a tall window. These changes are covered by automated tests. Scripted
  headless-browser captures of the title, play and result screens at 1280 x 720 were looked at once
  during review; no person has checked them on a booth screen yet.
- The title screen says "85 SECONDS"; the real length depends on the seed (83.8 to 86.4 s over
  seeds 1 to 300).
- Hosted demo link and demo video.

## License

MIT, see `LICENSE`.
