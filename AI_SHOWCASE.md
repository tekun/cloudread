# CLOUDREAD - AI-powered workflow

CLOUDREAD is a browser mini game for an event booth: the player shoots at a target that is hidden
inside a cloud at the moment of the shot. Live demo: https://tekun.github.io/cloudread/

This file describes how two AI coding agents, a third AI model that drafted task briefs, and one person built it, and what each check around
the AI-written code found. It claims only what the code, the tests, the commit history or the
build notes show; the Evidence section at the end gives the file and line for each point.

## 1. Summary

**Junie's role, plainly.** Junie did not write the core game. The v0.1 prototype (tag `v0.1`:
rules, drawing, input, sound, leaderboard, both pages, first tests) was written first with Claude,
another AI coding agent, before any JetBrains tool was used. After that tag, 20 follow-up tasks were
done with Junie, the JetBrains AI coding agent, run as Junie CLI, each on the same loop:
**brief -> run -> `npm test` -> commit.** The brief was committed to `.junie/tasks/` before the run;
Junie CLI was started once with it, non-interactively; the change became one commit only if the full
suite passed. That held for tasks 1 to 13. Task 14 was stopped by the machine's low-memory guard; its
test failed 29 of 30 in review, and Claude fixed the test plan and made the commit. Its brief was
committed after the run, just before the result. The six tasks of round 4
(20, 21, 23, 24, 17A, 15) passed the suite and were reviewed. The 20 commits add 1,489 lines and
remove 148, mostly test code: 225 of the added lines are game code.

The interesting part is not that an AI wrote code. It is the checks put around that code, and what
each one found that the one before it could not:

1. **Automated tests with scripted players.** They found one real leaderboard fault.
2. **One session in a real browser, played by the AI agent through screenshots.** All tests were
   passing; it still found six display and usability problems.
3. **A line-by-line audit of the project's own texts against the code.** It found twelve places
   where the README or notes said more than the code did, and one test that did not test what its
   comment said.
4. **Junie turned those findings into regression tests,** including legibility checks that stage 1
   had declared impossible without pixels.

No real playtest has been done yet; the owner once tapped through a session on a phone. This file makes no claim about difficulty, fun or how players
react.

## 2. Who did what

| Part | Done by |
|---|---|
| Rules, drawing, input, sound, storage, both pages, first test files (`v0.1`, `fc90595`) | Claude |
| Browser playtest (one full session plus follow-up checks), through screenshots | Claude |
| Audit of README and notes against the code; README corrections; `test/keyboard.test.js` | Claude |
| Briefs 1 to 9 (`15fa4a9`) | Drafted by Gemini, checked by Claude and committed almost word for word |
| `.junie/AGENTS.md` (`15fa4a9`), briefs 10 to 13 (`79c4f32`), brief 14 (`ca53817`), round 4 briefs (`3361f1c`, `b40b488`) | Claude |
| Twenty-two task runs, one commit each (`4b761e5` .. `7340f7e`, `5f2f848` .. `44316b9`, `9329011`, `c3f88bb`, `d0e2b8d`, `c5f24f4` .. `6644f0a`, `a5136c4`, `9a486b1`) | Junie CLI; task 14 was finished and committed by Claude |
| Review of all twenty-two task commits; four review-fix commits (`39b1043`, `10256c8`, `89be714`, `678df6d`) and one docs commit (`6cec0f8`), each marked "not Junie" | Claude |
| Hackathon registration, choice of the JetBrains tool route, approval of texts | Project owner (human) |

No chat transcript or prompt log is stored in the project, so this file does not quote prompts and
cannot show which ideas came from the owner and which from the assistant. Junie's prompts are the
brief files themselves. Briefs 1 to 13 were committed before their round ran; brief 14 was committed
after its run, together with the result. The round 4 briefs were committed before their runs.

## 3. Design choices that made AI-written code checkable

- **All rules live in one file with no page access.** `src/sim.js` loads both as a browser script
  and as a Node module, so the tests run the same file the game runs.
- **Every flight is computed once, when the target is created.** The game only looks positions up
  afterwards, so a test can ask where a hidden target is at any moment and compare it with a shot.
- **The scripted player is part of the rules file.** The same function drives the title-screen
  demo and the players in the tests.
- **The game exposes a small read-only view of its state** (mode, game, result, effect counts). The
  smoke test asserts on that view instead of on pixels.

## 4. Check 1: automated tests with scripted players

`npm test` runs a syntax check on the three source files and four test files, with Node only and
no dependencies. Current output: "10 tests passed", "smoke passed", "keyboard passed", then the
device checks: 96 `ok` lines in all.

- Over 300 seeds, every target is visible for at least 0.45 s before the cloud, hidden for 0.8 to
  2.6 s, and stays between the top and bottom limits.
- Four scripted players with different timing and aim error play the same sky; each step down in
  skill must score clearly lower. Median scores: 12861, 7610, 2927, 149.
- Firing at one point in the cloud ten times a second for a whole session must score below 0.6 of
  the "average" scripted player. It scores 0.
- The smoke test loads the unmodified `src/game.js` against a stand-in window, document and canvas,
  drives it through the registered event listeners, and walks title, play, name entry and board.
- Forty sessions back to back on a simulated clock must keep effect and particle lists within
  their caps.

**What it found:** according to the build notes, the leaderboard test caught a real fault: at the
500-entry cap the best score of an earlier day could be dropped. The current code never drops the
entry just added and keeps the top scores, and the test asserts the best score survives the cap.
The faulty version predates the first commit, so the "before" state cannot be shown.

**What it cannot say:** the scripted players read the true hidden position and add random error.
They show the scoring is ordered correctly, not how hard the game is for a person. The rank
thresholds were set from those scripted results. The smoke test states in its header that it
cannot see pixels.

## 5. Check 2: the AI agent plays the game in a browser

On 15 Dec 2026 Claude played one full session in a desktop browser with the mouse (1028 x 693
window), by taking screenshots and sending clicks, from the title through nine levels to the result
screen without an error. With every test passing, it still found:

1. The dimmed cloud column lay over the title, the rule lines and the stats row.
2. The hit pop-up was pale yellow on the white cloud and nearly unreadable.
3. The cloud showed faint straight edges inside it.
4. The first shot came while the target was still outside the cloud; the game answered with a miss
   of 409 px and no hint to wait for the cloud.
5. "AVG ERROR" covers hidden hits only, and the label did not say so.
6. In a follow-up check, the leaderboard page's background did not fill a tall window.

A later attempt proved the whole path in the browser: a full session, a tag typed with the
on-screen keys and the keyboard, and the same score shown on `leaderboard.html`. During it a click
aimed at T landed on F; the on-screen keys were close together at that window size.

None of these was fixed in stage 1; they were set aside as work for the Junie stage. An agent that
plays through screenshots is too slow to judge difficulty or feel. Touch and the second screen were
later checked by emulation (7.7); a real touch screen and a physical second monitor are untested.

## 6. Check 3: auditing the project's own texts against the code

While drafting the submission, Claude traced each feature claim to a file and line and listed
twelve mismatches between the README or notes and the code. Examples:

- The README said the last level contains "everything"; it has five of the seven flight kinds.
- The README said pairs arrive "at once"; the second target is launched 0.5 s after the first.
- The smoke test's comment described a "keyboard-only session"; that session aimed with pointer
  events and only fired with a key, so arrow and WASD aiming had no test.
- There was no idle timeout during play: a player who fired once and walked away was carried to
  the end and saved under the default tag.

What was done: the README was rewritten to say what the code does, and `test/keyboard.test.js` was
added to `npm test`. The game does not expose the aim position, so the test wraps the rules'
`shoot` function and reads the coordinates the game passes to it. It plays a whole session with
keys only and first landed 27 of 30. We first read the three misses as pairs the aim (620 px per
second) cannot reach in time. A later measurement showed that reading was wrong: over 202 seeds
(1212 pairs) every pair can be read with both scouts hidden at that speed; the misses came from the
scripted player firing both scouts at the same depth. Junie task 14 turned this into tests (below). The idle-timeout gap became Junie task 6.

## 7. Stage 2: Junie CLI

Junie CLI 26.12.2 (build 4327.4), in a terminal on Windows.

### 7.1 Setup

- Baseline: `fc90595`, tagged `v0.1`.
- `15fa4a9` adds `.junie/AGENTS.md` (run `npm test` before and after, Canvas 2D only, no assets,
  no third-party names, one task per commit) and nine briefs in `.junie/tasks/`, each with a goal,
  files in scope, acceptance criteria and, except in briefs 2 and 7, a required test. Gemini drafted them from
  the findings of checks 2 and 3 and its own critique of the entry. They were not edited after Junie ran.
- Junie CLI ran non-interactively with the brief as the prompt, once per brief except tasks 1 (two runs) and 2 (five runs; see 7.4). A wrapper
  script ran `npm test` after each run and committed only if it passed.
- Round 1: nine briefs, nine commits, none dropped, no run failed the tests; 408 lines added and 49
  removed; rule tests went from 7 to 10.
- Round 2: briefs 10 to 13 written by Claude after review and committed first (`79c4f32`). Four
  commits, none dropped, no run failed the tests; 260 lines added and 27 removed in `src/game.js`,
  `test/smoke.test.js` and `README.md`, mostly test code. `src/sim.js` untouched.
- Round 3: brief 14, written before the run but committed after it (`ca53817`, seconds before the
  result `9329011`; Junie's log shows the brief as an untracked file). One commit, 72 lines added and 9 removed, in tests
  and README only; the run was stopped and finished in review (see 7.3).
- Round 4: six briefs, written by Claude and committed before each run. Six commits, 735 lines added
  and 49 removed, 106 of the added lines game code. Two early starts of task 23 were stopped by low
  memory on the machine and their partial work was discarded.

### 7.2 Task 1 in detail (commit `4b761e5`)

Junie's log, in order: ran `npm test` (pass); searched for the title and result drawing code;
**edited the test first**; ran `npm test` (fail); edited `src/game.js` and `README.md`; ran
`npm test` (pass); ran `git diff --check`; staged the files.

Stage 1 had said the smoke test "cannot see pixels". Junie did not add pixels either: it made the
fake canvas record every `fillRect` and `fillText` with its colour, found the full-screen dimmer
drawn before each text, blended it with a pure white cloud as the worst case, and required 7:1
contrast. On the `v0.1` code the title gives 4.22:1 (reproduced independently). After Junie's
change (one shared dimmer, alpha 0.86 instead of 0.55 and 0.60) it passes for four title texts and
six result texts. The diff was accepted unchanged. The brief offered "restyle or hide" the cloud;
Junie restyled the overlay and left the cloud drawn behind it.

### 7.3 Tasks 2 to 24

| Task | Commit | What Junie changed | Test Junie added | Notes |
|---|---|---|---|---|
| 2 Hit pop-up contrast | `16ec435` | Dark outline on hit score and nerve line | Lands a real hidden hit; outline width, 7:1 contrast, fade, expiry | The brief asked for no test; reuses the task 1 draw-call recorder |
| 3 Leaderboard page | `d506910` | Full-viewport gradient; "Local storage unavailable" with retry | Runs the page's own script against throwing, then recovered storage | `src/board.js` needed no change |
| 4 On-screen keys | `0676ec5` | Keys 58 x 60 to 62 x 68 (21% more area) | At 600 px width, two corners of all 26 keys and the gaps | Junie: "Manual browser/touch check not performed." |
| 5 `Esc` on tag screen | `d3b71c1` | Save, then return to title | Saved as BOB, saved as FAN, nothing saved on `Esc` during play | README not updated; fixed in review |
| 6 Idle timeout | `f9c560d` | Play returns to title after 20 s without input | Fake clock: 19.9 s stays, 21 s is on title; each input kind resets | Committed by Junie itself; its README sentence contradicted task 5, fixed in review |
| 7 Palette | `0015964` | Orange and dark blue in place of red and pale yellow | None (brief asked for none) | Junie reports a numeric colour-vision check. Simulated on 17 Dec (7.7): mid-sky contrast was below 3:1; fixed with a halo, not by Junie |
| 8 First-cloud hint | `fc0b227` | `hint` flag; banner "WAIT UNTIL IT IS INSIDE THE CLOUD", once per session | Rule test; smoke test for mouse, touch and keyboard | Junie hinted only for early shots within the hit radius; the finding was a wide miss. Widened in review (`678df6d`) |
| 9 Replay | `7340f7e` | Best-nerve hit (or largest error) replayed on the results screen | Rule test for the recorded shot; smoke test for the replay | Junie's capture video was committed by the wrapper's `git add -A`; removed in review (`39b1043`) |
| 10 Open-tag / escape pop-ups | `5f2f848` | Fading dark outline on "too early", "too late", "ESCAPED" | Outline at least 4 px, contrast at least 4.5:1, fade, expiry | Junie: manual browser check not performed |
| 11 Results header | `1f0954f` | Width limits on the score row; columns respaced | Boxes at least 16 px apart for scores to 999,999 at three window sizes | Junie: manual visual check not performed |
| 12 Cloud shading | `417002b` | Clip removed; inner puffs kept inside the body and faded at edges | Over 60 s no visible puff crosses the edge, jumps or pops | Junie: manual browser viewing not performed |
| 13 AVG ERROR wording | `44316b9` | Label AVG HIT ERROR plus a legend line with the 70 px hit radius; statistic unchanged | Wording, radius, rounded average, `-` with no hidden hit | Committed by Junie itself |
| 14 Keyboard reachability | `9329011` | Tests and README only; keyboard speed unchanged | Aim speed measured from `game.js`; all 1212 pairs reachable on 202 seeds; check fails at 150 px/s; keyboard-only session 30/30 | Run stopped by the machine's low-memory guard during its final `npm test`; that run failed 29/30 (a shot planned a frame before exit), fixed and committed in review |
| 20 New score on the second screen | `c3f88bb` | A new score stays highlighted for 8 s, however often `leaderboard.html` redraws | Fake clock: highlighted at 7 s, gone at 9 s, two scores expire separately, first load highlights nothing | Claude also checked it in desktop Edge |
| 21 Deliberate presses | `d0e2b8d` | Second fingers, extra mouse buttons, taps in the black bars, held keys and double taps no longer count | Smoke, keyboard and device tests for each case | A palm that lands before the finger still counts |
| 23 Upright phone | `c5f24f4` | Hint to turn the phone, title screen only | Device test at four window sizes; hidden in play | Claude looked at it in headless Edge at 390 x 844 and 844 x 390 |
| 24 Hasty click | `8a1bc16` | A wide shot in the first 0.4 s does not spend a new scout | Rule tests in both directions; an existing smoke shot was moved later, as the brief allowed | Scripted medians unchanged |
| 17A Real place | `fb429d8` | Row number below seventh place; points missing to pass the next place | Places 1 to 7, 15 and a tie | Claude looked at the board screen after a full session in headless Edge |
| 15 Title screen | `6644f0a` | Demo at full brightness, outline of the hidden scout in the demo only, two text bands | Contrast, bands, captions, outline position; nothing of it in play | Committed by Junie itself |
| 16A Every press answered | `a5136c4` | A missed scout looks spent; presses that cannot count say why | Each kind of press; texts near the top stay below the score bar | Committed by Junie itself. Claude then found five readability faults in headless Edge, some new, some older; they became brief 16C |
| 16C Readable feedback | `9a486b1` | Answers do not cover each other, leave the screen or sit under the crosshair; an escaped scout looks spent | Boxes of the drawn texts for presses at the top, at the sides and twice in a row | Junie's code; Claude reviewed it in headless Edge and made the commit in Junie's name |

In tasks 2, 3, 4, 5, 6, 8 and 9 the logs show the same order: run tests, edit a test, run tests,
edit the source, run tests. For tasks 3, 4, 8 and 10 to 13 Junie's summary says the new test failed
before the fix; only the task 1 failure was reproduced independently.

### 7.4 What did not work, and what review changed

- Junie's own `git commit` failed in tasks 1 and 2 (no git identity on the build machine). Junie
  reported it ("Commit blocked ... changes remain staged") and did not set an identity itself. Once
  one was set, Junie committed tasks 6, 13 and 15 itself, with its own titles and a `Co-authored-by:
  Junie` trailer; the other commits were made outside Junie, by the wrapper or in review.
- The CLI launcher restarted Junie after it had finished in tasks 1 and 2; the later runs found the
  work staged, re-ran the tests and changed nothing. From task 3 on each task ran once.
- The wrapper's `git add -A` is how the task 9 video got into the repository.
- Review by Claude produced four commits, each marked as not Junie's work: remove the video
  (`39b1043`), correct the README where tasks 3, 4, 5, 8 and 9 made it untrue (`10256c8`), add the
  README section about Junie (`89be714`), widen the task 8 hint (`678df6d`). The round-2 commits
  were reviewed by reading the diffs and running `npm test`; no fix was needed.

### 7.5 Where the two AI stages differed

- Stage 1 tested state (mode, score, counts) and listed legibility as untestable. Junie turned
  legibility findings into regression tests on recorded draw calls and reused that recorder in
  tasks 2, 4, 8, 9 and 10 to 13 (see `test/smoke.test.js` in those commits).
- Junie kept each change small and its game code inside the named files. In tasks 1, 2 and 6 it also
  updated the README, which those briefs did not list. It did not keep the README in step
  with behaviour (tasks 5 and 9), and in task 6 wrote a README sentence contradicting task 5
  (fixed in `10256c8`).
- Junie followed the letter of brief 8 and missed the case the brief came from; the brief was
  ambiguous on that point (fixed in `678df6d`).

### 7.6 Status of the six browser findings

| # | Finding | Status | Commit |
|---|---|---|---|
| 1 | Dimmed cloud over title and result text | Changed; contrast test | `4b761e5` |
| 2 | Hit pop-up unreadable on the cloud | Changed; outline and contrast test | `16ec435` |
| 3 | Straight edges inside the cloud | Changed; geometry and animation test; visible in 16 Dec headless capture | `417002b` |
| 4 | No hint to wait for the cloud | Changed; rule and smoke tests; widened in review | `fc0b227`, `678df6d` |
| 5 | AVG ERROR label | Changed; wording test; visible in 16 Dec headless capture | `44316b9` |
| 6 | Leaderboard background in a tall window | Changed; no automated layout test | `d506910` |

Headless-browser captures at 1280 x 720 were looked at once in review, before round 2; findings 1,
2 and 4 looked as intended there. On 16 Dec, after round 2, three headless-browser screenshots of
the live build (Edge, 1280 x 720: title, play, results) showed the title readable over the dimmer,
the cloud without straight edges, the outlined ESCAPED pop-up and the AVG HIT ERROR label with its
hit-radius legend. These captures are kept outside the repository. No visitor has played the game or seen these screens on a booth
display. Not collected: before/after screenshots per task, and a screen recording of Junie at work.

### 7.7 Device checks without a person (17 Dec, Claude, not Junie)

A review by another model named three open gaps: palette never checked for colour blindness, touch
and second monitor never tried. What could be checked by machine was checked; the rest is listed.

| Check | How | Result |
|---|---|---|
| Colour vision | Headless Edge screenshots (play with a visible scout, crosshair over the cloud, a miss marker and pop-up; results; `leaderboard.html`), simulated with Machado 2009 at full severity for protanopia, deuteranopia, tritanopia; CIEDE2000 and WCAG contrast per pair (`tools/cvd_check.py`) | Before: in the mid-blue band of the sky (about y 250 to 480) neither the orange fill nor the navy outline of the scout reached 3:1, also in normal vision (worst 2.40, protanopia); the same for the miss marker and MISS label; the nerve multiplier (#c26a00) was 2.13:1 on the cloud (deuteranopia); on `leaderboard.html` the new-score row (2.69:1) and the striped rows near the bottom fell below 3:1. Fix, edges before colours: a thin white halo under the scout, miss marker, MISS label and nerve ring/multiplier; the new-score row marked by a bright frame on a dark row; the page gradient ends darker. After: every pair passes in all four visions. The miss marker and the scout share their colours on purpose (the marker shows where that scout was); they differ by shape (hollow X and ring vs filled arrow), which a test now guards |
| Touch | `Emulation.setTouchEmulationEnabled` + `Input.dispatchTouchEvent` at 1280 x 720 and 1024 x 768 (`tools/device-check.js`): start, three shots, tag by on-screen keys, save, next player | No bug found with single taps: one pointerdown per tap, no dblclick, tag saved exactly (QAZ), one NEXT PLAYER tap does not also start a game (a double tap does: known bug, found later by reading the code), no `:hover` rules exist. Smallest target side 46.4 CSS px (NEXT PLAYER height at 1024 x 768; letter keys 49.6 x 54.4) |
| Second monitor | `index.html` and `leaderboard.html` in two tabs of one browser, BroadcastChannel removed from the board tab | The board showed the new score within 10 ms of the SAVE click, through the storage event, without reload (the 3 s poll was not needed). Not seen in this check: with BroadcastChannel on, the new-score highlight is lost at the second redraw (known bug, found later by reading the code) |

`test/devices.test.js` (in `npm test`) repeats all three without a browser, on the colours `game.js`
really draws, and fails if the halo is removed. Still needs a person or real hardware: people with
colour-vision deficiency (simulation is a model), a physical touch screen (palm, multi-touch, glare,
calibration), two physical displays on one machine, and a full day of booth use.

## Evidence

Paths are relative to the repository root, at commit `6cec0f8` or later. "Notes" means the project
owner's build notes, which are not in this repository.

| Point | Evidence |
|---|---|
| Stage 1 before any JetBrains tool | Tag `v0.1` = `fc90595`; `git log --oneline -- .junie` starts at `15fa4a9` |
| Rules file has no page access, loads in browser and Node | `src/sim.js:1-5` |
| Flights computed once, then looked up | `src/sim.js:80-101`, `src/sim.js:142-148` |
| One scripted player for demo and tests | `src/sim.js:245-287` |
| Read-only state view | `src/game.js:598-604` |
| Colour vision, touch, second monitor (17 Dec) | `test/devices.test.js`; `tools/device-check.js`, `tools/cvd_check.py`; `docs/device-check/` |
| 300-seed fairness test (0.45 s, 0.8 to 2.6 s, limits) | `test/sim.test.js:21-39` |
| Skill ordering, medians, centre-spam scores 0 | `test/sim.test.js:131-143`; `npm test` output |
| Smoke test drives real `game.js`; cannot see pixels | `test/smoke.test.js:1-3`, `test/smoke.test.js:8-55` |
| 40 sessions, caps 24 effects / 300 particles | `test/smoke.test.js:436-441`; `src/game.js:194`, `src/game.js:201` |
| Leaderboard cap keeps the best score | `src/board.js:8`, `src/board.js:37-40`; `test/sim.test.js:154-156`; fault story: notes |
| Browser session and six findings (15 Dec) | Notes; findings 1 to 6 map to the commits in 7.6 |
| Keyboard test reads aim via a `shoot` wrapper; all pairs reachable, 30 of 30; 620 px/s | `test/keyboard.test.js:1-5`, `test/keyboard.test.js:41-42`, `test/keyboard.test.js:131-243`; `src/game.js:228` |
| Junie version, task order, failures, own notes | Junie CLI terminal logs for all twenty-two runs (kept outside the repo: they contain machine paths) |
| Briefs and agent rules | `.junie/AGENTS.md`, `.junie/tasks/01.md` to `14.md`, `15.md`, `16A.md`, `16C.md`, `17A.md`, `20.md`, `21.md`, `23.md`, `24.md` |
| Round sizes | `git diff --shortstat 15fa4a9..7340f7e` (8 files incl. the stray video, +408 -49); `git diff --shortstat 79c4f32..44316b9` (3 files, +260 -27) |
| Commits made by Junie itself | `git log -1 f9c560d`, `git log -1 44316b9`, `git log -1 6644f0a`, `git log -1 a5136c4` (`Co-authored-by: Junie` trailer) |
