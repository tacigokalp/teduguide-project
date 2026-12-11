"""Score the language chain on data/eval/nlp_queries.csv (C-11, EVAL-NLP-001).

Run from the backend folder with the virtual environment on:
    python ../tools/eval_nlp.py                 # print the score
    python ../tools/eval_nlp.py --write         # also write docs/nlp-eval.md
    python ../tools/eval_nlp.py --show-all      # list every question with its result
Exit code 1 when a hard rule fails: a hallucination, or intent accuracy below the target.
"""

import argparse
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.nlp.evalset import (
    DEFAULT_CAMPUS,
    DEFAULT_CSV,
    load_campus,
    load_rows,
    render_markdown,
    run_all,
    score,
)

TARGET_INTENT_ACCURACY = 0.95


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    parser.add_argument("--campus", type=Path, default=DEFAULT_CAMPUS)
    parser.add_argument("--write", action="store_true", help="write docs/nlp-eval.md")
    parser.add_argument("--show-all", action="store_true")
    args = parser.parse_args()

    rows = load_rows(args.csv)
    results = run_all(rows, load_campus(args.campus))
    result = score(results)
    report = render_markdown(result, results, datetime.now().strftime("%Y-%m-%d"))

    if args.show_all:
        for r in results:
            mark = "ok " if r in results and r not in result.failures else "BAD"
            print(f"{mark} [{r.row.lang}/{r.row.category}] {r.row.query!r} -> {r.intent} "
                  f"{r.room or r.person or r.facility} verified={r.verified}")  # fmt: skip
    print(report)
    if args.write:
        out = ROOT / "docs" / "nlp-eval.md"
        out.write_text(report, encoding="utf-8")
        print(f"written: {out}")
    ok = result.hallucination_rate == 0 and result.intent_accuracy >= TARGET_INTENT_ACCURACY
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
