# How Rankfall scores a change

[Back to the project](../README.md) · [Worked experiment](scifact.md)

## Evaluation population

A query is the unit of observation. In paired JSONL, every row contributes once. In separate files, the qrels define the query set. Additional run queries are counted and ignored. A missing query on one side gets an empty ranking on that side for scoring. A query missing from both sides still contributes once to the missing-query count. An explicit empty array or empty JSON score map is present, with zero results.

Query IDs and document IDs are nonempty strings. Case and leading zeros matter. Grades must be nonnegative integers and each query must have at least one positive grade. Map dataset-specific labels such as −1 to your chosen unjudged policy before importing. Rankfall rejects duplicate query rows and repeated document IDs within a ranking or a row-based qrels file. JSON object keys must be unique at the source. The JavaScript JSON parser keeps the last value for duplicate object keys.

A grade of zero denotes a known nonrelevant document. Absent judgments count as zero gain and contribute to the unjudged count. Only supplied results inside K contribute to coverage. Incomplete judgments can underestimate the value of a new retriever.

## File conventions

Read UTF-8 text. An initial BOM and blank lines are accepted.

| File | Fields |
|---|---|
| Paired JSONL | `id`, `relevant` map, `baseline` and `candidate` ordered arrays. Optional `query`, `slice`, `titles` |
| TREC qrels | `qid iteration docid grade` |
| BEIR qrels | `query-id corpus-id score`, with or without that header |
| TREC run | `qid Q0 docid rank score tag` |
| Nested JSON | `{"qid":{"docid":numericValue}}` for judgments or run scores |
| Queries JSONL | `{"_id":"qid","text":"question","slice":"group"}`. Also accepts `id` and `query` |

Paired arrays preserve their supplied order. TREC and JSON runs are sorted by descending numeric score, then descending document ID in JavaScript string order. The TREC rank column is informational. For score ties involving non-ASCII IDs, prefer paired input to preserve an external evaluator's exact ordering. One query belongs to one slice, defaulting to `Other`. Rankings should refer to the same evaluation units. Map changing chunk IDs to stable document IDs and deduplicate before evaluation if necessary.

See the [BEIR data loader](https://github.com/beir-cellar/beir/blob/main/beir/datasets/data_loader.py) and [NIST trec_eval](https://github.com/usnistgov/trec_eval) for related formats.

## Metrics

Use one-based ranks. For a query, let `g(d)` be a document's labeled grade, `P` the number of positive judgments, and `h` the number of positive results in the top K.

| Metric | Per-query expression |
|---|---|
| nDCG@K | Sum of `g(d) / log2(rank(d) + 1)` over top K, divided by the same sum for the ideal ranking of all judged documents truncated at K |
| Recall@K | `h / P` |
| Reciprocal rank@K | `1 / first_positive_rank` if that rank is within K, zero otherwise |
| Hit@K | 1 if `h > 0`, zero otherwise |

The report uses the arithmetic mean of per-query values. MRR is mean reciprocal rank. nDCG uses **linear gain**. Short rankings still use the full ideal denominator at K. Every score delta is candidate minus baseline. A difference within 1e−12 of zero counts as a tie. Minimum-delta gates allow the same tolerance.

For any positive document, define its normalized contribution as discounted gain divided by the query's ideal DCG. A rank outside K or an absent result contributes zero. The sum of candidate contributions minus baseline contributions equals that query's nDCG delta. The evidence panel always explains nDCG, even when another metric is selected.

## Checks, uncertainty and replay

A **lost hit** is a query with baseline Hit@K = 1 and candidate Hit@K = 0. A new hit elsewhere cannot cancel it. The missing check counts queries absent from either run. The optional global and slice gates use the selected primary metric. Slices below the configured minimum size are excluded from the slice gate. An enabled slice gate with zero eligible slices fails explicitly.

The global interval uses a seeded paired percentile bootstrap. For each replicate, sample N query differences with replacement and compute their mean. The 2.5th and 97.5th percentiles use linear interpolation between sorted replicates. The default is 1,000 replicates with seed 42. Repeated runs require the same input order, settings and data. The interval is unavailable for fewer than two queries or when sampling is disabled.

The design assumes independently sampled queries. Repeated user sessions, near-duplicate questions and small slices deserve separate treatment. Intervals do not account for repeated tuning, multiple comparisons or judge uncertainty. They do not control the release decision.

**Depth sensitivity** changes K on both sides and recomputes the metrics. **Candidate replay** holds baseline K and the lost query set fixed. For each lost query, locate the first positive document in the supplied candidate ranking. The initial depth is the smallest depth at least K recovering every observable loss up to 1,000. If there is no such hit, the initial depth stays at K. For a trial depth D, the number of extra document slots across all queries is

```text
sum over queries q of min(D, candidate_length[q]) - min(K, candidate_length[q])
```

Short candidate lists can hide recoverable results and underestimate costs. This calculation measures retrieved slots, including repeated documents across queries. It does not estimate wall time, token counts, reranking quality or final answer accuracy.

## Candidate depth budgets

In **Insights**, enter the maximum number of extra document slots you can read across the entire batch. The app picks one candidate depth for all queries. It maximizes the number of original lost hits recovered, breaking ties in favor of the smallest depth. Selecting **Inspect unresolved** opens just the outstanding queries with the original scores and cutoffs.

```js
import { evaluate, recoveryCurve } from './src/index.js';

const curve = recoveryCurve(evaluate(rows, { k: 5 }));
const chosen = curve.withinBudget(300);
console.table(chosen.milestones);
console.log(chosen.target, chosen.extraDocuments, chosen.remaining);
```

The index counts candidate list lengths and the first positive rank of each lost query. Moving from depth D−1 to D adds one document for each ranking of length at least D. Cumulative counts give constant-time lookups via `curve.at(D)`. A binary search over the depths that add recoveries answers a budget query. Construction scans each list length once and searches the lost rankings for their first hit, then computes at most 1,000 depth points. Rebuild the index when the inputs or K change.

In the [SciFact experiment](scifact.md), budgets of 300 and 599 both select K=6 and recover four losses. A budget of 600 selects K=7 and recovers all five. Truncated lists can understate the extra retrieval required in production. Validate any proposed setting against a held-out sample and your actual serving constraints.

## Operating envelope

The core loads rankings into memory. Keep only the depth needed for the largest planned cutoff and replay experiment. K ranges from 1 to 1,000. The flow graph draws up to 100 positions. Numeric evidence and scores use the requested cutoff. A CLI job exceeding 100 million bootstrap draws must reduce `--samples` or set it to 0. Browser imports above 100,000 queries disable bootstrapping. Very large exports can exceed browser or Node memory limits.

The HTML report includes the normalized paired inputs, options and run names. It recomputes metrics on open and uses a hash-bound inline script with no external assets. Editing settings changes in-memory state. Export another HTML file to persist the current options. Clicking **Import** starts a new comparison with the current K and metric, default sampling and only the missing-query gate. The query table filters inspection and JSONL selection. It does not change the global population.

### Masked exports

The `--mask` flag and the export dialog use the same aliasing function. It runs after sorting, removes query and title text, and assigns sequential aliases to queries, document IDs and slice labels. Run labels become `Baseline` and `Candidate`. Repeated document IDs keep the same alias within an export. The mapping is discarded. Aliases are order-dependent and should not be joined across separate input files.

This feature preserves rank paths, counts, relevance grades, group membership, ordering and thresholds. Patterns may still identify a dataset. The original local inputs remain unchanged. Review files and paths before sharing.

## Local timing example

`node scripts/bench.js 10000` on Windows x64, Node 26.13.0, Intel Core Ultra 9 290HX Plus. A synthetic repetition of the fixture gives 10,000 unique IDs, ten ranked documents per side, five slices and K=5. The timing harness warms up once and reports the median of five subsequent calls per operation.

| Operation | Median |
|---|---:|
| Parse and validate paired JSONL | 24.0 ms |
| Validate, score, group and check, sampling disabled | 24.3 ms |
| Same calculation with 1,000 bootstrap replicates | 36.7 ms |
| Serialize standalone HTML with sampling disabled | 4.6 ms |

These are local in-memory measurements, with separate stages rather than end-to-end latency. They exclude retrieval, startup, disk writes and rendering in a browser. Repeated shapes and short IDs favor this fixture. Benchmark your own ranking lengths and hardware before setting a CI time budget.

### Browser interaction benchmark

On the same Windows machine, headless Chrome 159 processed 50,000 synthetic queries at K=5, with ten results on each side. With the optional Playwright browser setup from the [README](../README.md), run `node scripts/bench-browser.js 50000`. A second argument can point to an earlier trusted copy of `docs/index.html`.

| Interaction | [Previous app](https://github.com/sk18054582708-ai/rankfall/commit/79d0deeddd6e8a118b458d3a89efe6a65fb9fef6) | 1.1.0 |
|---|---:|---:|
| Select next query | 9.70 ms | 0.83 ms |
| Move candidate depth slider | 0.54 ms | 0.15 ms |

Numbers are medians of seven batches of ten interactions after two warm-up batches, divided by ten. They include synchronous event handling and forced layout. They exclude page load, painting, network access and retrieval. The query table now reuses its existing sort order and only rebuilds rows on page transitions or list changes. Slider moves reuse the depth index.
