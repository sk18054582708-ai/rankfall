export type Metric = 'ndcg' | 'mrr' | 'recall' | 'hit';
export type Scores = Record<Metric, number>;

export interface Query {
  id: string;
  query?: string;
  slice?: string;
  relevant: Record<string, number>;
  baseline?: string[];
  candidate?: string[];
  titles?: Record<string, string>;
}
export interface Row extends Query {
  query: string;
  slice: string;
}
export interface Options {
  k?: number;
  metric?: Metric;
  samples?: number;
  seed?: number;
  maxMissing?: number;
  maxLost?: number;
  minDelta?: number;
  minSliceDelta?: number;
  minSliceSize?: number;
}
export type Settings = Options &
  Required<Pick<Options, 'k' | 'metric' | 'samples' | 'seed' | 'maxMissing' | 'minSliceSize'>>;
export interface Metadata {
  masked?: boolean;
  demo?: boolean;
  baseline?: string;
  candidate?: string;
  extras?: [number, number];
  lang?: 'en' | 'zh';
}
export interface RunScore extends Scores {
  unjudged: number;
  retrieved: number;
}
export interface Item {
  row: Row;
  a: RunScore;
  b: RunScore;
  delta: Scores;
  lost: boolean;
  gained: boolean;
  missing: boolean;
}
export interface MetricSummary {
  baseline: number;
  candidate: number;
  delta: number;
  up: number;
  down: number;
  same: number;
}
export interface Summary {
  n: number;
  scores: Record<Metric, MetricSummary>;
  coverage: Record<
    'baseline' | 'candidate',
    { missing: number; empty: number; unjudged: number; retrieved: number }
  >;
  missing: number;
  lost: number;
  gained: number;
}
export interface Interval {
  low: number;
  high: number;
  samples: number;
  seed: number;
  metric: Metric;
}
export interface Check {
  rule: 'maxMissing' | 'maxLost' | 'minDelta' | 'minSliceDelta';
  slice: string | null;
  value: number | null;
  op: '<=' | '>=';
  limit: number;
  passed: boolean;
}
export interface Evidence {
  id: string;
  grade: number;
  from: number | null;
  to: number | null;
  contribution: number;
}
export interface Result {
  options: Settings;
  summary: Summary;
  slices: Array<Summary & { name: string }>;
  interval: Interval | null;
  checks: Check[];
  passed: boolean;
  items: Item[];
}
export interface RecoveryPoint {
  target: number;
  recovered: number;
  remaining: number;
  extraDocuments: number;
  meanExtra: number;
  shortLists: number;
}
export interface Recovery extends RecoveryPoint {
  k: number;
  maxDepth: number;
  lost: number;
  milestones: readonly RecoveryPoint[];
  cases: Array<{ id: string; firstRank: number | null }>;
}
export interface RecoveryCurve {
  at(depth?: number): Recovery;
  withinBudget(extraDocuments: number): Recovery;
}
export interface Report extends Omit<Result, 'items'> {
  version: 1;
  meta: Metadata;
  recovery: Recovery;
  queries: Array<Omit<Item, 'row'> & { id: string; query: string; slice: string; evidence: Evidence[] }>;
}

export const metrics: Readonly<Record<Metric, string>>;
export function parseJSONL(text: string): Row[];
export function maskRows(rows: readonly Query[]): Row[];
export function validateRows(rows: readonly Query[]): Row[];
export function parseRuns(input: { qrels: string; baseline: string; candidate: string; queries?: string }): {
  rows: Row[];
  extras: [number, number];
};
export function optionsFor(options?: Options): Settings;
export function evaluate(rows: readonly Query[], options?: Options): Result;
export function explain(row: Query, k: number): Evidence[];
export function recovery(result: Result, depth?: number): Recovery;
export function recoveryCurve(result: Result): RecoveryCurve;
export function sweep(rows: readonly Query[], depths?: number[]): Array<Summary & { k: number }>;
export function renderHTML(result: Result, meta?: Metadata): string;
export function renderMarkdown(result: Result, meta?: Metadata): string;
export function toReport(result: Result, meta?: Metadata): Report;
