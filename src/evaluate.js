import { validateRows } from './inputs.js';

export const metrics = Object.freeze({ ndcg: 'nDCG', recall: 'Recall', mrr: 'MRR', hit: 'Hit rate' });
const epsilon = 1e-12;
const discount = (rank) => 1 / Math.log2(rank + 1);
const gain = (row, doc) => (Object.hasOwn(row.relevant, doc) ? row.relevant[doc] : 0);

function idealAt(row, k) {
  const grades = Object.values(row.relevant)
    .filter((g) => g > 0)
    .sort((a, b) => b - a);
  const ideal = grades.slice(0, k).reduce((sum, g, i) => sum + g * discount(i + 1), 0);
  return { ideal, positives: grades.length };
}

function sideScores(row, docs, k, { ideal, positives }) {
  let hits = 0,
    dcg = 0,
    mrr = 0,
    unjudged = 0;
  const retrieved = Math.min(k, docs.length);
  for (let i = 0; i < retrieved; i++) {
    const value = gain(row, docs[i]);
    if (!Object.hasOwn(row.relevant, docs[i])) unjudged++;
    if (value > 0) {
      hits++;
      dcg += value * discount(i + 1);
      if (!mrr) mrr = 1 / (i + 1);
    }
  }
  return { ndcg: dcg / ideal, recall: hits / positives, mrr, hit: +(hits > 0), unjudged, retrieved };
}

function compareRow(row, k) {
  const norm = idealAt(row, k);
  const a = sideScores(row, row.baseline ?? [], k, norm);
  const b = sideScores(row, row.candidate ?? [], k, norm);
  const delta = {};
  for (const key of Object.keys(metrics)) delta[key] = b[key] - a[key];
  return {
    row,
    a,
    b,
    delta,
    lost: delta.hit < 0,
    gained: delta.hit > 0,
    missing: !row.baseline || !row.candidate,
  };
}

// The per-document contributions sum to the query's nDCG change, including exits and entrants.
export function explain(row, k) {
  const { ideal } = idealAt(row, k);
  const ranks = [row.baseline, row.candidate].map(
    (docs) => new Map((docs ?? []).map((doc, i) => [doc, i + 1]))
  );
  const impact = (value, rank) => (rank && rank <= k ? (value * discount(rank)) / ideal : 0);
  return Object.entries(row.relevant)
    .filter(([, v]) => v > 0)
    .map(([id, value]) => {
      const from = ranks[0].get(id) ?? null;
      const to = ranks[1].get(id) ?? null;
      return { id, grade: value, from, to, contribution: impact(value, to) - impact(value, from) };
    })
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution) || b.grade - a.grade);
}

function aggregate(items) {
  const n = items.length;
  const scores = {};
  for (const key of Object.keys(metrics)) {
    let baseline = 0,
      candidate = 0,
      up = 0,
      down = 0;
    for (const item of items) {
      baseline += item.a[key];
      candidate += item.b[key];
      if (item.delta[key] > epsilon) up++;
      if (item.delta[key] < -epsilon) down++;
    }
    scores[key] = {
      baseline: baseline / n,
      candidate: candidate / n,
      delta: (candidate - baseline) / n,
      up,
      down,
      same: n - up - down,
    };
  }
  const coverage = {};
  for (const [side, field] of [
    ['a', 'baseline'],
    ['b', 'candidate'],
  ]) {
    coverage[field] = {
      missing: items.filter((x) => !x.row[field]).length,
      empty: items.filter((x) => x.row[field]?.length === 0).length,
      unjudged: items.reduce((s, x) => s + x[side].unjudged, 0),
      retrieved: items.reduce((s, x) => s + x[side].retrieved, 0),
    };
  }
  return {
    n,
    scores,
    coverage,
    missing: items.filter((x) => x.missing).length,
    lost: scores.hit.down,
    gained: scores.hit.up,
  };
}

// Seeded paired bootstrap. Resample whole query differences, preserving A/B pairing.
function bootstrap(items, metric, samples, seed) {
  if (!samples || items.length < 2) return null;
  const deltas = Float64Array.from(items, (x) => x.delta[metric]);
  const n = deltas.length;
  let state = seed;
  const means = new Float64Array(samples);
  for (let i = 0; i < samples; i++) {
    let total = 0;
    for (let j = 0; j < n; j++) {
      // Mulberry32
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      total += deltas[Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)];
    }
    means[i] = total / n;
  }
  means.sort();
  function quantile(p) {
    const x = p * (samples - 1),
      i = Math.floor(x);
    return means[i] + (x - i) * (means[Math.ceil(x)] - means[i]);
  }
  return { low: quantile(0.025), high: quantile(0.975), samples, seed, metric };
}

export function optionsFor(input = {}) {
  const opts = { k: 5, metric: 'ndcg', samples: 1000, seed: 42, maxMissing: 0, minSliceSize: 1, ...input };
  const range = (key, min, max, integer = true) => {
    const v = opts[key];
    if (!Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v)))
      throw Error(`${key} must be ${integer ? 'an integer' : 'a number'} in [${min}, ${max}]`);
  };
  for (const key of Object.keys(opts))
    if (
      ![
        'k',
        'metric',
        'samples',
        'seed',
        'maxLost',
        'maxMissing',
        'minDelta',
        'minSliceDelta',
        'minSliceSize',
      ].includes(key)
    )
      throw Error(`Unknown evaluation option: ${key}`);
  if (typeof opts.metric !== 'string' || !Object.hasOwn(metrics, opts.metric))
    throw Error('metric must be ndcg, recall, mrr or hit');
  range('k', 1, 1000);
  range('samples', 0, 10000);
  if (opts.samples && opts.samples < 100) throw Error('Use 0 or at least 100 bootstrap samples');
  range('seed', 0, 4294967295);
  range('minSliceSize', 1, Number.MAX_SAFE_INTEGER);
  for (const key of ['maxLost', 'maxMissing'])
    if (Object.hasOwn(opts, key)) range(key, 0, Number.MAX_SAFE_INTEGER);
  for (const key of ['minDelta', 'minSliceDelta']) if (Object.hasOwn(opts, key)) range(key, -1, 1, false);
  return opts;
}

function checkGates(summary, slices, opts) {
  const checks = [];
  const check = (rule, value, slice = null) => {
    if (!Object.hasOwn(opts, rule)) return;
    const limit = opts[rule],
      op = rule.startsWith('max') ? '<=' : '>=';
    const passed = value !== null && (op === '<=' ? value <= limit : value >= limit - epsilon);
    checks.push({ rule, slice, value, op, limit, passed });
  };
  check('maxMissing', summary.missing);
  check('maxLost', summary.lost);
  check('minDelta', summary.scores[opts.metric].delta);
  if (Object.hasOwn(opts, 'minSliceDelta')) {
    const eligible = slices.filter((s) => s.n >= opts.minSliceSize);
    if (!eligible.length) check('minSliceDelta', null);
    for (const s of eligible) check('minSliceDelta', s.scores[opts.metric].delta, s.name);
  }
  return checks;
}

export function evaluate(input, options = {}) {
  const opts = optionsFor(options);
  const rows = validateRows(input);
  if (rows.length * opts.samples > 100_000_000)
    throw Error('Bootstrap exceeds 100M draws. Lower samples or set samples to 0.');
  const items = rows.map((row) => compareRow(row, opts.k));
  const groups = new Map();
  for (const item of items) {
    const name = item.row.slice;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  const summary = aggregate(items);
  const slices = Array.from(groups, ([name, group]) => ({ name, ...aggregate(group) })).sort(
    (a, b) => a.scores[opts.metric].delta - b.scores[opts.metric].delta
  );
  const interval = bootstrap(items, opts.metric, opts.samples, opts.seed);
  const checks = checkGates(summary, slices, opts);
  return { options: opts, summary, slices, interval, checks, passed: checks.every((c) => c.passed), items };
}

export function sweep(input, depths = [1, 3, 5, 10, 20]) {
  const rows = validateRows(input);
  return depths.map((k) => {
    optionsFor({ k });
    return { k, ...aggregate(rows.map((row) => compareRow(row, k))) };
  });
}
