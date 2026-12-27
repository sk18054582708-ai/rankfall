"""Bridge Python score dictionaries to the local Rankfall CLI (Node 20+, Python 3.9+)."""
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Optional


def compare(qrels: dict, baseline: dict, candidate: dict, queries: Optional[dict] = None,
            *, out="reports", k=5, metric="ndcg", max_lost=None, min_delta=None):
    """Return a report dict and write index.html etc. to out. Gate failures set report['passed']."""
    cli = Path(__file__).resolve().parents[1] / "bin" / "rankfall.js"
    destination = Path(out).resolve()
    cmd = ["node", str(cli), "compare", "--out", str(destination), "--k", str(k), "--metric", metric]
    if max_lost is not None:
        cmd.extend(["--max-lost", str(max_lost)])
    if min_delta is not None:
        cmd.extend(["--min-delta", str(min_delta)])
    with TemporaryDirectory(prefix="rankfall-") as tmp:
        for name, scores in (("qrels", qrels), ("baseline", baseline), ("candidate", candidate)):
            path = Path(tmp) / (name + ".json")
            path.write_text(json.dumps(scores, allow_nan=False), encoding="utf-8")
            cmd.extend(["--" + name, str(path)])
        if queries:
            path = Path(tmp) / "queries.jsonl"
            with path.open("w", encoding="utf-8") as handle:
                for qid, text in queries.items():
                    print(json.dumps({"_id": str(qid), "text": text}), file=handle)
            cmd.extend(["--queries", str(path)])
        process = subprocess.run(cmd, capture_output=True, encoding="utf-8", errors="replace")
        if process.returncode not in (0, 1) or process.stderr:
            raise RuntimeError(process.stderr.strip() or f"Rankfall exited {process.returncode}")
    report = json.loads((destination / "report.json").read_text(encoding="utf-8"))
    if report["passed"] != (process.returncode == 0):
        raise RuntimeError("Report does not match CLI status")
    return report
