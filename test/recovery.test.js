import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, recoveryCurve, recovery, toReport, renderMarkdown } from '../src/index.js';

function item(id, candidate) {
  return { id, baseline: ['a'], relevant: { a: 1 }, candidate };
}
const result = evaluate(
  [
    item('q1', ['b', 'a', 'c', 'd']),
    item('q2', ['b', 'a']),
    item('q3', ['x', 'b', 'd', 'a']),
    item('q4', []),
    item('q5', ['a', 'b', 'd']),
  ],
  { k: 1, maxLost: 0 }
);

test('minimal depth is chosen on plateaus; extra slots include successful and short rankings', () => {
  const curve = recoveryCurve(result);
  const plan = curve.at();
  assert.deepEqual(
    plan.milestones.map((s) => [s.target, s.recovered, s.extraDocuments, s.shortLists]),
    [
      [1, 0, 0, 1],
      [2, 2, 4, 1],
      [4, 3, 9, 3],
    ]
  );
  assert.equal(curve.withinBudget(3).target, 1);
  assert.equal(curve.withinBudget(4).target, 2);
  assert.equal(curve.withinBudget(8).target, 2);
  assert.equal(curve.withinBudget(9).target, 4);
  assert.equal(curve.withinBudget(99).remaining, 1);
  assert.equal(curve.at(3).extraDocuments, 7);
  assert.equal(curve.at(1000).extraDocuments, 9);
  assert.equal(curve.at(1000).shortLists, 5);
  assert.equal(result.passed, false);
});

test('invalid budgets and depths fail explicitly', () => {
  const curve = recoveryCurve(result);
  for (const v of [-1, null, Infinity, NaN, 0.2, '10', Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => curve.withinBudget(v), /Budget/);
  for (const v of [-1, null, 1.1, 1001, '2']) assert.throws(() => curve.at(v), /depth/);
});

test('missing, empty and clipped runs do not invent recoverable hits', () => {
  const curve = recoveryCurve(
    evaluate(
      [
        { id: 'missing', baseline: ['a'], relevant: { a: 1 } },
        item('empty', []),
        item('deep', [...Array.from({ length: 1000 }, (_, i) => String(i)), 'a']),
      ],
      { k: 5 }
    )
  );
  assert.equal(curve.withinBudget(5000).target, 5);
  assert.equal(curve.at(1000).recovered, 0);
  assert.equal(curve.at(1000).shortLists, 2);
  assert.equal(curve.at(1000).remaining, 3);
  assert.equal(curve.at().cases[2].firstRank, 1001);
  assert.equal(recoveryCurve(evaluate([item('ok', ['a'])], { k: 1000 })).at().lost, 0);
});

test('JSON and Markdown expose the same recovery milestones', () => {
  assert.deepEqual(toReport(result).recovery, recovery(result));
  const md = renderMarkdown(result);
  assert.match(md, /\| 2 \| 2 \| 2 \| 4 \| 1 \|/);
  assert.match(md, /\| 4 \| 3 \| 1 \| 9 \| 3 \|/);
});

test('indexed replay and budget choice agree with exhaustive prefix scoring', () => {
  let seed = 3677;
  const int = (n) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  for (let trial = 0; trial < 100; trial++) {
    const k = int(6) + 1;
    const rows = Array.from({ length: 12 }, (_, i) => {
      const docs = Array.from({ length: int(12) }, (_, n) => 'd' + n);
      if (int(4)) docs.splice(int(docs.length + 1), 0, 'a');
      const r = item(String(i), docs);
      if (!int(4)) r.baseline = [];
      return r;
    });
    const curve = recoveryCurve(evaluate(rows, { k, samples: 0 }));
    const lost = rows.filter((r) => r.baseline.length && !r.candidate.slice(0, k).includes('a'));
    const points = [];
    for (let d = k; d <= 14; d++) {
      const recovered = lost.filter((r) => r.candidate.slice(0, d).includes('a')).length;
      const extra = rows.reduce((s, r) => s + r.candidate.slice(k, d).length, 0);
      const short = rows.filter((r) => r.candidate.length < d).length;
      const p = curve.at(d);
      assert.deepEqual([p.recovered, p.extraDocuments, p.shortLists], [recovered, extra, short]);
      points.push({ d, extra, recovered });
    }
    for (let budget = 0; budget <= 150; budget++) {
      const best = points
        .filter((p) => p.extra <= budget)
        .reduce((best, p) => (p.recovered > best.recovered ? p : best));
      assert.equal(curve.withinBudget(budget).target, best.d);
    }
  }
});
