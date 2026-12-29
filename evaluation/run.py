"""Compare three rankers on fixed queries, without mutating the user's library."""

import json
import statistics
import tempfile
from pathlib import Path
from time import perf_counter

from traceops.agent import supported
from traceops.library import Encoder, Library

HERE = Path(__file__).parent


def evaluate(lib):
    cases = [line.split("\t") for line in (HERE / "questions.tsv").read_text("utf-8").splitlines()]
    summary = {}
    for mode in ("bm25", "dense", "hybrid"):
        reciprocal = []
        missed = []
        timing = []
        negatives = []
        accepted = []
        for question, expected in cases:
            start = perf_counter()
            hits = lib.search(question, 3, mode)
            timing.append(1000 * (perf_counter() - start))
            if expected == "-":
                negatives.append(not any(supported(h, question) for h in hits))
                continue
            pos = next((i for i, h in enumerate(hits, 1) if h["section"].startswith(expected)), None)
            reciprocal.append(1 / pos if pos else 0)
            accepted.append(
                any(supported(h, question) and h["section"].startswith(expected) for h in hits)
            )
            if pos != 1:
                missed.append({"q": question, "expected": expected, "rank": pos})
        summary[mode] = {
            "n": len(reciprocal),
            "hit1": reciprocal.count(1),
            "hit3": sum(r > 0 for r in reciprocal),
            "mrr3": round(statistics.mean(reciprocal), 4),
            "median_ms": round(statistics.median(timing), 2),
            "kept": sum(accepted),
            "rejected": sum(negatives),
            "unanswerable": len(negatives),
            "non_top1": missed,
        }
    return summary


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        library = Library(Path(directory) / "eval.db", Encoder())
        library.seed()
        report = evaluate(library)
        (HERE / "results.json").write_text(
            json.dumps(report, indent=2, ensure_ascii=False) + "\n", "utf-8"
        )
        for name, result in report.items():
            print(name, {k: v for k, v in result.items() if k != "non_top1"})
