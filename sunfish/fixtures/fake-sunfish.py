"""Test double only. Never used as a playing engine."""
import os
import sys

if any(key.startswith(("ORBIT_ARENA_KEY", "ORBIT_BOT_")) for key in os.environ):
    sys.exit(2)
position = ""
for line in sys.stdin:
    command = line.strip()
    if command == "uci":
        print("id name Sunfish test double")
        print("option name Hash type spin default 1000 min 1 max 32768")
        print("uciok", flush=True)
    elif command == "isready":
        print("readyok", flush=True)
    elif command.startswith("position startpos"):
        position = command
    elif command.startswith("go movetime"):
        if position.endswith("c2c4"):
            continue  # simulated unresponsive engine
        if position.endswith("d2d4"):
            print("bestmove e2e4", flush=True)  # deliberately illegal
        elif position.endswith("e2e4"):
            print("bestmove g8f6 ponder b1c3", flush=True)
        else:
            print("bestmove e2e4", flush=True)
    elif command == "quit":
        break
