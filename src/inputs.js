// Keep external IDs as strings. Maps and own-property checks also handle IDs like "constructor".
function requireObject(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`${field} must be an object`);
  return value;
}

function identifier(value, field) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/.test(value))
    throw Error(`${field} must be a nonempty string without control characters`);
  return value;
}

function grade(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error(`${field} must be a nonnegative integer`);
  return value;
}

function freeText(value, field) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    throw Error(`${field} must be nonempty text`);
  return value;
}

function parseJSON(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error(`${label}: invalid JSON`);
  }
}

function linesOf(text, visit) {
  for (const [i, line] of text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .entries()) {
    if (line.trim()) visit(line.trim(), i + 1);
  }
}

function checkedRanking(list, field) {
  if (!Array.isArray(list)) throw Error(`${field} must be an array of document IDs`);
  const seen = new Set();
  for (const id of list) {
    identifier(id, field);
    if (seen.has(id)) throw Error(`${field}: duplicate document "${id}"`);
    seen.add(id);
  }
  return list.slice();
}

function checkedRow(raw, location, ids) {
  requireObject(raw, location);
  const id = identifier(raw.id, `${location} id`);
  const label = `${location} (${id})`;
  if (ids.has(id)) throw Error(`${label}: duplicate query ID`);
  ids.add(id);
  const relevant = requireObject(raw.relevant, `${label} relevant`);
  for (const [doc, value] of Object.entries(relevant)) {
    identifier(doc, `${label} document`);
    grade(value, `${label} grade for ${doc}`);
  }
  if (!Object.values(relevant).some((v) => v > 0))
    throw Error(`${label}: need at least one positive relevance judgment`);
  const result = { id, query: id, slice: 'Other', relevant: { ...relevant } };
  if (Object.hasOwn(raw, 'query')) result.query = freeText(raw.query, `${label} query`);
  if (Object.hasOwn(raw, 'slice')) result.slice = identifier(raw.slice, `${label} slice`);
  for (const key of ['baseline', 'candidate']) {
    // Absent ranking = missing run entry, distinct from an explicit zero-result query.
    if (Object.hasOwn(raw, key)) result[key] = checkedRanking(raw[key], `${label} ${key}`);
  }
  if (Object.hasOwn(raw, 'titles')) {
    for (const [doc, title] of Object.entries(requireObject(raw.titles, `${label} titles`))) {
      identifier(doc, `${label} title ID`);
      freeText(title, `${label} title`);
    }
    result.titles = { ...raw.titles };
  }
  return result;
}

export function validateRows(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('Expected a nonempty array of queries');
  const ids = new Set();
  return rows.map((row, i) => checkedRow(row, `Row ${i + 1}`, ids));
}

export function parseJSONL(text) {
  const rows = [],
    ids = new Set();
  linesOf(text, (line, i) => {
    const place = `Line ${i}`;
    rows.push(checkedRow(parseJSON(line, place), place, ids));
  });
  if (!rows.length) throw Error('No queries in JSONL file');
  return rows;
}

// Strip free text and assign opaque aliases after sorting, so renaming tied IDs cannot change ranks.
// Aliases are deterministic within this export. The ranking structure is still identifiable.
export function maskRows(input) {
  const documents = new Map(),
    groups = new Map();
  const alias = (map, key, prefix) => {
    if (!map.has(key)) map.set(key, prefix + (map.size + 1));
    return map.get(key);
  };
  const doc = (id) => alias(documents, id, 'doc-');
  return validateRows(input).map((row, i) => {
    const id = 'q-' + (i + 1);
    const masked = {
      id,
      query: id,
      slice: alias(groups, row.slice, 'group-'),
      relevant: Object.fromEntries(Object.entries(row.relevant).map(([d, grade]) => [doc(d), grade])),
    };
    for (const key of ['baseline', 'candidate']) {
      if (row[key]) masked[key] = row[key].map(doc);
    }
    return masked;
  });
}

function groupByQuery(text, label, judgments) {
  const groups = new Map();
  function put(query, doc, score, location) {
    identifier(query, location);
    identifier(doc, location);
    if (!Number.isFinite(score)) throw Error(`${location}: expected a finite score`);
    if (judgments) grade(score, location);
    if (!groups.has(query)) groups.set(query, new Map());
    const group = groups.get(query);
    if (group.has(doc)) throw Error(`${location}: duplicate document ${doc} for ${query}`);
    group.set(doc, score);
  }
  if (text.trimStart().startsWith('{')) {
    const data = requireObject(parseJSON(text.trim(), label), label);
    for (const [qid, docs] of Object.entries(data)) {
      identifier(qid, label);
      groups.set(qid, new Map());
      for (const [doc, score] of Object.entries(requireObject(docs, `${label}: ${qid}`)))
        put(qid, doc, score, `${label}: ${qid} / ${doc}`);
    }
  } else {
    let first = true;
    linesOf(text, (line, i) => {
      const place = `${label} line ${i}`;
      const cols = line.split(/\s+/);
      if (judgments && first && /^query-id corpus-id score$/i.test(cols.join(' '))) {
        first = false;
        return;
      }
      first = false;
      if (judgments ? ![3, 4].includes(cols.length) : cols.length !== 6)
        throw Error(`${place}: expected ${judgments ? '3 or 4' : '6'} columns`);
      const doc = judgments && cols.length === 3 ? cols[1] : cols[2];
      const value = cols[judgments ? cols.length - 1 : 4];
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value))
        throw Error(`${place}: invalid score`);
      put(cols[0], doc, Number(value), place);
    });
  }
  return groups;
}

function orderedRun(group) {
  // TREC-style ordering. The rank column is informational.
  return [...group].sort(([a, x], [b, y]) => y - x || (a < b ? 1 : -1)).map(([id]) => id);
}

export function parseRuns({ qrels, baseline, candidate, queries = '' }) {
  const judgments = groupByQuery(qrels, 'Qrels', true);
  const runs = [groupByQuery(baseline, 'Baseline', false), groupByQuery(candidate, 'Candidate', false)];
  const metadata = new Map();
  linesOf(queries, (line, i) => {
    const loc = `Queries line ${i}`;
    const data = requireObject(parseJSON(line, loc), loc);
    const qid = identifier(data._id ?? data.id, loc);
    if (metadata.has(qid)) throw Error(`${loc}: duplicate query ${qid}`);
    metadata.set(qid, { query: data.text ?? data.query ?? qid, slice: data.slice ?? 'Other' });
  });
  const rows = [];
  for (const [id, docs] of judgments) {
    const row = { id, relevant: Object.fromEntries(docs), ...metadata.get(id) };
    if (runs[0].has(id)) row.baseline = orderedRun(runs[0].get(id));
    if (runs[1].has(id)) row.candidate = orderedRun(runs[1].get(id));
    rows.push(row);
  }
  const extras = runs.map((run) => [...run.keys()].filter((id) => !judgments.has(id)).length);
  return { rows: validateRows(rows), extras };
}
