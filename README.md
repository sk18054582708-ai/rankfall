# Rankfall

**Which searches broke when the average score went up?**

Compare two search or RAG retrievers, follow relevant documents through the rankings, and turn a lost hit into a reproducible test case. The interactive report is one offline HTML file. No hosted service, API keys or runtime packages.

**[Try the live demo](https://sk18054582708-ai.github.io/rankfall/)** · [简体中文](README.zh-CN.md) · [Offline app](docs/index.html) · [SciFact experiment](docs/scifact.md) · [Methods](docs/methods.md) · [GitHub Action](action.yml)

![Rankfall shows an API key guide falling from rank 1 to rank 6, just outside the top five.](docs/preview.png)

## A real example

On 300 SciFact test queries, giving titles extra weight raised mean nDCG@5 from **0.6385 to 0.6406**. Five searches lost every labeled hit in the top five. Three others gained a hit. A check on the mean alone would have passed.

All five losses had a relevant result at rank 6 or 7. Reading two more documents for every query would have recovered those hits at a cost of **600 additional results**. The paired 95% interval for the mean change includes zero. [Reproduce the experiment and inspect the five cases](docs/scifact.md).

## Try it in a minute

1. [Launch Rankfall](https://sk18054582708-ai.github.io/rankfall/) in your browser. For offline use, download the repository and open [`docs/index.html`](docs/index.html) locally.
2. Select **Lost hits**. Follow the red line for query Q-001. The relevant guide moved from #1 to #6.
3. Open **Insights**, enter **60** extra documents and click **Find best K**. With the baseline fixed at 5, candidate K=6 recovers one of two lost hits. Select **Inspect 1 unresolved** to see which one still fails.
4. Use **Import** to open your rankings. Use **Export** to save a single case, filtered JSONL, scores or a new standalone HTML report. Check **Remove text** to share a case using aliases.

The built-in 60-query example is synthetic. Its two failed checks are intentional. Use **中文** to switch the interface. Press `/` to search and `J` / `K` to move between queries.

<details>
<summary>View query outcomes, depth replay, slices and judgment coverage</summary>

![The insights screen compares retrieval depth and highlights the worst slice.](docs/insights.png)
</details>

## Use it in a pipeline

Run from the repository root with Node.js 20 or newer. No install step.

```sh
node bin/rankfall.js demo
node bin/rankfall.js compare examples/demo.jsonl --k 5 --max-lost 2 --min-delta 0
```

The first command writes a demo to `dist/`. The second writes four files to `reports/`. Use a different `--out` directory to keep previous results.

| File | Use |
|---|---|
| `index.html` | Explore results, switch metrics, inspect rank paths and edit thresholds locally |
| `summary.md` | Review aggregate scores, uncertainty, slices, gates and the worst query IDs |
| `report.json` | Read structured metrics, per-document contributions and recovery cases |
| `regressions.jsonl` | Replay queries with a negative primary-metric delta |

`compare` returns **0** when configured checks pass, **1** on failed checks and **2** on invalid input or usage. Reports are written on gate failure. `--stdout` emits just the JSON report. Run `node bin/rankfall.js --help` for all options.

**Sharing a bug report?** Use `--mask` to drop query and title text and replace query IDs, document IDs, slice labels and run names in all four artifacts. Rankings and grades remain visible. Check the output before sharing.

### Bring your own data

Use one JSON object per line. Document arrays are in best-first order. Use stable string IDs across both runs.

```json
{"id":"q1","query":"Rotate a key","slice":"API","relevant":{"guide":3,"faq":1},"baseline":["guide","faq","home"],"candidate":["home","faq","guide"],"titles":{"guide":"Rotation guide"}}
```

`query`, `slice` and `titles` are optional. Grades are nonnegative integers with at least one positive judgment per query. A missing ranking counts as zero and fails the default coverage gate. An explicit `[]` is a valid search returning no results. Unjudged documents receive zero gain. Changing chunk IDs between runs requires a shared evaluation ID mapping.

Already have TREC runs? The same command accepts BEIR qrels TSV and nested `{queryId: {docId: score}}` JSON files.

```sh
node bin/rankfall.js compare --qrels examples/trec/qrels.txt --baseline examples/trec/baseline.run --candidate examples/trec/candidate.run --queries examples/trec/queries.jsonl --k 1
```

### Choose what blocks a change

| Flag | Meaning |
|---|---|
| `--metric ndcg --k 5` | Default primary metric and cutoff. Also supports `recall`, `mrr` and `hit` |
| `--max-missing 0` | Default check. Reject a query missing from either run |
| `--max-lost 0` | Reject any query that had a hit and now has none at K |
| `--min-delta -0.01` | Allow at most one hundredth of absolute mean score loss |
| `--min-slice-delta -0.03 --min-slice-size 20` | Check every slice with at least 20 queries. Fail if none qualify |
| `--samples 1000 --seed 42` | Reproduce the paired bootstrap interval. Use `--samples 0` to skip it |

Only coverage is checked by default. Set explicit quality gates for release decisions. Intervals are descriptive. Gates use the observed score changes.

### GitHub Actions

The repository includes a JavaScript action. This example runs it from a local checkout of Rankfall. When using it from another repository, replace `./` with the published action's owner, repository and pinned revision.

```yaml
steps:
  - uses: actions/checkout@v6
  - uses: ./
    with:
      pairs: examples/demo.jsonl
      k: 5
      max_lost: 2
      min_delta: 0
```

The action writes a job summary with aggregate counts, exposes `passed`, `lost` and `delta` outputs, and leaves reports on the runner. It does not upload artifacts. See [the workflow](.github/workflows/ci.yml).

### Python notebooks

From the repository root, pass Python dictionaries with numeric scores. The standard-library bridge calls the local Node CLI and returns the JSON report, including failed checks.

```python
from examples.notebook import compare

report = compare(
    qrels={"q": {"guide": 2}},
    baseline={"q": {"guide": 1.0}},
    candidate={"q": {"home": 1.0, "guide": 0.8}},
    k=1, max_lost=0
)
print(report["passed"], report["recovery"]["target"])  # False 2
```

### JavaScript and TypeScript

```js
import { evaluate, explain, recovery } from './src/index.js';

const run = evaluate([
  {id: 'q', relevant: {a: 1}, baseline: ['a'], candidate: ['b', 'a']}
], { k: 1, maxLost: 0 });

console.log(run.passed, recovery(run).target);  // false 2
console.table(explain(run.items[0].row, 1));
```

For a fixed total document budget, use `recoveryCurve(run).withinBudget(300)`. It selects the smallest candidate depth that recovers the most original lost hits. Import `recoveryCurve` from `./src/index.js`. The JSON report includes `recovery.milestones` with costs at every depth where another query recovers. [How the budget is calculated](docs/methods.md#candidate-depth-budgets)

[Type declarations](src/index.d.ts) cover adapters, evaluation, reporting and replay. Use `npm pack` to build a portable local package.

## Verification and limits

- `npm test` runs the dependency-free Node tests. `npm run build` regenerates the offline app. `npm run bench` measures 10,000 synthetic queries.
- The [reference check](scripts/verify_trec.py) compares per-query scores with `pytrec-eval-terrier`. [Reproduction instructions](docs/scifact.md) include results at five cutoffs.
- [Browser smoke test](scripts/browser-smoke.js) uses optional Playwright and Chromium. Run `node scripts/browser-smoke.js` with Playwright available. Set `BROWSER_CHANNEL=chrome` to use installed Chrome.
- Evaluation is in memory and requires judgments. Retrieval quality alone cannot establish answer correctness or latency. Review unjudged coverage and missing runs before drawing conclusions.
- HTML and JSONL exports can contain queries, labels, IDs and titles. Keep private reports out of public repositories. The bundled demo contains synthetic text only.

[MIT license](LICENSE) · [Contributing](CONTRIBUTING.md)
