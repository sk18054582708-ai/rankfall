import { explain } from './evaluate.js';
import { recovery } from './recovery.js';

export function toReport(result, meta = {}) {
  const { items, ...summary } = result;
  return {
    version: 1,
    meta,
    ...summary,
    recovery: recovery(result),
    queries: items.map(({ row, ...scores }) => ({
      id: row.id,
      query: row.query,
      slice: row.slice,
      ...scores,
      evidence: explain(row, result.options.k),
    })),
  };
}
