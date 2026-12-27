// Optional: Playwright with Chromium or BROWSER_CHANNEL=chrome.
// Benchmark the same interactions in a current or previously built Rankfall HTML app.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { parseJSONL } from '../src/index.js';

const count = Number(process.argv[2] ?? 10000);
if (!Number.isInteger(count) || count < 100 || count > 100000) throw Error('Use 100 to 100000 rows');
const app = readFileSync(process.argv[3] ?? new URL('../docs/index.html', import.meta.url), 'utf8');
const fixture = parseJSONL(readFileSync(new URL('../examples/demo.jsonl', import.meta.url), 'utf8'));
const rows = Array.from({ length: count }, (_, i) => {
  const { query, slice, relevant, baseline, candidate } = fixture[i % fixture.length];
  return { id: 'q' + i, query, slice, relevant, baseline, candidate };
});
const payload = JSON.stringify({
  rows,
  options: { k: 5, metric: 'ndcg', samples: 0, seed: 42, maxMissing: 0, minSliceSize: 1 },
  meta: { baseline: 'A', candidate: 'B', demo: true },
}).replaceAll('<', '\\u003c');
const html = app.replace(
  /(<script type="application\/json" id="dataset">)[^<]*(<\/script>)/,
  (_, open, close) => open + payload + close
);
assert.notEqual(app, html);
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
const dir = mkdtempSync(join(tmpdir(), 'rankfall-timing-'));
try {
  const path = join(dir, 'bench.html');
  writeFileSync(path, html);
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, offline: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(path).href);
  const result = await page.evaluate(() => {
    // Measure event dispatch, synchronous render, and layout. Exclude page load and painting.
    function measure(fn) {
      const batches = [];
      for (let i = 0; i < 9; i++) {
        const start = performance.now();
        for (let j = 0; j < 10; j++) {
          fn(j);
          document.body.getBoundingClientRect();
        }
        if (i >= 2) batches.push((performance.now() - start) / 10);
      }
      return Number(batches.sort((a, b) => a - b)[3].toFixed(3));
    }
    const click = (s) => document.querySelector(s).click();
    const initial = document.querySelector('.idline').textContent;
    const next = measure(() => click('[data-act=item-next]'));
    if (document.querySelector('.idline').textContent === initial) throw Error('Navigation did not advance');
    click('nav [data-view=insights]');
    const slider = document.querySelector('#replay');
    const slide = measure((j) => {
      slider.value = String(5 + (j % 5));
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    if (!document.querySelector('#replay-results').textContent.includes('K = 9'))
      throw Error('Replay did not change');
    return { nextQueryMs: next, depthChangeMs: slide };
  });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), queries: count, ...result }));
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
