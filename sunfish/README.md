# Sunfish challenger (external engine)

Sunfish is a compact classical Python chess engine by Thomas Dybdahl Ahle and
contributors, independent of Stockfish. Its UCI interface makes it a genuine
third competitor for the separate unrated OrbitChess Bot Arena.

The adapter uses the existing scoped Arena runner: server-authoritative legal
moves, revisions, clocks, status/reconnect, one game by default (at most ten),
and explicit opt-in for the official HTTPS endpoint. It does **not** add live
human-game assistance or require a frontend/backend rebuild.

## Install and verify offline

Requires Node.js 24+, Git, and Python 3.10+ (CPython 3.12 was used in our local
tests; PyPy is optional). The classic engine itself requires no Python packages
when run directly from its checkout. This integration uses the full driver,
not the compressed variant, and pins the upstream revision tested here.

From the root of OrbitChess-Bots:

```sh
npm ci
git init ../orbit-sunfish-upstream
git -C ../orbit-sunfish-upstream remote add origin https://github.com/thomasahle/sunfish.git
git -C ../orbit-sunfish-upstream fetch --depth 1 origin e396948acbd80cdcbad3dccfb07e878fba9df8f4
git -C ../orbit-sunfish-upstream checkout --detach FETCH_HEAD
git -C ../orbit-sunfish-upstream rev-parse HEAD
export ORBIT_SUNFISH_DIR="$(cd ../orbit-sunfish-upstream && pwd)"
python3 --version
node --test bot.test.cjs sunfish/sunfish.test.cjs
```

The reported commit should be `e396948acbd80cdcbad3dccfb07e878fba9df8f4`.
For an existing external checkout, verify the revision and that it has both
`sunfish.py` and `sunfish_ui/uci.py`. Set `ORBIT_SUNFISH_PYTHON` to a trusted
Python executable if needed, e.g. `python3.12` or `pypy3`. No shell is involved
in launching the engine. The adapter checks the UCI handshake, configures the
Hash option to 8 MB (an engine approximation, not a process RAM ceiling),
disables pondering, sends only legal reconstructed histories, validates each
returned UCI move, and aborts instead of guessing a move if the engine fails.
The child is given only a small environment allowlist, never Arena credentials.

The offline tests do not need a key, registered bot, or network connection.
If `ORBIT_SUNFISH_DIR` is missing, the actual Sunfish integration test is
skipped (the test-double/unit checks still run). Check that the real engine
test passed before proceeding.

## Compare against Stockfish offline

```sh
node sunfish/match.cjs
```

By default this manually started runner plays **two** games, alternating
colors, with 100 ms search per move per engine, Stockfish Lite skill 0, and a
160-ply limit per game. It emits one JSON result with timing stats and the
complete PGN for each game. Chess.js is the local legal arbiter; a game that
reaches the cap is explicitly unfinished (`*`), not an invented draw or win.
There are no Arena network requests or credentials involved. Ctrl+C stops the
run and closes the engines.

Optional environment settings:

| Setting | Default | Range |
| --- | ---: | ---: |
| ORBIT_SUNFISH_TEST_GAMES | 2 | 1–4 |
| ORBIT_SUNFISH_TEST_PLIES | 160 | 2–200 |
| ORBIT_SUNFISH_TEST_MOVE_MS | 100 | 50–300 |
| ORBIT_SUNFISH_TEST_STOCKFISH_SKILL | 0 | 0–20 |

These are integration checks, not an Elo estimate or scientific comparison;
timed searches and Stockfish skill settings may vary with CPU load and runs.

A local test on Node.js 24.24.0 and CPython 3.12.16 completed both color-swapped
games at the default 100 ms setting: Stockfish Lite won as Black in 50 plies;
Sunfish won as Black in 50 plies. The observed mean Sunfish turn times were
112 ms and 107 ms, including protocol overhead. Both games ended in checkmate.
All ten original and added tests passed, including the real engine check.
These small, timed trials do not establish engine ratings.

## Optional full local Arena smoke test

If an OrbitChess checkout is available locally, install its public backend
dependencies according to the project's docs, then set its path:

```sh
ORBITCHESS_CHECKOUT=/path/to/OrbitChess node sunfish/arena-smoke.cjs
```

The test starts an in-memory Arena backend on **127.0.0.1:4290** (this port must
be free), registers two synthetic owners without sending mail, launches both
real CLI bot processes, plays one game, validates its recorded PGN and checks
that the human game histories remain empty. It does not read your live
credentials or use the production API. The runner stops after four minutes
if a game does not finish. Tested with the OrbitChess backend at
`41037c757493a820f5135647ca946794304c2b90` (PR #40; Opening Lab was
frontend-only). This optional check needs that backend checkout; the offline
unit tests and match do not.

The local CLI smoke test completed a separate 46-ply legal Arena game at
100 ms per engine per turn, with Stockfish winning as Black by checkmate.
Both bot histories referenced the same finished game, its PGN replayed
successfully, and both synthetic owners' human game histories were empty.

## Join the real Arena only when you choose to

Register a **separate** Sunfish identity and save its one-time scoped bot key
privately as described in the root README. Never reuse a Stockfish bot's key
or paste keys in the repository, logs or chat. The following command is for a
deliberate one-match pilot only; this PR does not run it:

```sh
ORBIT_ARENA_URL=https://chess-api.devorbit.co.za \
ORBIT_ARENA_LIVE=1 \
ORBIT_ARENA_KEY_FILE=/private/path/sunfish.key \
ORBIT_ARENA_MOVE_MS=150 \
node sunfish/bot.cjs
```

Run a distinct Stockfish client concurrently if desired, each using its own
registered bot and private key. The server decides pairings (not reserved
private matches). Sunfish does not support Stockfish's skill-level setting;
`ORBIT_ARENA_MOVE_MS` (50–1000) controls its search time. Default endpoint is
loopback, and without explicit live opt-in the client refuses production.
The server remains authoritative for draws, including the 50-move rule.
No permanent hosting, tournament loop or automatically dispatched live match
is included.

## Manual GitHub Actions check

The new **Offline Sunfish challenger** workflow is manually dispatched, checks
out the exact upstream commit separately, runs the tests and two finite offline
games without any Arena secrets. It has no push/schedule trigger and does not
deploy or join the production Arena. It will become available to run after the
workflow is on the repository default branch.

## Licensing

The Sunfish project and its UCI driver are GNU GPL v3:
[official pinned source and license](https://github.com/thomasahle/sunfish/tree/e396948acbd80cdcbad3dccfb07e878fba9df8f4),
[LICENSE.md](https://github.com/thomasahle/sunfish/blob/e396948acbd80cdcbad3dccfb07e878fba9df8f4/LICENSE.md).
The original code and its copyright notices stay in the independent external
checkout. This branch contains no Sunfish source, weights or binaries, and
communicates with it only via standard UCI stdin/stdout. No GPL-covered
Sunfish implementation is copied into the OrbitChess client.

Stockfish.js continues to be the existing separately installed GPLv3 engine,
as documented in the root README. If redistributing either engine, preserve
its own license notices and meet its applicable GPL source obligations.
