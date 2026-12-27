// Keep the baseline and its original lost hits fixed. Cost includes *every* query
// because judgments are unknown when choosing a single depth for serving.
export function recoveryCurve(result) {
  const {
    items,
    options: { k },
  } = result;
  const limit = 1000;
  const lengths = new Float64Array(limit + 1);
  const gains = new Float64Array(limit + 1);
  const cases = [];
  let maxDepth = k,
    shorter = 0;
  for (const { row, lost } of items) {
    const docs = row.candidate ?? [];
    const length = Math.min(docs.length, limit);
    lengths[length]++;
    if (length < k) shorter++;
    maxDepth = Math.max(maxDepth, length);
    if (!lost) continue;
    const index = docs.findIndex((id) => Object.hasOwn(row.relevant, id) && row.relevant[id] > 0);
    if (index >= 0 && index < limit) gains[index + 1]++;
    cases.push({ id: row.id, firstRank: index < 0 ? null : index + 1 });
  }

  const points = [];
  const milestones = [];
  let extraDocuments = 0,
    recovered = 0;
  for (let target = k; target <= maxDepth; target++) {
    if (target > k) {
      // Each ranking reaching this depth adds exactly one more document.
      shorter += lengths[target - 1];
      extraDocuments += items.length - shorter;
      recovered += gains[target];
    }
    const point = {
      target,
      recovered,
      remaining: cases.length - recovered,
      extraDocuments,
      meanExtra: extraDocuments / items.length,
      shortLists: shorter,
    };
    points.push(point);
    // The first depth attaining any given recovery count is the least costly.
    if (target === k || gains[target]) milestones.push(point);
  }

  function at(depth = milestones.at(-1).target) {
    if (!Number.isInteger(depth) || depth < k || depth > limit)
      throw Error(`Recovery depth must be an integer between ${k} and 1000`);
    const point =
      depth <= maxDepth ? points[depth - k] : { ...points.at(-1), target: depth, shortLists: items.length };
    return { k, maxDepth, lost: cases.length, ...point, cases, milestones };
  }

  function withinBudget(budget) {
    if (!Number.isSafeInteger(budget) || budget < 0)
      throw Error('Budget must be a nonnegative integer number of additional documents');
    let lo = 0,
      hi = milestones.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (milestones[mid].extraDocuments <= budget) lo = mid;
      else hi = mid;
    }
    return at(milestones[lo].target);
  }
  return { at, withinBudget };
}

export function recovery(result, depth) {
  return recoveryCurve(result).at(depth);
}
