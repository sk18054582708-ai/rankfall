import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { metrics } from './evaluate.js';
import { recovery } from './recovery.js';

function readAsset(relative) {
  return readFileSync(new URL(relative, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
}

const number = (n) => n.toFixed(4);
const signed = (n) => (n > 0 ? '+' : '') + number(n);
const safe = (s) =>
  String(s)
    .replace(/[\r\n]/g, ' ')
    .replace(/([\\|*_[\]<>`~])/g, '\\$1');

export function renderMarkdown(result, meta = {}) {
  const {
    options: { metric, k },
    summary: s,
    passed,
    checks,
    slices,
    interval,
    items,
  } = result;
  const { baseline = 'Baseline', candidate = 'Candidate', extras = [0, 0] } = meta;
  const lines = [
    `## Rankfall · ${passed ? 'PASS' : 'FAIL'}${meta.demo ? ' · Synthetic demo' : ''}`,
    '',
    `**${safe(baseline)} → ${safe(candidate)}** · ${s.n} queries · k = ${k}`,
    '',
    `**${s.lost} lost hits** · ${s.gained} new hits · ${s.missing} queries missing a run entry`,
    '',
    '| Metric | Baseline | Candidate | Δ | Better / Same / Worse |',
    '|:---|---:|---:|---:|---:|',
  ];
  for (const [key, score] of Object.entries(s.scores)) {
    lines.push(
      `| ${metrics[key]}@${k} | ${number(score.baseline)} | ${number(score.candidate)} | ${signed(score.delta)} | ${score.up} / ${score.same} / ${score.down} |`
    );
  }
  if (interval)
    lines.push(
      '',
      `Paired 95% bootstrap interval for Δ${metrics[metric]}@${k} [${signed(interval.low)}, ${signed(interval.high)}] (${interval.samples} draws of ${s.n} queries, seed ${interval.seed}).`
    );
  if (s.lost) {
    const plan = recovery(result);
    lines.push(
      '',
      '### Candidate depth replay',
      '',
      `Keeping the baseline at K=${k}, candidate K=${plan.target} recovers ${plan.recovered}/${s.lost} lost hits. Reading that deep across all queries adds ${plan.extraDocuments} supplied documents (${plan.meanExtra.toFixed(2)} per query). ${plan.shortLists} candidate lists are shorter than the target.`,
      '',
      'This replay uses known labels and available rankings up to depth 1000. It does not change the checks.'
    );
    if (plan.milestones.length > 1) {
      lines.push(
        '',
        '| Candidate K | Recovered | Still lost | Extra documents | Short lists |',
        '|---:|---:|---:|---:|---:|'
      );
      const steps =
        plan.milestones.length > 12
          ? [...plan.milestones.slice(0, 11), plan.milestones.at(-1)]
          : plan.milestones;
      for (const step of steps)
        lines.push(
          `| ${step.target} | ${step.recovered} | ${step.remaining} | ${step.extraDocuments} | ${step.shortLists} |`
        );
      if (steps.length < plan.milestones.length)
        lines.push('', 'Intermediate depths omitted. See recovery.milestones in report.json.');
    }
  }
  lines.push('', '### Checks', '');
  for (const c of checks) {
    const label = c.slice == null ? '' : ` (${safe(c.slice)})`;
    const actual = c.value == null ? 'no eligible slice' : Number(c.value.toFixed(6));
    lines.push(
      `- ${c.passed ? 'PASS' : '**FAIL**'} · ${c.rule}${label} · ${actual} (required ${c.op} ${c.limit})`
    );
  }
  lines.push(
    '',
    `### Slices by Δ${metrics[metric]}@${k}`,
    '',
    '| Slice | Queries | Baseline | Candidate | Δ | Lost hits |',
    '|:---|---:|---:|---:|---:|---:|'
  );
  for (const slice of slices) {
    const d = slice.scores[metric];
    lines.push(
      `| ${safe(slice.name)} | ${slice.n} | ${number(d.baseline)} | ${number(d.candidate)} | ${signed(d.delta)} | ${slice.lost} |`
    );
  }
  const worst = items
    .filter((x) => x.delta[metric] < -1e-12)
    .sort((a, b) => a.delta[metric] - b.delta[metric])
    .slice(0, 10);
  if (worst.length) {
    lines.push(
      '',
      '### Largest regressions',
      '',
      '| Query ID | Slice | Δ | Lost hit |',
      '|:---|:---|---:|---:|'
    );
    for (const x of worst)
      lines.push(
        `| ${safe(x.row.id)} | ${safe(x.row.slice)} | ${signed(x.delta[metric])} | ${x.lost ? 'Yes' : 'No'} |`
      );
  }
  lines.push('', '### Coverage', '');
  for (const [i, key] of ['baseline', 'candidate'].entries()) {
    const c = s.coverage[key];
    lines.push(
      `- ${key} · ${c.missing} missing, ${c.empty} empty, ${extras[i]} extra queries ignored, ${c.unjudged}/${c.retrieved} retrieved documents unjudged`
    );
  }
  lines.push(
    '',
    'Every judged query counts. Missing and empty rankings score zero. Unjudged documents receive zero gain.'
  );
  return lines.join('\n') + '\n';
}

export function renderHTML(result, meta = {}) {
  const payload = JSON.stringify({
    rows: result.items.map((x) => x.row),
    options: result.options,
    meta: { baseline: 'Baseline', candidate: 'Candidate', ...meta },
  })
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
  // Inline our own small ES modules in dependency order. No network or bundler is required.
  const modules = ['./inputs.js', './evaluate.js', './recovery.js', './serialize.js', '../web/app.js'].map(
    (file) =>
      readAsset(file)
        .replace(/^import [^;\n]+;$/gm, '')
        .replace(/^export (?=function |const )/gm, '')
  );
  const js = `'use strict';\n(() => {\n${modules.join('\n')}\n})();`;
  const digest = createHash('sha256').update(js).digest('base64');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Rankfall · Retrieval comparison</title>
<style>${readAsset('../web/style.css')}</style></head>
<body><div id="app"></div><dialog id="dialog"></dialog>
<noscript>Enable JavaScript to inspect this offline report.</noscript>
<script type="application/json" id="dataset">${payload}</script>
<script>${js}</script></body></html>\n`;
}
