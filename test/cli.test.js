import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { evaluate, renderHTML, renderMarkdown, parseJSONL } from '../src/index.js';

const entry = fileURLToPath(new URL('../bin/rankfall.js', import.meta.url));
const demoFile = fileURLToPath(new URL('../examples/demo.jsonl', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rankfall-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const read = (file) => readFileSync(file, 'utf8');

test('HTML language is explicit and invalid UTF-8 cannot silently change IDs', (t) => {
  const out = temp(t);
  const zh = run('demo', '--lang', 'zh', '--out', out);
  assert.equal(zh.status, 0);
  assert.match(read(join(out, 'index.html')), /"lang":"zh"/);
  assert.equal(run('demo', '--lang', 'bad', '--stdout').status, 2);
  const invalid = join(out, 'bad.jsonl');
  writeFileSync(invalid, Buffer.from([0x80]));
  assert.equal(run('compare', invalid, '--stdout').status, 2);
});

test('demo writes four artifacts despite intentionally failed checks', (t) => {
  const out = temp(t);
  const proc = run('demo', '--out', out);
  assert.equal(proc.status, 0, proc.stderr);
  const json = JSON.parse(read(join(out, 'report.json')));
  assert.equal(json.passed, false);
  assert.equal(json.queries.length, 60);
  assert.equal(json.recovery.recovered, 2);
  assert.equal(json.summary.lost, 2);
  assert.match(read(join(out, 'summary.md')), /Synthetic demo/);
  assert.match(read(join(out, 'index.html')), /Rankfall/);
  const replay = parseJSONL(read(join(out, 'regressions.jsonl')));
  assert.equal(replay.length, json.summary.scores.ndcg.down);
  assert.equal(replay[0].id, 'Q-001');
});

test('compare returns 1 and writes the failure report, negative numbers work', (t) => {
  const out = temp(t);
  const proc = run(
    'compare',
    demoFile,
    '--out',
    out,
    '--max-lost',
    '1',
    '--min-delta',
    '-0.1',
    '--min-slice-delta=-0.2'
  );
  assert.equal(proc.status, 1, proc.stderr);
  const report = JSON.parse(read(join(out, 'report.json')));
  assert.equal(report.options.minDelta, -0.1);
  assert.equal(report.options.minSliceDelta, -0.2);
  assert.equal(report.checks.filter((x) => !x.passed).length, 2);
});

test('stdout produces clean JSON on pass and on failure', () => {
  for (const [max, status] of [
    ['2', 0],
    ['0', 1],
  ]) {
    const proc = run('compare', demoFile, '--stdout', '--max-lost', max);
    assert.equal(proc.status, status, proc.stderr);
    assert.equal(JSON.parse(proc.stdout).passed, status === 0);
  }
});

test('file adapters propagate missing coverage and extra query counts', (t) => {
  const out = temp(t);
  const paths = ['qrels', 'old', 'new'].map((name) => join(out, name));
  ['q 0 a 2\nq2 0 b 1', 'q Q0 a 1 1 x', '{"q":{"a":10},"q2":{"b":4},"extra":{"b":3}}'].forEach((body, i) =>
    writeFileSync(paths[i], body)
  );
  const proc = run(
    'compare',
    '--qrels',
    paths[0],
    '--baseline',
    paths[1],
    '--candidate',
    paths[2],
    '--stdout'
  );
  assert.equal(proc.status, 1, proc.stderr);
  const parsed = JSON.parse(proc.stdout);
  assert.equal(parsed.summary.missing, 1);
  assert.deepEqual(parsed.meta.extras, [0, 1]);
});

test('bad usage and invalid input produce code 2, without overwriting inputs', (t) => {
  const out = temp(t);
  const name = join(out, 'regressions.jsonl');
  writeFileSync(name, read(demoFile));
  for (const args of [
    [name, '--out', out],
    [name, '--k', '0'],
    [name, '--unknown'],
    ['--qrels', name],
    [name, '--min-slice-size', '10'],
    [name, '--out', out, '--stdout'],
  ]) {
    const p = run('compare', ...args);
    assert.equal(p.status, 2);
    assert.match(p.stderr, /rankfall:/);
  }
  assert.equal(read(name), read(demoFile));
});

test('HTML escapes inline data and includes an exact hash of the offline script', () => {
  const query = '</script><h1 id="junk">example</h1>&';
  const result = evaluate([{ id: 'q', query, relevant: { d: 1 }, baseline: [], candidate: ['d'] }]);
  const html = renderHTML(result, { candidate: query });
  assert.ok(!html.includes(query));
  assert.equal(JSON.parse(html.match(/id="dataset">([^<]*)<\/script>/)[1]).rows[0].query, query);
  const code = html.match(/<script>([\s\S]+?)<\/script>/)[1];
  const hash = createHash('sha256').update(code).digest('base64');
  assert.ok(html.includes(`script-src 'sha256-${hash}'`));
  assert.doesNotThrow(() => new Function(code));
  assert.doesNotMatch(html, /<script\s+src=|<link\s+href=/i);
});

test('Markdown escapes table cells and excludes raw query text', () => {
  const r = evaluate([
    {
      id: 'a|b',
      slice: '<x>',
      query: 'private question',
      relevant: { a: 1 },
      baseline: ['a'],
      candidate: [],
    },
  ]);
  const md = renderMarkdown(r);
  assert.ok(md.includes('a\\|b'));
  assert.ok(md.includes('\\<x\\>'));
  assert.ok(!md.includes('private question'));
  assert.match(md, /Candidate depth replay/);
});
