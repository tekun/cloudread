# CLOUDREAD

**Shoot what you cannot see.** A booth mini game: 9 clouds, about 85 seconds, one shot per target.

Scouts fly across the sky and vanish into a cloud bank. You read the flight line while it is still
visible, then shoot the spot where the scout *is* while it is hidden. The longer you dare to wait
inside the cloud, the more the shot pays (x1 at the edge, x3 at the last moment), and a streak adds
up to x2 on top. Tag it in the open and you get a token 15 points: no read, no nerve.

The skill is a real one for competitive players: predicting a moving opponent through cover you
cannot see through, and holding your shot until it is worth the most.

Status: playable prototype (v0.1). See "Not done yet" at the bottom.

## Play

Open `index.html` in a browser. No install, no build step, no network, no asset files.

| Input | Aim | Shoot |
|---|---|---|
| Mouse | move | click |
| Touch | - | tap the spot |
| Keyboard | arrows or WASD | Space or Enter |

The keyboard aim moves at a fixed speed (620 px per second on the 1280 px wide field) and shares one
crosshair with the mouse.

`Esc` returns to the title screen from every screen. During play it aborts the session. On the tag
screen it discards the finished score without saving it.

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

On the results screen, READS is the number of hidden hits. AVG ERROR and NERVE are averages over
those hidden hits only; misses, hits in the open and escapes are left out. With one hidden hit, AVG
ERROR is the distance of that one shot. The screen itself does not say this about AVG ERROR.

Ranks: Fogged In, Cloud Watcher (1000), Wind Reader (2500), Storm Caller (4500), Sky Marshal (7000),
On Cloud Nine (10000).

## Running it at a booth

- **Attract screen**: when nobody plays, a scripted player demonstrates the game behind the title,
  the rules and today's top 5.
- **Clean reset**: the results screen asks for a tag of up to 5 characters. The on-screen keys are
  A to Z only; digits can be typed on a hardware keyboard. An empty tag is saved as `FAN`. If the
  player walks away from the tag screen the score is saved after 25 s with whatever was typed; the
  board returns to the title after 18 s.
- **What is saved when a player leaves mid-session**: there is no idle timeout during play. A
  session with no counted shot (a shot counts when a scout is in the air) ends at its normal time,
  goes straight back to the title and is not saved. A player who shoots once and leaves is carried
  to the end of the session (up to about 85 s), then to the tag screen, and saved 25 s later. `Esc`
  at any point drops the session or the unsaved score.
- **Same sky for everyone**: by default the seed is the date, so every fan on the same day plays
  the same 30 flights and scores are comparable. `index.html?seed=random` gives a new sky every
  session; `?seed=1234` fixes one.
- **Local leaderboard, no Wi-Fi**: scores are kept in the browser's `localStorage` on the booth
  machine (500 entries, lowest dropped first). If `localStorage` is not available (some private
  modes), the game says nothing and keeps scores in memory: they show on the game's own board and
  are lost on reload. `leaderboard.html` has no such fallback and will not show them. A write that
  fails (storage full) is not reported either.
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
against the brightest possible cloud behind the screen dimmer.

`keyboard.test.js` covers keyboard aiming: each arrow key and each of W, A, S, D (either case) moves
the aim its own way and stops on release, two keys give a diagonal, the aim stays inside the field,
Space and Enter shoot from the aim, key auto-repeat shoots once, and losing window focus releases
held keys. It then plays one whole session with keys only, types and saves the tag, and leaves the
board, with no pointer event. The aim position is read from the coordinates `game.js` hands to the
rules. In that session (seed 12345) the scripted keyboard player lands 27 of 30; its three misses are
second scouts of a pair that the aim could not reach in time at key speed.

These tests cannot see pixels and do not run in a browser. Layout and feel have to be checked by a
person in a browser.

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
- Found in that session and not fixed: the hit pop-up is pale yellow on the white cloud and hard to
  read; the cloud shows faint
  straight edges; nothing tells a new player to wait for the cloud; the on-screen tag keys are close
  together at small window sizes (one click hit the neighbouring letter); the `leaderboard.html`
  background does not fill a tall window.
- The title screen says "85 SECONDS"; the real length depends on the seed (83.8 to 86.4 s over
  seeds 1 to 300).
- JetBrains tooling section: to be written once the JetBrains part of the build has happened.
- Hosted demo link and demo video.

## License

MIT, see `LICENSE`.
