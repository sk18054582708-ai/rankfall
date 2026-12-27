import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluate, maskRows, parseJSONL } from '../src/index.js';

const fixture = [
  {
    id: 'private-a',
    query: 'private-search\nwith a second line',
    slice: 'private-group',
    relevant: { 'private-doc': 2, 'private-other': 1 },
    baseline: ['private-doc'],
    candidate: ['private-noise', 'private-doc'],
    titles: { 'private-doc': 'private-title\tpart two' },
  },
  {
    id: 'private-b',
    slice: 'private-group',
    relevant: { 'private-doc': 1 },
    baseline: ['private-doc'],
    candidate: [],
  },
  {
    id: 'private-c',
    slice: 'private-group2',
    relevant: { 'private-noise': 1 },
    candidate: ['private-noise'],
  },
];

test('multiline text survives JSONL parsing while IDs stay single line', () => {
  const parsed = parseJSONL(JSON.stringify(fixture[0]));
  assert.deepEqual(parsed[0], fixture[0]);
  assert.throws(() => parseJSONL(JSON.stringify({ ...fixture[0], id: 'one\ntwo' })), /id/);
});

test('masking preserves ordering, repeated IDs, missing entries, grouping and scores', () => {
  const masked = maskRows(fixture);
  assert.ok(!JSON.stringify(masked).includes('private-'));
  assert.equal(masked[0].baseline[0], masked[1].baseline[0]);
  assert.equal(masked[0].candidate[0], masked[2].candidate[0]);
  assert.ok(!Object.hasOwn(masked[2], 'baseline'));
  assert.deepEqual(masked[1].candidate, []);
  const before = evaluate(fixture, { k: 1, minSliceDelta: 0 }),
    after = evaluate(masked, { k: 1, minSliceDelta: 0 });
  assert.deepEqual(before.summary, after.summary);
  assert.deepEqual(before.interval, after.interval);
  assert.deepEqual(
    before.slices.map(({ name, ...s }) => s),
    after.slices.map(({ name, ...s }) => s)
  );
  assert.deepEqual(
    before.checks.map((c) => c.passed),
    after.checks.map((c) => c.passed)
  );
});

test('CLI --mask replaces run labels and data in all four artifacts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rankfall-masked-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.jsonl'),
    out = join(dir, 'out');
  writeFileSync(input, fixture.map((row) => JSON.stringify(row)).join('\n'));
  const entry = fileURLToPath(new URL('../bin/rankfall.js', import.meta.url));
  const p = spawnSync(
    process.execPath,
    [
      entry,
      'compare',
      input,
      '--mask',
      '--out',
      out,
      '--k',
      '1',
      '--baseline-name',
      'private-base',
      '--candidate-name',
      'private-experiment',
    ],
    { encoding: 'utf8' }
  );
  assert.equal(p.status, 1, p.stderr);
  assert.equal(readdirSync(out).length, 4);
  for (const name of readdirSync(out))
    assert.ok(!readFileSync(join(out, name), 'utf8').includes('private-'), name);
});
