import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, explain, sweep, recovery, toReport, optionsFor } from '../src/index.js';

const row = (id, data = {}) => ({ id, relevant: { a: 1 }, baseline: ['a'], candidate: ['x', 'a'], ...data });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test('nDCG uses linear gain and the ideal top K even for short lists', () => {
  const data = row('q', { relevant: { a: 3, b: 1, c: 2 }, baseline: ['b', 'a'], candidate: ['a'] });
  const { a, b } = evaluate([data], { k: 2 }).items[0];
  const ideal = 3 + 2 / Math.log2(3);
  close(a.ndcg, (1 + 3 / Math.log2(3)) / ideal);
  close(b.ndcg, 3 / ideal);
  close(a.recall, 2 / 3);
  close(b.recall, 1 / 3);
  assert.equal(b.hit, 1);
});

test('reciprocal rank, recall and hit rate have different denominators', () => {
  const data = row('q', { relevant: { a: 1, b: 3, c: 1, x: 0 } });
  const [x] = evaluate([data], { k: 2 }).items;
  close(x.b.mrr, 0.5);
  close(x.b.recall, 1 / 3);
  assert.equal(x.b.hit, 1);
  assert.equal(x.b.unjudged, 0);
  const [cut] = evaluate([data], { k: 1 }).items;
  assert.equal(cut.b.mrr, 0);
  assert.equal(cut.lost, true);
});

test('macro average retains missing and empty queries, counts missing once per query', () => {
  const missing = { id: 'm', relevant: { a: 2 } };
  const result = evaluate([row('q'), row('e', { candidate: [] }), missing]);
  assert.equal(result.passed, false);
  assert.equal(result.summary.n, 3);
  assert.equal(result.summary.missing, 1);
  assert.equal(result.summary.coverage.baseline.missing, 1);
  assert.deepEqual(result.summary.coverage.candidate, { missing: 1, empty: 1, unjudged: 1, retrieved: 2 });
  close(result.summary.scores.hit.candidate, 1 / 3);
  close(result.summary.scores.hit.baseline, 2 / 3);
  assert.equal(evaluate([missing], { maxMissing: 1 }).passed, true);
  assert.equal(evaluate([row('e', { candidate: [] })]).passed, true);
});

test('new hits cannot cancel lost hits in a count gate', () => {
  const r = evaluate([row('a'), row('b', { candidate: ['a'], baseline: [] })], {
    k: 1,
    maxLost: 0,
    minDelta: 0,
  });
  assert.equal(r.summary.lost, 1);
  assert.equal(r.summary.gained, 1);
  assert.equal(r.summary.scores.hit.delta, 0);
  assert.equal(r.passed, false);
  assert.equal(r.checks.find((c) => c.rule === 'minDelta').passed, true);
});

test('metric selection affects gates and interval, not loss counts', () => {
  const rows = [row('1'), row('2')];
  const recall = evaluate(rows, { metric: 'recall', minDelta: 0 });
  const ndcg = evaluate(rows, { minDelta: 0 });
  assert.equal(recall.passed, true);
  assert.equal(ndcg.passed, false);
  assert.equal(recall.interval.metric, 'recall');
  assert.equal(recall.summary.lost, ndcg.summary.lost);
  assert.equal(recall.interval.low, 0);
});

test('slice threshold applies at exact minimum size and fails if no slice qualifies', () => {
  const rows = [
    row('a', { slice: '__proto__' }),
    row('b', { slice: 'y', candidate: ['a'] }),
    row('c', { slice: 'y', candidate: ['a'] }),
  ];
  const opts = { minSliceDelta: -0.1 };
  const all = evaluate(rows, opts);
  assert.equal(all.slices[0].name, '__proto__');
  assert.equal(all.passed, false);
  assert.equal(evaluate(rows, { ...opts, minSliceSize: 2 }).passed, true);
  const none = evaluate(rows, { ...opts, minSliceSize: 3 });
  assert.equal(none.passed, false);
  assert.equal(none.checks.at(-1).value, null);
});

test('bootstrap is paired, deterministic and optional', () => {
  const rows = [row('q'), row('b', { candidate: [] }), row('c', { candidate: ['a'] })];
  const one = evaluate(rows, { seed: 0, samples: 200 });
  assert.deepEqual(one.interval, evaluate(rows, { seed: 0, samples: 200 }).interval);
  assert.ok(one.interval.low <= one.summary.scores.ndcg.delta);
  assert.ok(one.interval.high >= one.summary.scores.ndcg.delta);
  assert.equal(evaluate(rows, { samples: 0 }).interval, null);
  assert.equal(evaluate([rows[0]]).interval, null);
  const matched = rows.map((r) => ({ ...r, baseline: r.candidate }));
  const { low, high } = evaluate(matched).interval;
  assert.equal(low, 0);
  assert.equal(high, 0);
});

test('document impacts sum to delta under random rankings, grades and cutoffs', () => {
  let seed = 987;
  function next() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const docs = Array.from({ length: 12 }, (_, i) => 'd' + i);
  const permute = () =>
    docs
      .map((id) => [next(), id])
      .sort((a, b) => a[0] - b[0])
      .slice(0, Math.floor(next() * 13))
      .map((x) => x[1]);
  for (let i = 0; i < 400; i++) {
    const relevant = Object.fromEntries(docs.map((d) => [d, Math.floor(next() * 4)]));
    relevant.d1 = 2;
    const r = row(String(i), { relevant, baseline: permute(), candidate: permute() });
    const k = Math.floor(next() * 14) + 1;
    const details = explain(r, k);
    const { a, b, delta } = evaluate([r], { k }).items[0];
    close(
      details.reduce((s, d) => s + d.contribution, 0),
      delta.ndcg
    );
    for (const scores of [a, b])
      for (const key of ['ndcg', 'mrr', 'recall', 'hit'])
        assert.ok(scores[key] >= 0 && scores[key] <= 1 + 1e-12);
  }
});

test('recovery freezes baseline and counts extra documents for all queries', () => {
  const rows = [
    row('a'),
    row('b', { candidate: ['x', 'b', 'a'] }),
    row('c', { candidate: [] }),
    row('d', { baseline: [], candidate: ['x', 'y', 'z', 'a'] }),
  ];
  const r = evaluate(rows, { k: 1, maxLost: 0 });
  const plan = recovery(r);
  assert.deepEqual([plan.target, plan.lost, plan.recovered, plan.remaining], [3, 3, 2, 1]);
  assert.equal(plan.shortLists, 2);
  assert.equal(plan.extraDocuments, 5);
  assert.equal(plan.meanExtra, 1.25);
  assert.equal(recovery(r, 1).recovered, 0);
  assert.equal(recovery(r, 2).recovered, 1);
  assert.throws(() => recovery(r, 0), /Recovery depth/);
  assert.equal(r.passed, false);
  assert.deepEqual(toReport(r).recovery, plan);
});

test('unavailable results do not imply recoverable hits', () => {
  const data = row('q', { candidate: [...Array.from({ length: 1000 }, (_, i) => String(i)), 'a'] });
  const plan = recovery(evaluate([data]));
  assert.equal(plan.target, 5);
  assert.equal(plan.remaining, 1);
  assert.equal(plan.cases[0].firstRank, 1001);
});

test('sweep agrees with full scoring at each cutoff without mutating inputs', () => {
  const rows = [row('1'), row('2', { candidate: ['c', 'a'] })];
  const before = structuredClone(rows);
  for (const { k, ...stats } of sweep(rows, [1, 2, 3, 10]))
    assert.deepEqual(stats, evaluate(rows, { k }).summary);
  assert.deepEqual(rows, before);
});

test('invalid thresholds and option typos are rejected', () => {
  for (const opts of [
    { k: 0 },
    { k: 1.5 },
    { k: 1001 },
    { samples: 20 },
    { seed: -1 },
    { maxLost: -1 },
    { minDelta: Infinity },
    { minSliceDelta: -1.1 },
    { metric: 'constructor' },
    { maxlost: 3 },
    { minSliceSize: 0 },
  ])
    assert.throws(() => optionsFor(opts));
});
