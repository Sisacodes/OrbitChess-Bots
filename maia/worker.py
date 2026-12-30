#!/usr/bin/env python3
"""Private JSONL CPU process for Maia-2 0.11.0; never receives Arena credentials."""
import argparse
import contextlib
import hashlib
import json
import math
from pathlib import Path
import random
import sys

HASHES = {
    "blitz": "5090d5d0d49dc29787c08d13febbed5b2da81a18c2ddcd8a90070cd3b43c44b2",
    "rapid": "65aae8465eed5e65df66a24ea7370715579f9e5435098d06fe18bdb1e267e997",
}


def load_model(kind, root, threads, prepare=False):
    import torch
    from maia2 import inference, model, __version__

    if __version__ != "0.11.0":
        raise RuntimeError("Install Maia-2 0.11.0 as documented.")
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    path = root / f"{kind}_model.pt"
    if not prepare:
        if not path.is_file():
            raise RuntimeError("Model missing; run worker.py --prepare before connecting.")
        with path.open("rb") as handle:
            digest = hashlib.file_digest(handle, "sha256").hexdigest()
        if digest != HASHES[kind]:
            raise RuntimeError("Model checksum mismatch; run explicit preparation again.")
    # Official from_pretrained verifies the pinned checkpoint and loads weights_only.
    # For run mode the file is already verified, so no downloading is needed.
    with contextlib.redirect_stdout(sys.stderr):
        loaded = model.from_pretrained(type=kind, device="cpu", save_root=str(root))
        loaded.eval()
        prepared = inference.prepare()
    return loaded, prepared, inference.inference_each


def choose_move(position, skill, opponent, predict, loaded, prepared, rng, selection="sample"):
    if not isinstance(position, str) or len(position) > 120 or len(position.split()) != 6:
        raise ValueError("Invalid FEN.")
    if type(skill) is not int or type(opponent) is not int or not (600 <= skill <= 2600 and 600 <= opponent <= 2600):
        raise ValueError("Invalid Elo conditioning.")
    probabilities, _ = predict(loaded, prepared, position, skill, opponent)
    if not isinstance(probabilities, dict) or not probabilities:
        raise ValueError("No predicted moves.")
    if any(not isinstance(v, (float, int)) or not math.isfinite(v) or v < 0 or v > 1 for v in probabilities.values()):
        raise ValueError("Invalid move probabilities.")
    if max(probabilities.values()) <= 0:
        raise ValueError("No positive move probability.")
    if selection == "top":
        return max(probabilities, key=probabilities.get)
    # Sample the released human-move distribution, rather than always repeating its top move.
    return rng.choices(list(probabilities), weights=list(probabilities.values()), k=1)[0]


def emit(message):
    print(json.dumps(message, separators=(",", ":"), allow_nan=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=HASHES, default="blitz")
    parser.add_argument("--model-dir", required=True, type=Path)
    parser.add_argument("--threads", type=int, choices=range(1, 5), default=2)
    parser.add_argument("--prepare", action="store_true", help="Explicitly download/verify official checkpoint and exit")
    parser.add_argument("--selection", choices=("sample", "top"), default="sample")
    parser.add_argument("--seed", type=int, default=None, help="Reproducible offline diagnostic only")
    args = parser.parse_args()
    rng = random.Random(args.seed)
    try:
        loaded, prepared, predict = load_model(args.model, args.model_dir, args.threads, args.prepare)
    except Exception as error:
        # Local preflight gives useful dependency/asset errors; worker stderr is never relayed to Arena.
        print(f"Maia-2 preparation failed: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    if args.prepare:
        print(f"Verified Maia-2 {args.model} checkpoint and loaded CPU model.")
        return 0
    emit({"ready": True})
    for line in sys.stdin:
        if len(line) > 4096:
            return 1
        try:
            req = json.loads(line)
            if type(req.get("id")) is not int:
                raise ValueError("Invalid request.")
            move = choose_move(req["fen"], req["skill"], req["opponent"], predict, loaded, prepared, rng, args.selection)
            emit({"id": req["id"], "uci": move})
        except Exception:
            # Do not leak process details to the caller or retry a failed move.
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
