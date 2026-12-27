# Contributing

Use Node 20 or newer. The application and unit tests have no runtime package dependencies.

```sh
npm test
npm run build
node scripts/build-site.js --check
```

## Project map

- `src/inputs.js` normalizes paired rows, TREC files and score maps.
- `src/evaluate.js` computes query metrics, slices, bootstrap intervals and gates.
- `src/recovery.js` replays candidate depths while keeping baseline hits fixed.
- `src/serialize.js` defines the machine-readable report. Update `src/index.d.ts` for any API changes.
- `src/report.js` assembles HTML and Markdown. The static builder strips single-line imports and named function or constant exports from an explicit list of modules. Keep those modules free of Node APIs and global name collisions.
- `web/` contains the offline interface. Keep English and Chinese labels together and escape dynamic text. Reports must reopen without external scripts, fonts or network calls.
- `bin/` contains the command line and the GitHub Action. Both use the same settings and return codes.

Run `node scripts/make-demo.js` if you change the fictional fixture, then rebuild the demo. Commit `docs/index.html` when a change affects the interactive app. Keep private examples and real evaluation data outside `docs/`.

## Before opening a pull request

1. Include a minimal reproducible fixture for scoring or parser fixes. Synthetic data is best.
2. Add tests for both the expected path and the boundary case. For metrics, include a hand-calculated value or a comparison with a reference implementation.
3. For interface changes, run the optional browser test in an environment with Playwright and Chromium. `node scripts/browser-smoke.js` covers file imports, exports, keyboard navigation and the reopened report.
4. Describe any changes to input semantics, thresholds or the JSON contract.

When reporting an issue, include the version, command, platform and expected result. Remove confidential text, document IDs and internal URLs from shared samples.
