import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

for (const [limit, status] of [
  ['2', 0],
  ['0', 1],
  ['invalid', 2],
]) {
  test(`action propagates status ${status} and publishes aggregate outputs only`, (t) => {
    const out = mkdtempSync(join(tmpdir(), 'rankfall action '));
    t.after(() => rmSync(out, { recursive: true, force: true }));
    const env = {
      ...process.env,
      INPUT_PAIRS: fileURLToPath(new URL('../examples/demo.jsonl', import.meta.url)),
      INPUT_OUT: out,
      INPUT_MAX_LOST: limit,
      INPUT_MIN_DELTA: '-0.1',
      GITHUB_OUTPUT: join(out, 'out.txt'),
      GITHUB_STEP_SUMMARY: join(out, 'job.md'),
    };
    const p = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/action.js', import.meta.url))], {
      env,
      encoding: 'utf8',
    });
    assert.equal(p.status, status, p.stderr);
    if (status === 2) return;
    const data = readFileSync(env.GITHUB_OUTPUT, 'utf8');
    assert.ok(data.includes('passed=' + (status === 0)));
    assert.match(data, /lost=2/);
    const md = readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8');
    assert.match(md, /60 queries/);
    assert.doesNotMatch(md, /Q-001|rotate an API key/);
  });
}
