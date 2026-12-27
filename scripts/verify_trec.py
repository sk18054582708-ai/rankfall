"""Optional cross-check of paired JSONL scores using pytrec-eval-terrier."""
import argparse
import json
import math
import subprocess
from pathlib import Path

import pytrec_eval


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs", type=Path)
    parser.add_argument("--depths", nargs="+", type=int, default=[1, 3, 5, 10, 20])
    args = parser.parse_args()
    cli = Path(__file__).resolve().parents[1] / "bin" / "rankfall.js"
    with args.pairs.open(encoding="utf-8-sig") as handle:
        rows = [json.loads(line) for line in handle if line.strip()]
    qrels = {row["id"]: row["relevant"] for row in rows}
    for k in args.depths:
        cmd = ["node", str(cli), "compare", str(args.pairs), "--k", str(k), "--stdout", "--samples", "0"]
        report = json.loads(subprocess.check_output(cmd))
        computed = {q["id"]: q for q in report["queries"]}
        evaluator = pytrec_eval.RelevanceEvaluator(
            qrels, {f"ndcg_cut.{k}", f"recall.{k}", "recip_rank", f"success.{k}"}
        )
        names = {"ndcg": f"ndcg_cut_{k}", "recall": f"recall_{k}",
                 "mrr": "recip_rank", "hit": f"success_{k}"}
        maximum, comparisons = 0.0, 0
        for side, field in [("baseline", "a"), ("candidate", "b")]:
            # Truncate before using unbounded recip_rank. Strictly descending scores preserve order.
            run = {row["id"]: {doc: float(k - i) for i, doc in enumerate(row[side][:k])}
                   for row in rows}
            reference = evaluator.evaluate(run)
            for qid in qrels:
                for key, metric in names.items():
                    actual = computed[qid][field][key]
                    expected = reference[qid][metric]
                    maximum = max(maximum, abs(expected - actual))
                    comparisons += 1
                    if not math.isclose(actual, expected, abs_tol=1e-12, rel_tol=0):
                        raise ValueError((qid, key, k, side, expected, actual))
        print(f"K={k}: {comparisons} values checked, max absolute error {maximum:.3g}")


if __name__ == "__main__":
    main()
