import { readFileSync, writeFileSync } from 'node:fs';
import { parseJSONL, evaluate, renderHTML } from '../src/index.js';

const target = new URL('../docs/index.html', import.meta.url);
const rows = parseJSONL(readFileSync(new URL('../examples/demo.jsonl', import.meta.url), 'utf8'));
const site = renderHTML(evaluate(rows, { maxLost: 0, minSliceDelta: -0.05 }), {
  baseline: 'BM25',
  candidate: 'Hybrid v2',
  extras: [0, 0],
  demo: true,
});
if (process.argv.includes('--check')) {
  if (site !== readFileSync(target, 'utf8').replaceAll('\r\n', '\n'))
    throw Error('Demo is stale. Run npm run build.');
} else writeFileSync(target, site);
