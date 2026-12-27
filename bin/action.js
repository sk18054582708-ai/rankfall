// Thin JavaScript action. Run the same CLI and surface only aggregates in Actions logs.
import { appendFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

function run() {
  const env = process.env;
  const key = (name) => env['INPUT_' + name]?.trim();
  const input = key('PAIRS');
  if (!input) throw Error('pairs is required');
  const out = resolve(key('OUT') || 'reports');
  const entry = fileURLToPath(new URL('./rankfall.js', import.meta.url));
  const args = [entry, 'compare', resolve(input), '--out', out];
  for (const name of [
    'K',
    'METRIC',
    'MAX_MISSING',
    'MAX_LOST',
    'MIN_DELTA',
    'MIN_SLICE_DELTA',
    'MIN_SLICE_SIZE',
  ]) {
    if (key(name)) args.push('--' + name.toLowerCase().replaceAll('_', '-') + '=' + key(name));
  }
  const proc = spawnSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  if (proc.error || ![0, 1].includes(proc.status) || proc.stderr)
    throw Error(proc.error?.message || proc.stderr || 'CLI could not run');
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  const { summary, passed, options, checks } = report;
  if (passed !== (proc.status === 0)) throw Error('CLI status mismatch');
  const score = summary.scores[options.metric];
  const output = `passed=${passed}\ndelta=${score.delta}\nlost=${summary.lost}\n`;
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, output);
  const heading = `Rankfall · ${passed ? 'PASS' : 'FAIL'} · ${options.metric}@${options.k}`;
  const summaryText = [
    `## ${heading}`,
    '',
    `${summary.n} queries · ${summary.lost} lost hits · ${summary.gained} new hits · ${summary.missing} missing rankings`,
    '',
    `Baseline **${score.baseline.toFixed(4)}** → candidate **${score.candidate.toFixed(4)}** (Δ ${score.delta.toFixed(4)})`,
    '',
    `${checks.filter((c) => !c.passed).length} of ${checks.length} checks failed.`,
    '',
  ].join('\n');
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summaryText);
  console.log(heading);
  process.exitCode = proc.status;
}

try {
  run();
} catch (err) {
  console.error('Rankfall error: ' + String(err.message).replace(/[\r\n]/g, ' '));
  process.exitCode = 2;
}
