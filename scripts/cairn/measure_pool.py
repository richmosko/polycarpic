#!/usr/bin/env python3
"""POLY-265: cold-flush time of `milestone_windows` at 2, 4 and 8 lookup workers, in one run.

Each round clears both lookup caches and times one cold call per worker count; the
order rotates round to round so no count always runs first (a warm git object cache
favours whoever follows). Prints one JSON line per sample and one summary line per
count (median and max, seconds). Read-only on the repo.
"""
import json
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cairnlib import attribution  # noqa: E402

COUNTS = (2, 4, 8)


def cold_seconds(repo_root: Path, workers: int) -> float:
    attribution._LOOKUP_WORKERS = workers
    attribution._ORIGIN_CACHE.clear()
    attribution._STATUS_CACHE.clear()
    start = time.monotonic()
    attribution.milestone_windows(repo_root)
    return time.monotonic() - start


def main(argv) -> int:
    repo_root = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[2]
    rounds = int(argv[2]) if len(argv) > 2 else 6
    cold_seconds(repo_root, 8)  # warm the git object cache once, discarded
    samples = {c: [] for c in COUNTS}
    for r in range(rounds):
        order = COUNTS[r % 3:] + COUNTS[:r % 3]
        for c in order:
            t = cold_seconds(repo_root, c)
            samples[c].append(t)
            print(json.dumps({"workers": c, "round": r, "seconds": round(t, 4)}))
    for c in COUNTS:
        print(json.dumps({"summary": c, "median": round(statistics.median(samples[c]), 4), "max": round(max(samples[c]), 4), "n": len(samples[c])}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
