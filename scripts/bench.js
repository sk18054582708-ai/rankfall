// Benchmark the public API. Parsing, bootstrap and HTML serialization are measured separately.
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { parseJSONL, evaluate, renderHTML } from '../src/index.js';

const count = Number(process.argv[2] ?? 10000);
if (!Number.isInteger(count) || count < 1 || count > 100000)
  throw Error('Pass a query count between 1 and 100000');
const fixture = parseJSONL(readFileSync(new URL('../examples/demo.jsonl', import.meta.url), 'utf8'));
const text = Array.from({ length: count }, (_, i) => {
  const { slice, baseline, candidate, relevant } = fixture[i % fixture.length];
  return JSON.stringify({ id: 'q' + i, slice, baseline, candidate, relevant });
}).join('\n');
function measure(label, fn) {
  const timings = [];
  let output;
  for (let i = 0; i < 6; i++) {
    const before = performance.now();
    output = fn();
    if (i) timings.push(performance.now() - before);
  }
  console.log(`${label}: ${timings.sort((a, b) => a - b)[2].toFixed(1)} ms median`);
  return output;
}
console.log(
  `Node ${process.version}, ${process.platform} ${process.arch}, ${count} synthetic queries at K=5 (10 results per side)`
);
const rows = measure('Parse and validate', () => parseJSONL(text));
const result = measure('Score, slice and check (including validation)', () => evaluate(rows, { samples: 0 }));
measure('Score, slice and check + 1000 bootstrap samples', () => evaluate(rows));
const html = measure('Serialize offline HTML', () => renderHTML(result, { baseline: 'A', candidate: 'B' }));
console.log(`HTML: ${Buffer.byteLength(html)} bytes`);
