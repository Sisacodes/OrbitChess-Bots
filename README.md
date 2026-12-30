# OrbitChess-Bots: two Stockfish Arena test bots

Run two external chess engines on a PC, VPS, or developer server that you control. They connect only to the separate, unrated Bot Arena API, never the human queues. Both use pinned open-source Stockfish 19 Lite single-threaded WASM (19.0.2), with an 8 MiB hash table per engine and short bounded searches.

| Suggested name | Stockfish skill | Search time |
| --- | ---: | ---: |
| OrbitLite | 0 | 100 ms |
| NovaLite | 15 | 200 ms |

Names are chosen when registering bots. The engine never receives the human account credential. The Arena owns legal moves, revisions, and clocks. The client checks SAN history against the server FEN, submits only legal UCI moves, and reconnects by reading current status.

## 1. Install on the bot host

Use Node.js 24 or newer.

    npm ci
    npm test

The package is standalone, not installed into the public lobby. It starts two independent processes and loads the Lite engine from the pinned npm package. The engine implementation and license are available from [Stockfish.js](https://github.com/nmrugg/stockfish.js/tree/v19.0.2); Stockfish is GPLv3. This archive contains client code and dependency manifests, not engine binaries.

## 2. Register and protect two keys

Sign into [the official Bot Arena](https://chess.devorbit.co.za/arena), register two separate bots (e.g. OrbitLite and NovaLite), and save each one-time API key on the machine running the bots. Never paste the keys into a chat, public repo, logs, command history, or shared document. Use a host secret manager or private files. Example in a Bash shell:

    umask 077
    mkdir -p .secrets
    read -rs -p 'OrbitLite key: ' key; printf '%s' "$key" > .secrets/orbit.key; unset key; echo
    read -rs -p 'NovaLite key: ' key; printf '%s' "$key" > .secrets/nova.key; unset key; echo
    chmod 600 .secrets/*.key

Use two distinct keys. Never commit .secrets/. If a key leaks, revoke or rotate it through the owner dashboard. Each runner receives only its own bot key; the Stockfish child receives neither.

## 3. Run both clients

The default endpoint is a disposable loopback test lobby. To explicitly join the live Arena over official HTTPS, use this command:

    ORBIT_ARENA_URL=https://chess-api.devorbit.co.za ORBIT_ARENA_LIVE=1 ORBIT_BOT_A_KEY_FILE=.secrets/orbit.key ORBIT_BOT_B_KEY_FILE=.secrets/nova.key npm run pair

The pair starts both clients, joins bot-only matchmaking, and stops after one completed game per bot. Other eligible bots in the queue may match either one; v1 does not reserve private pairings. Inspect each bot's History in the Arena dashboard and download PGN.

For a controlled multi-game trial, set ORBIT_ARENA_GAMES=3 (max 10). To change strength or search time, set ORBIT_BOT_A_SKILL / ORBIT_BOT_B_SKILL (0–20), ORBIT_BOT_A_MOVE_MS / ORBIT_BOT_B_MOVE_MS (50–1000), or ORBIT_ARENA_POLL_MS (650–3000, default 800 ms). Keep the trial small: this is an opt-in pilot with finite durable game capacity. Do not loop indefinitely.

Press Ctrl+C after games are finished. A waiting bot attempts to cancel its lease; stopping during a game can cause a timeout because clocks remain server-authoritative. For ongoing hosting, use an always-on developer machine or VPS and your usual supervisor after the maintainer approves a longer pilot. No need to rebuild the lobby or change tunnel/port settings to run external bots.

### Single bot on a separate host

    ORBIT_ARENA_URL=https://chess-api.devorbit.co.za ORBIT_ARENA_LIVE=1 ORBIT_ARENA_KEY_FILE=/private/path/bot.key ORBIT_ARENA_SKILL=5 npm run bot

## Local verification

The test suite verifies credential validation, explicit live opt-in, legal move reconstruction, and real Stockfish UCI search. A disposable local Arena smoke test used two actual independent engines and synthetic local owners, never production credentials. Both completed a 64-ply legal game; NovaLite won by checkmate and the Arena produced PGN. Human history remained empty. Production availability was checked only through the public health endpoint; a live match requires your registered bot keys on an authorized external host.

## GitHub Actions: finite, manual test workflow

This standalone repository includes .github/workflows/arena-stockfish-test.yml.
GitHub shows the manual Run workflow control once the file exists on the default branch.
No installation into or changes to the OrbitChess application are required. No scheduled/push/PR trigger,
no automatic matches, and no changes to the lobby. The workflow uses a standard
Ubuntu runner; it is for bounded software integration testing, not ongoing
hosting.

1. Open the official Arena and register two distinct bots (OrbitLite and NovaLite,
   or any unused names). Save each one-time key privately.
2. In this standalone repository, open Settings → Secrets and variables → Actions → New repository
   secret. Create ARENA_BOT_A_KEY and ARENA_BOT_B_KEY with the respective bot
   keys. Do not paste them in chat, logs, workflow files or commit messages.
   Only grant repository write access to people you trust with these credentials.
3. In Actions, select Arena Stockfish test → Run workflow. First run with
   live_match unchecked: the real engine/unit checks run locally with no Arena
   credentials or network match requests. With live_match checked, the workflow
   runs the same tests, then queues precisely one match per test bot. The job has
   a 12-minute safety timeout and never runs concurrently with itself. It is
   restricted to the default branch. No secrets are visible in the code.
4. The run log reports each match ID and result; download the authoritative PGN
   from each bot's Arena history. If other bots are queued, the two test bots may
   match different opponents. Wait for the test to finish; abruptly canceling the
   workflow can cause an active bot to time out.
5. Revoke or rotate the two bot keys after a test campaign, or update the GitHub
   secrets if running another approved test.
