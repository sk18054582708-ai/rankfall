# When a better mean hides five lost hits

[Rankfall](../README.md) · [Metric definitions](methods.md)

A documentation search team might boost title terms to favor exact matches. What would that change do to the evidence available to a downstream model?

We ran a small controlled experiment on the [BEIR distribution of SciFact](https://github.com/beir-cellar/beir/wiki/Datasets-available). It has 5,183 documents and 300 test queries. The [original SciFact paper](https://aclanthology.org/2020.emnlp-main.609/) describes the task and annotation process. The results here come from the included local implementation.

## One change to the index

The baseline indexes the title once and the abstract once. The candidate repeats the title four times and keeps the abstract unchanged. Both use lowercase ASCII alphanumeric tokens, distinct query terms, positive BM25 IDF, k1 = 1.2, b = 0.75 and up to 30 results per query. Repetition changes both term frequency and length normalization. This is a simple lexical ablation, with no training or model API.

| Metric | Baseline | Title ×4 | Change | Better / Same / Worse |
|---|---:|---:|---:|---:|
| nDCG@5 | 0.6385 | 0.6406 | +0.0022 | 19 / 264 / 17 |
| Recall@5 | 0.7243 | 0.7159 | −0.0083 | 3 / 292 / 5 |
| MRR@5 | 0.6188 | 0.6236 | +0.0047 | 18 / 265 / 17 |
| Hit rate@5 | 0.7467 | 0.7400 | −0.0067 | 3 / 292 / 5 |

Changes are computed before rounding. The paired 95% bootstrap interval for ΔnDCG@5 is **[−0.0112, +0.0154]**, using 1,000 resamples with seed 42. The data leave the direction of the population mean uncertain.

## What the failures have in common

| Query ID | First relevant rank in baseline | First relevant rank in candidate |
|---|---:|---:|
| 324 | 5 | 6 |
| 768 | 4 | 6 |
| 830 | 5 | 7 |
| 1020 | 2 | 6 |
| 1021 | 2 | 6 |

At K=5, the baseline had 224 hit queries and the candidate had 222. The net change of two conceals five lost hits and three gains. In the candidate replay, K=6 recovers four losses with 300 extra document slots. K=7 recovers all five with 600 extra slots. The baseline remains at five.

In the generated report, open **Insights** and enter a total budget of **300**. **Find best K** selects K=6. Click **Inspect 1 unresolved** to go straight to query 830. The first labeled relevant document moved from #5 to #7, so even a budget of 599 slots leaves it out when the same depth must apply to every query.

| Query length in tokens | Queries | ΔnDCG@5 | Lost hits |
|---|---:|---:|---:|
| 1–8 | 67 | +0.0162 | 1 |
| 9–15 | 156 | +0.0045 | 1 |
| 16+ | 77 | −0.0148 | 3 |

The longer queries suggest a follow-up experiment. The slices are exploratory. The labels are sparse, with 1,265 of 1,500 baseline results and 1,267 candidate results unjudged. Treat these as changes in **labeled evidence**. This experiment does not justify automatically increasing production context depth.

## Reproduce it

Use Node.js 20+ and Python 3.9+. Obtain the [BEIR SciFact archive](https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip) under its dataset terms. Place `scifact.zip` in the repository root. The reference archive's MD5 from the BEIR table is `5f7d1de60b170fc8027bb7898e2efca1`. The archive and generated raw inputs are excluded from the project.

```sh
python examples/scifact.py scifact.zip reports/scifact.jsonl
node bin/rankfall.js compare reports/scifact.jsonl --baseline-name BM25 --candidate-name "Title x4" --k 5 --min-delta 0 --max-lost 0 --out reports/scifact
```

The mean check passes, the lost-hit gate fails and the CLI exits with code 1. Open `reports/scifact/index.html` and select **Lost hits**. The report in `reports/scifact/report.json` includes `recovery.cases`. Use **Insights** to replay other depths.

## Independent score check

For optional verification, install the reference package in a separate Python environment. The script truncates each run to K and assigns strictly descending scores to preserve the recorded ranks. It compares the four per-query values against `ndcg_cut`, `recall`, `recip_rank` and `success` at K = 1, 3, 5, 10 and 20.

```sh
python -m pip install pytrec-eval-terrier==0.5.11
python scripts/verify_trec.py reports/scifact.jsonl
python scripts/verify_trec.py examples/demo.jsonl
```

| Input | Values checked | Largest absolute error |
|---|---:|---:|
| SciFact, 300 queries × 2 runs × 4 metrics × 5 depths | 12,000 | 0 |
| Graded demo, 60 queries × 2 runs × 4 metrics × 5 depths | 2,400 | 1.11 × 10⁻¹⁶ |

These comparisons validate scoring on the supplied ordered lists. They do not validate BM25 against another engine, TREC tie-breaking, judgments, confidence intervals or release thresholds. The [Node tests](../test/) exercise those implementation boundaries separately where applicable.
