import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJSONL, parseRuns, validateRows, evaluate } from '../src/index.js';

const input = { id: 'a', relevant: { a: 1 }, baseline: ['a'], candidate: [] };
const run = 'a Q0 d1 2 2 tag\na Q0 d2 1 1 tag';
const qrels = 'a 0 d1 2\na 0 d2 0';

test('accepts UTF-8 BOM, whitespace, Unicode and optional metadata', () => {
  const row = { ...input, id: '中文①', slice: '开发', query: '如何入门？', titles: { a: '教程' } };
  assert.deepEqual(parseJSONL('\uFEFF \r\n' + JSON.stringify(row) + '\r\n'), [row]);
});

test('JSONL reports physical line numbers and duplicate queries', () => {
  const line = JSON.stringify(input);
  assert.throws(() => parseJSONL(line + '\n\nBAD'), /Line 3/);
  assert.throws(() => parseJSONL(line + '\n' + line), /duplicate query/);
  assert.throws(() => parseJSONL('  \r\n'), /No queries/);
});

test('validation does not silently coerce malformed IDs, rankings or judgments', () => {
  for (const bad of [
    { id: 1 },
    { id: ' ' },
    { id: 'x\ny' },
    { relevant: { a: 0 } },
    { relevant: { a: -1 } },
    { relevant: { a: 1.2 } },
    { relevant: { a: '2' } },
    { relevant: [] },
    { candidate: [1] },
    { baseline: ['a', 'a'] },
    { titles: { a: 1 } },
    { slice: null },
    { candidate: null },
    { query: '' },
  ])
    assert.throws(() => validateRows([{ ...input, ...bad }]));
  assert.throws(() => validateRows([]));
});

test('TREC run scores override rank columns with descending document IDs for ties', () => {
  const candidate = 'a Q0 z 3 1.0 example\na Q0 y 2 1e0 example\na Q0 x 1 -1 example';
  const { rows } = parseRuns({ qrels, baseline: run, candidate });
  assert.deepEqual(rows[0].baseline, ['d1', 'd2']);
  assert.deepEqual(rows[0].candidate, ['z', 'y', 'x']);
  assert.equal(rows[0].query, 'a');
});

test('BEIR TSV, JSON queries and score maps align by qrels, preserving missing entries', () => {
  const data = parseRuns({
    qrels: 'query-id\tcorpus-id\tscore\n01\tdoc\t1\n02\tx\t1',
    baseline: '{"02":{"x":2},"03":{"d":3}}',
    candidate: '{"01":{"doc":1},"02":{}}',
    queries: '{"_id":"01","text":"Query text","slice":"News"}',
  });
  assert.deepEqual(data.extras, [1, 0]);
  assert.equal(data.rows[0].query, 'Query text');
  assert.equal(data.rows[0].slice, 'News');
  assert.ok(!Object.hasOwn(data.rows[0], 'baseline'));
  assert.deepEqual(data.rows[1].candidate, []);
  assert.equal(evaluate(data.rows).summary.missing, 1);
});

test('special object keys are document IDs, never inherited judgments', () => {
  const { rows } = parseRuns({
    qrels: '{"__proto__":{"constructor":1}}',
    baseline: '{"__proto__":{"__proto__":4}}',
    candidate: '{"__proto__":{"constructor":1}}',
  });
  const r = evaluate(rows);
  assert.equal(r.summary.gained, 1);
  assert.equal(r.summary.coverage.baseline.unjudged, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), rows);
});

test('rejects duplicate documents, malformed scores, invalid qrels and duplicate metadata', () => {
  for (const changes of [
    { qrels: qrels + '\na 0 d1 2' },
    { baseline: run + '\na Q0 d1 9 0 tag' },
    { candidate: '1 2 3' },
    { baseline: 'a Q0 d1 1 NaN x' },
    { candidate: '{"a":{"d":"1"}}' },
    { queries: '{"id":"s"}\n{"id":"s"}' },
    { qrels: 'a 0 b -1' },
    { qrels: '' },
  ])
    assert.throws(() => parseRuns({ qrels, baseline: run, candidate: run, ...changes }));
});
