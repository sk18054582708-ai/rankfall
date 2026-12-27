#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync, mkdirSync, writeFileSync, existsSync, statSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  evaluate,
  maskRows,
  parseJSONL,
  parseRuns,
  metrics,
  renderHTML,
  renderMarkdown,
  toReport,
} from '../src/index.js';

const help = `Rankfall — local retrieval regression checks

  rankfall demo [--out dist]
  rankfall compare PAIRS.jsonl [options]
  rankfall compare --qrels FILE --baseline FILE --candidate FILE [--queries FILE]

  --out DIR                Write index.html, report.json, summary.md and
                           regressions.jsonl (default reports)
  --stdout                 Only print JSON instead of writing files
  --metric NAME            ndcg (default), recall, mrr or hit
  --k N                    Evaluate the top N (1–1000, default 5)
  --lang NAME              Initial HTML language, en (default) or zh
  --mask                   Remove free text and replace IDs, slice and run names
  --baseline-name TEXT     Display name for the baseline run
  --candidate-name TEXT    Display name for the candidate run
  --samples N              Paired bootstrap samples (100–10000, 0 disables, default 1000)
  --seed N                 Unsigned 32-bit seed (default 42)
  --max-missing N          Maximum queries missing either run (default 0)
  --max-lost N             Maximum previously successful queries losing all hits
  --min-delta FLOAT        Minimum overall metric change, e.g. -0.01
  --min-slice-delta FLOAT  Minimum change for every eligible slice
  --min-slice-size N       Smallest checked slice (default 1)

compare returns 0 on pass, 1 on gate failure and 2 on input or usage errors.
demo always succeeds if generation succeeds, including illustrated failures.`;

const strings = [
  'out',
  'qrels',
  'baseline',
  'candidate',
  'queries',
  'metric',
  'k',
  'lang',
  'baseline-name',
  'candidate-name',
  'samples',
  'seed',
  'max-missing',
  'max-lost',
  'min-delta',
  'min-slice-delta',
  'min-slice-size',
];
const flags = Object.fromEntries(strings.map((x) => [x, { type: 'string' }]));
const read = (path) => new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
const demoFile = new URL('../examples/demo.jsonl', import.meta.url);

function main() {
  // Allow "--min-delta -0.01" even on Node releases where parseArgs requires "=".
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++)
    if (['--min-delta', '--min-slice-delta'].includes(args[i]) && /^-(\d|\.)/.test(args[i + 1]))
      args.splice(i, 2, args[i] + '=' + args[i + 1]);
  const {
    values: v,
    positionals: [action, input, ...extra],
  } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...flags,
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean' },
      stdout: { type: 'boolean' },
      mask: { type: 'boolean' },
    },
  });
  if (v.version) return console.log(JSON.parse(read(new URL('../package.json', import.meta.url))).version);
  if (v.help || !args.length) return console.log(help);
  if (!['demo', 'compare'].includes(action) || extra.length)
    throw Error('Use rankfall compare or rankfall demo. See --help.');
  if (v.stdout && v.out) throw Error('Choose --out or --stdout');
  if (v.lang !== undefined && !['en', 'zh'].includes(v.lang)) throw Error('Use --lang en or --lang zh');
  const demo = action === 'demo';
  const separate = ['qrels', 'baseline', 'candidate', 'queries'].some((x) => Object.hasOwn(v, x));
  const opts = demo ? { maxLost: 0, minSliceDelta: -0.05 } : {};
  for (const key of [
    'k',
    'samples',
    'seed',
    'max-missing',
    'max-lost',
    'min-delta',
    'min-slice-delta',
    'min-slice-size',
  ]) {
    if (v[key] !== undefined) {
      if (!v[key].trim()) throw Error(`Missing value for --${key}`);
      opts[key.replace(/-([a-z])/g, (_, s) => s.toUpperCase())] = Number(v[key]);
    }
  }
  if (v.metric !== undefined) opts.metric = v.metric;
  if (opts.minSliceSize !== undefined && opts.minSliceDelta === undefined)
    throw Error('--min-slice-size requires --min-slice-delta');
  let rows,
    extras = [0, 0];
  const files = [];
  if (demo) {
    if (input || separate) throw Error('Use compare for custom input');
    rows = parseJSONL(read(demoFile));
    files.push(demoFile);
  } else if (separate) {
    if (input || !v.qrels || !v.baseline || !v.candidate)
      throw Error('Supply all of --qrels, --baseline and --candidate without a paired file');
    const texts = {};
    for (const key of ['qrels', 'baseline', 'candidate', 'queries']) {
      if (v[key]) {
        texts[key] = read(v[key]);
        files.push(v[key]);
      }
    }
    ({ rows, extras } = parseRuns(texts));
  } else {
    if (!input) throw Error('Missing JSONL file. See --help.');
    rows = parseJSONL(read(input));
    files.push(input);
  }
  const meta = {
    demo,
    extras,
    lang: v.lang ?? 'en',
    baseline: v['baseline-name'] ?? (demo ? 'BM25' : 'Baseline'),
    candidate: v['candidate-name'] ?? (demo ? 'Hybrid v2' : 'Candidate'),
  };
  if (v.mask) {
    rows = maskRows(rows);
    Object.assign(meta, { masked: true, baseline: 'Baseline', candidate: 'Candidate' });
  }
  const result = evaluate(rows, opts);
  const {
    summary,
    options: { k, metric },
    checks,
    passed,
    items,
  } = result;
  const json = JSON.stringify(toReport(result, meta), null, 2) + '\n';
  if (v.stdout) process.stdout.write(json);
  else {
    const out = resolve(v.out ?? (demo ? 'dist' : 'reports'));
    const worse = items
      .filter((x) => x.delta[metric] < -1e-12)
      .sort((a, b) => a.delta[metric] - b.delta[metric]);
    const outputs = {
      'index.html': renderHTML(result, meta),
      'report.json': json,
      'summary.md': renderMarkdown(result, meta),
      'regressions.jsonl': worse.map((x) => JSON.stringify(x.row) + '\n').join(''),
    };
    mkdirSync(out, { recursive: true });
    const inputs = files.map((f) => statSync(f, { bigint: true }));
    for (const name of Object.keys(outputs)) {
      const path = join(out, name);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error(`Refusing symlink output: ${path}`);
      if (existsSync(path)) {
        const dest = statSync(path, { bigint: true });
        if (!dest.isFile() || inputs.some((src) => src.dev === dest.dev && src.ino === dest.ino))
          throw Error(`Unsafe output path: ${path}`);
      }
    }
    for (const [name, content] of Object.entries(outputs)) writeFileSync(join(out, name), content);
    const score = summary.scores[metric];
    console.log(
      `${demo ? 'DEMO · ' : ''}${passed ? 'PASS' : 'FAIL'}  ${metrics[metric]}@${k}  ${score.baseline.toFixed(4)} -> ${score.candidate.toFixed(4)}  (delta ${score.delta.toFixed(4)})`
    );
    console.log(
      `${summary.n} queries | ${summary.lost} lost hits | ${summary.gained} new hits | ${summary.missing} missing | ${extras.join('/')} extras ignored`
    );
    for (const c of checks.filter((x) => !x.passed))
      console.log(
        `  FAIL ${c.rule}${c.slice ? ' · ' + c.slice : ''}  ${c.value === null ? 'no eligible slice' : Number(c.value.toFixed(6))} (required ${c.op} ${c.limit})`
      );
    console.log(`Report: ${join(out, 'index.html')}`);
  }
  if (!passed && !demo) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error('rankfall: ' + error.message);
  process.exitCode = 2;
}
