// Counterfactual analysis: hold the baseline and the original set of lost hits fixed.
// Extra document cost includes every candidate query, since labels are unknown at serving time.
export function recovery(result, depth) {
  const k = result.options.k;
  const cases = [];
  let maxDepth = k,
    lastHit = k;
  for (const item of result.items) {
    const { row } = item;
    const docs = row.candidate ?? [];
    maxDepth = Math.max(maxDepth, Math.min(docs.length, 1000));
    if (!item.lost) continue;
    const index = docs.findIndex((id) => Object.hasOwn(row.relevant, id) && row.relevant[id] > 0);
    if (index >= 0 && index < 1000) lastHit = Math.max(lastHit, index + 1);
    cases.push({ id: row.id, firstRank: index < 0 ? null : index + 1 });
  }
  // The smallest K recovering all observed losses within the supported depth.
  const target = depth ?? lastHit;
  if (!Number.isInteger(target) || target < k || target > 1000)
    throw Error(`Recovery depth must be an integer between ${k} and 1000`);
  let extraDocuments = 0,
    shortLists = 0;
  for (const item of result.items) {
    const n = item.row.candidate?.length ?? 0;
    extraDocuments += Math.min(target, n) - Math.min(k, n);
    if (n < target) shortLists++;
  }
  const recovered = cases.filter((c) => c.firstRank !== null && c.firstRank <= target).length;
  return {
    k,
    target,
    maxDepth,
    lost: cases.length,
    recovered,
    remaining: cases.length - recovered,
    extraDocuments,
    meanExtra: extraDocuments / result.items.length,
    shortLists,
    cases,
  };
}
