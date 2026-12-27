// Optional development test. Requires playwright plus Chromium, or set BROWSER_CHANNEL=chrome.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluate, parseJSONL, renderHTML } from '../src/index.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
const dir = mkdtempSync(join(tmpdir(), 'rankfall-browser-'));
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  const rows = parseJSONL(readFileSync(new URL('../examples/demo.jsonl', import.meta.url), 'utf8'));
  const result = evaluate(rows, { maxLost: 0, minSliceDelta: -0.05 });
  const start = join(dir, 'start.html');
  writeFileSync(start, renderHTML(result, { demo: true, baseline: 'BM25', candidate: 'Hybrid v2' }));
  await page.goto(pathToFileURL(start).href);
  const element = (s) => page.locator(s).first();
  const click = (s) => element(s).click();
  const body = (s) => element(s).innerText();
  async function download(type, mask = false) {
    await click('[data-act=export]');
    if (mask) await page.check('#mask');
    const pending = page.waitForEvent('download');
    await click('[data-download=' + type + ']');
    const dest = join(dir, 'export-' + type + (mask ? '-masked' : ''));
    const file = dest + (type === 'html' ? '.html' : '');
    await (await pending).saveAs(file);
    return file;
  }
  assert.equal(await body('h1'), 'Retrieval comparison');
  assert.equal(await body('.question'), rows[0].query);
  assert.match(await body('.status'), /2 checks/);
  await click('[data-doc="0"]');
  assert.match(await body('.doc-hint'), /Rotate API keys/);
  await click('[data-filter=lost]');
  assert.equal(await page.locator('.qrow').count(), 2);
  await page.keyboard.press('j');
  assert.equal(await body('.question'), rows[1].query);
  const selected = parseJSONL(readFileSync(await download('case'), 'utf8'));
  assert.deepEqual(selected, [rows[1]]);
  await click('[data-k="7"]');
  assert.equal(await page.inputValue('#cutoff'), '7');
  assert.equal(await body('.question'), rows[1].query);
  await page.selectOption('#cutoff', '5');
  await page.fill('#search', 'invoices');
  assert.ok((await body('.question')).includes('invoices'));
  await page.fill('#search', 'no_such_query');
  await click('[data-act=clear]');
  await click('[data-act=page-next]');
  assert.match(await body('.pager'), /8–14/);
  await page.keyboard.press('k');
  assert.match(await body('.pager'), /1–7/);
  await page.keyboard.press('j');
  assert.equal(await page.locator('.qrow.chosen').count(), 1);
  assert.equal(await page.locator('.qrow.chosen .qtitle').innerText(), await body('.question'));
  await click('[data-metric=recall]');
  assert.match(await body('.table-head'), /Recall/);
  await click('[data-metric=ndcg]');
  await click('[data-view=insights]');
  await page.locator('#replay').fill('5');
  assert.match(await body('#replay-results'), /0 \/ 2/);
  await page.locator('#replay').fill('7');
  assert.match(await body('#replay-results'), /2 \/ 2/);
  assert.equal(await page.locator('[data-depth]').count(), 3);
  await page.fill('#budget', '60');
  await click('#budget-form button');
  assert.equal(await page.inputValue('#replay'), '6');
  assert.equal(await page.locator('.steps button[aria-pressed=true]').getAttribute('data-depth'), '6');
  assert.match(await body('#replay-results'), /1 \/ 2/);
  await click('[data-jump=remaining]');
  assert.equal(await page.locator('.qrow').count(), 1);
  assert.equal(await body('.question'), rows[1].query);
  assert.equal(await page.inputValue('#cutoff'), '5');
  await click('.replay-note button');
  assert.equal(await page.inputValue('#replay'), '6');
  await click('[data-depth="7"]');
  assert.equal(await page.inputValue('#budget'), '');
  assert.equal(await page.locator('[data-jump=remaining]').count(), 0);
  await page.fill('#budget', '0');
  await click('#budget-form button');
  assert.equal(await page.inputValue('#replay'), '5');
  await page.setViewportSize({ width: 360, height: 820 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1366, height: 900 });
  await click('[data-group="0"]');
  assert.equal(await page.inputValue('#slice'), 'API');
  const subset = readFileSync(await download('filtered'), 'utf8');
  assert.equal(parseJSONL(subset).length, 12);
  await click('[data-view=checks]');
  await page.fill('[name=maxLost]', '3');
  await page.fill('[name=minSliceDelta]', '');
  await click('#gates button');
  assert.match(await body('.status'), /passed/);
  await click('[data-act=lang]');
  assert.equal(await body('h1'), '上线门禁');
  await click('[data-act=import]');
  await page.fill('textarea', 'oops');
  await click('#import-form button[type=submit]');
  await page.waitForSelector('.error:not(:empty)');
  const unusual = {
    id: '<q>',
    query: '</script><div id="injected">text & $</div>',
    relevant: { 'd<1>': 1 },
    baseline: ['d<1>'],
    candidate: [],
  };
  await page.fill('textarea', JSON.stringify(unusual));
  await click('#import-form button[type=submit]');
  await page.waitForSelector('.question');
  assert.equal(await body('.question'), unusual.query);
  assert.equal(await page.locator('#injected').count(), 0);
  const json = JSON.parse(readFileSync(await download('json'), 'utf8'));
  assert.equal(json.queries[0].query, unusual.query);
  assert.equal(json.queries.length, 1);
  assert.equal(json.summary.lost, 1);
  await click('[data-view=insights]');
  assert.equal(await page.inputValue('#budget'), '');
  assert.equal(await page.locator('[data-depth]').count(), 1);
  await click('nav [data-view=compare]');
  const maskedCase = parseJSONL(readFileSync(await download('case', true), 'utf8'));
  assert.equal(maskedCase[0].id, 'q-1');
  const maskedHTML = await download('html', true);
  assert.ok(!readFileSync(maskedHTML, 'utf8').includes('injected'));
  const maskedJson = JSON.parse(readFileSync(await download('json', true), 'utf8'));
  assert.deepEqual(maskedJson.summary, json.summary);
  assert.equal(maskedJson.queries[0].query, 'q-1');
  const exported = await download('html');
  await page.goto(pathToFileURL(maskedHTML).href);
  assert.equal(await body('.question'), 'q-1');
  assert.ok(!readFileSync(exported, 'utf8').includes(rows[0].query));
  await page.goto(pathToFileURL(exported).href);
  assert.equal(await body('.question'), unusual.query);
  assert.equal(await body('h1'), '检索对比');
  await click('[data-act=import]');
  await click('[data-mode=runs]');
  for (const [name, contents] of Object.entries({
    qrels: 'q 0 d 1',
    baseline: 'q Q0 d 1 1 x',
    candidate: '{"q":{"x":3}}',
  }))
    await page.setInputFiles('input[name=' + name + ']', {
      name: name + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(contents),
    });
  await click('#import-form button[type=submit]');
  await page.waitForSelector('dialog', { state: 'hidden' });
  assert.equal(await body('.question'), 'q');
  assert.equal(await page.locator('.slot').count(), 2);
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      String(width)
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    'Browser checks passed: navigation, cutoffs, replay, gates, both imports, four exports, local reopen, responsive widths, no HTTP requests.'
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
