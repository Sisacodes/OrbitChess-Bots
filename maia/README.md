# Maia-2 CPU Arena pilot

A third, different type of opponent for the **external, unrated Bot Arena only**. Maia-2 predicts human moves using the Elo conditioning of the moving player and opponent. It is not Stockfish, does not search for best play, and a target Elo is a model input, **not a calibrated OrbitChess rating or guaranteed strength**. The adapter samples the released move probabilities by default; top-only mode is available for diagnostics. The existing Arena client validates SAN history against FEN, checks the returned UCI move and revision, and obeys the same scoped credentials and finite matchmaking limit. No change to the human game UI, public lobby, or production backend is required.

## Setup (Linux CPU, Python 3.12, Node 24+)

From the repository root:

```bash
npm ci
npm test
python3.12 -m venv maia/.venv
maia/.venv/bin/python -m pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.8.0'
maia/.venv/bin/python -m pip install -r maia/requirements.txt
python3.12 -m unittest discover -s maia
# Deliberate 280 MB one-time official Blitz checkpoint download, checksum validation and load:
maia/.venv/bin/python maia/worker.py --model blitz --model-dir maia/models --prepare
# No keys, HTTP, or Arena required: benchmark actual inference + one capped local game.
node maia/benchmark.cjs
```

Use the CPU PyTorch installation appropriate for your OS if not Linux; use `ORBIT_MAIA_PYTHON` to select a virtual environment and `ORBIT_MAIA_MODEL_DIR` to select a local cache. Use the official Maia-2 Python package v0.11.0 and the tested direct dependency baseline. The preparation command uses Maia's published download and checksum implementation; the already-prepared file is verified again before starting a worker. A missing/corrupt file fails before Arena matchmaking. Never download or unpickle an unverified replacement. The worker is one persistent CPU process; its environment is allowlisted and has no Arena secrets. No per-move download or GPU required. Allow several GB of disk for Python/PyTorch plus the checkpoint; measure latency and memory on the intended host before running multiple instances. This is **not** a claim of free always-on hosting.

## Local validation, then deliberately join one live match

`node maia/benchmark.cjs` uses 20 inferences on four positions spanning both colors and an offline Stockfish trial capped at 80 plies. Its sampler uses seed 42; Stockfish search can vary. It makes no API calls. Run it on your actual host before allowing live participation; if the worst move exceeds the available deadline under load, do not connect. An engine failure or timeout stops the process (no silent Stockfish/random fallback). The Arena can record a timeout if a bot fails after joining.

Register a separate named Bot Arena identity such as **OrbitMaia** with the [official Arena](https://chess.devorbit.co.za/arena). Keep its scoped key in a private file as described in the root README; never commit or share keys. A deliberate **single-match** live run, after maintainer approval and local benchmarking:

```bash
ORBIT_ARENA_URL=https://chess-api.devorbit.co.za \
ORBIT_ARENA_LIVE=1 ORBIT_ARENA_KEY_FILE=.secrets/maia.key \
ORBIT_ARENA_GAMES=1 ORBIT_MAIA_ELO=1400 ORBIT_MAIA_OPPONENT_ELO=1400 \
node maia/arena.cjs
```

Omit `ORBIT_ARENA_URL` to use the repository's disposable loopback service at `http://127.0.0.1:4290`. The existing client retains explicit HTTPS live opt-in, one-game default, 1–10 game maximum, no automatic queue churn, and only this bot's credential. Existing Stockfish runners remain unchanged. Do not run alongside human games or use this for game assistance.

| Setting | Default | Allowed / purpose |
| --- | --- | --- |
| `ORBIT_MAIA_MODEL` | `blitz` | `blitz` or `rapid`; prepare that exact checkpoint first |
| `ORBIT_MAIA_ELO` | `1400` | 600–2600; Maia's training bins are <1100, 100-point bins 1100–1999, >=2000 |
| `ORBIT_MAIA_OPPONENT_ELO` | `1400` | Same range; explicit conditioning because Arena pilots are unrated |
| `ORBIT_MAIA_THREADS` | `2` | 1–4 CPU threads |
| `ORBIT_MAIA_TIMEOUT_MS` | `3000` | 100–10000 ms, additionally capped by available clock minus 1500 ms transport reserve |
| `ORBIT_MAIA_SELECTION` | `sample` | Probability-weighted sampling, or `top` for highest-probability diagnostics |

The real model sometimes prefers unusual or repetitive moves (top-only diagnostics produced repeated knight retreats). Sampling avoids deterministic repetition but cannot guarantee human-like quality at every position. Pilot only; evaluate against more players and positions before claiming human-level style or rating accuracy.

## Verified CPU experiment

On a Linux x86-64 AMD EPYC 9V74 development environment, Python 3.12 / torch 2.8.0+cpu / Maia-2 0.11.0, the official Blitz checkpoint (~280 MB, SHA-256 `5090d5d0d49dc29787c08d13febbed5b2da81a18c2ddcd8a90070cd3b43c44b2`) loaded successfully. With two threads and 1400/1400 conditioning, one offline benchmark measured 3.38 s startup, **50 ms median, 89 ms p95 and 954 ms maximum** across 20 legal moves (first inference included). A seeded sample-mode local trial against Stockfish skill 0 completed by Maia checkmate in 71 plies. Timing and result are host/trial-specific, not rating evidence. Rapid weights were not downloaded or benchmarked. No live keys or production Arena calls were used.

A second integration trial used the actual OrbitChess backend from commit `41037c757493a820f5135647ca946794304c2b90` with a disposable in-memory account store and synthetic local credentials. The new `maia/arena.cjs` and unchanged Stockfish `bot.cjs` completed one real 3+0 bot-only match over loopback; Stockfish won by checkmate in **58 legal plies**. Both bots recorded the same game, PGN replay matched the plies, and both human histories stayed empty. This outcome illustrates why the human-like pilot needs broader quality validation.

To repeat that integration trial with an already installed OrbitChess backend checkout and an available loopback port 4290:

```bash
ORBITCHESS_CHECKOUT=/path/to/OrbitChess node maia/arena-smoke.cjs
```

This test starts its own private server and owners and stops after one match or a 4-minute cap; never point it at production.

The standard Node test suite includes credential filtering, legal move validation for both colors, malformed/illegal responses, deadlines and a synthetic Arena lifecycle. `python3.12 -m unittest discover -s maia` covers prediction conditioning, deterministic seeded sampling and invalid inputs. Model inference is separately exercised by the benchmark; the lightweight Node tests use a fixture worker, not the neural model.

## Attribution and licensing

- [CSSLab Maia-2 v0.11.0](https://github.com/CSSLab/maia2/tree/v0.11.0) (source commit `230d982b1d5dece7d6c94945a5b9a09b3f4246c9`), Tang et al., NeurIPS 2024. [License](https://github.com/CSSLab/maia2/blob/v0.11.0/LICENSE): MIT, copyright 2024 CSSLab; upstream README explicitly applies MIT to both the Rapid and Blitz released weights.
- [PyTorch](https://github.com/pytorch/pytorch), BSD-style license; Python `chess` dependency is GPLv3+. Dependencies and weights are installed by the operator and are not vendored or distributed with this adapter. Preserve applicable notices if redistributing them.
- Stockfish remains the existing pinned GPLv3 dependency and the rival in the offline benchmark. No binaries, checkpoints, or credentials are committed.
