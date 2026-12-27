import { toReport } from '../src/serialize.js';
import { recoveryCurve } from '../src/recovery.js';
import { maskRows, parseJSONL, parseRuns } from '../src/inputs.js';
import { evaluate, metrics, sweep, explain } from '../src/evaluate.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const embedded = JSON.parse(document.querySelector('#dataset').textContent);
let { rows, options, meta } = embedded;
let result = evaluate(rows, options);
let zh = meta.lang === 'zh';
const t = (en, cn) => (zh ? cn : en);
const f = (num, digits = 3) => num.toFixed(digits);
const sign = (n) => (n > 1e-12 ? 'pos' : n < -1e-12 ? 'neg' : 'flat');
const diff = (n, d = 3) => (sign(n) === 'pos' ? '+' : sign(n) === 'neg' ? '−' : '') + f(Math.abs(n), d);
const h = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const find = (selector) => document.querySelector(selector);
const icons = {
  swap: 'M3 7h17l-4-4M21 17H4l4 4',
  chart: 'M4 19V9m5 10V5m6 14v-7m5 7V8',
  check: 'M20 6 9 17l-5-5',
  shield: 'M12 3 4 6v6q1 6 8 9 7-3 8-9V6Z M8.5 12l2.2 2.2L15.5 9',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  next: 'm9 6 6 6-6 6',
  prev: 'm15 6-6 6 6 6',
  down: 'm6 9 6 6 6-6',
  warn: 'M12 8v5m0 3h.01 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  filter: 'M3 6h18M6 12h12M9 18h6',
  close: 'M6 6l12 12M18 6 6 18',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  info: 'M12 16v-5m0-3h.01 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  fork: 'M3 6h3c6 0 6 12 12 12h3m-3-3 3 3-3 3M3 18h3q3 0 4-3m4-6q1-3 4-3h3m-3-3 3 3-3 3',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  layers: 'm12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  doc: 'M6 3h8l5 5v13H5V3h1m8 0v6h5M9 13h6m-6 4h4',
  upRight: 'M5 19 19 5H7m12 0v12',
  downRight: 'M5 5l14 14H7m12 0V7',
  lang: 'M3 6h12M9 3v3M5 10l6 6m2-10q-2 8-10 12m10 3 4-10 4 10m-6-4h4',
  sort: 'M8 20V4m-4 4 4-4 4 4m4-4v16m-4-4 4 4 4-4',
};
const icon = (key, size = 16) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
const brand = `<svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none">
<rect x="0" width="32" height="32" rx="9" fill="#3059ed"/>
<path d="M7 9h6c6 0 4 14 10 14h2M7 17h3m12-8h3M7 23h3m12-7h3" stroke="#fff" stroke-width="2.7" stroke-linecap="round"/></svg>Rankfall`;

const pageSize = 7;
let view = 'compare',
  chosen = '',
  filter = 'all',
  search = '',
  slice = '',
  order = 'asc',
  page = 0;
let visible = [],
  pinned = null,
  importMode = 'jsonl';
let selectedIndex = -1,
  sortedSource,
  ordered = [],
  sortOrder,
  tabs = '';
let replayIndex = null,
  replayDepth,
  budget = '',
  remainingIds = new Set();
const current = () => visible[selectedIndex];
const metricName = (key = options.metric) => (key === 'hit' ? t('Hit rate', '命中率') : metrics[key]);
const fullMetric = (key = options.metric) => metricName(key) + '@' + options.k;
const titleOf = (row, id) => h(Object.hasOwn(row.titles ?? {}, id) ? row.titles[id] : id);
const isLost = (x) => x.lost;
const isWorse = (x) => sign(x.delta[options.metric]) === 'neg';
const isBetter = (x) => sign(x.delta[options.metric]) === 'pos';
const filterTypes = {
  all: () => true,
  worse: isWorse,
  better: isBetter,
  lost: isLost,
  remaining: (x) => remainingIds.has(x.row.id),
  missing: (x) => x.missing,
};
const statusCounts = () => result.checks.filter((c) => !c.passed).length;
const labelInfo = (key) =>
  ({
    ndcg: t(
      'Graded relevance, discounted by rank and normalized to the ideal ranking.',
      '按排名折减相关性得分，再按理想排序归一化。'
    ),
    recall: t(
      'Share of all labeled relevant documents found in the top K.',
      '前 K 名召回的相关文档占全部已标注相关文档的比例。'
    ),
    mrr: t(
      'Mean reciprocal rank of the first relevant result, or 0 if absent.',
      '第一篇相关文档排名的倒数取平均，无命中时为 0。'
    ),
    hit: t('Share of queries with at least one relevant result.', '前 K 名至少有一篇相关文档的查询比例。'),
  })[key];

function selectField(id, pairs, selected, label) {
  return `<label class="select"><select id="${id}" aria-label="${label}">${pairs.map(([v, l]) => `<option value="${h(v)}" ${String(v) === String(selected) ? 'selected' : ''}>${h(l)}</option>`).join('')}</select>${icon('down', 14)}</label>`;
}

function navigation() {
  const links = [
    ['compare', 'swap', t('Compare', '对比')],
    ['insights', 'chart', t('Insights', '分析')],
    ['checks', 'shield', t('Checks', '门禁')],
  ];
  return `<header><div class="wrap top">
    <div class="brand">${brand}</div><nav>${links
      .map(
        ([id, glyph, name]) =>
          `<button data-view="${id}" class="${view === id ? 'active' : ''}" ${view === id ? 'aria-current="page"' : ''}>${icon(glyph, 17)}${name}${id === 'checks' && statusCounts() ? `<i class="tiny-dot"></i>` : ''}</button>`
      )
      .join('')}</nav>
    <div class="actions">
      <button data-act="lang" class="ghost" title="English / 简体中文">${icon('lang', 18)}${t('中文', 'EN')}</button>
      <button data-act="import" class="btn light">${icon('upload')}${t('Import', '导入')}</button>
      <button data-act="export" class="btn dark">${icon('download')}${t('Export', '导出')}</button>
    </div></div></header>`;
}

function heading() {
  const failed = statusCounts(),
    k = options.k;
  const names = {
    compare: t('Retrieval comparison', '检索对比'),
    insights: t('Run insights', '实验分析'),
    checks: t('Release checks', '上线门禁'),
  };
  const depths = [...new Set([1, 3, 5, 10, 20, 50, 100, k])].sort((a, b) => a - b).map((n) => [n, n]);
  const gates = failed
    ? t(`${failed} check${failed === 1 ? '' : 's'} failed`, `${failed} 项未通过`)
    : result.checks.length === 1
      ? t('Coverage passed', '覆盖检查通过')
      : t('Checks passed', '全部通过');
  return `<div class="heading"><div class="heading-text">
    <div class="headline"><h1>${names[view]}</h1>${meta.demo ? `<span class="demo">${t('Demo', '演示')}</span>` : ''}${meta.masked ? `<span class="demo">${t('Masked', '已替换 ID')}</span>` : ''}</div>
    <div class="subtitle"><span class="run" title="${h(meta.baseline)}"><i class="square base"></i>${h(meta.baseline)}</span>${icon('arrow', 15)}
      <span class="run" title="${h(meta.candidate)}"><i class="square cand"></i>${h(meta.candidate)}</span>
      <span class="sep"></span>${rows.length} ${t('queries', '条查询')}<span>·</span>${result.slices.length} ${t('slices', '个分组')}</div></div>
    <div class="context"><span class="topk">Top K ${selectField('cutoff', [...depths, ['custom', t('Custom…', '自定义…')]], k, 'Top K')}</span>
    <button class="status ${failed ? 'neg' : 'pos'}" data-view="checks">${icon(failed ? 'warn' : 'shield', 16)} ${gates} ${icon('next', 13)}</button></div></div>`;
}

function cards() {
  return `<div class="cards">${Object.entries(result.summary.scores)
    .map(([key, s]) => {
      const active = key === options.metric;
      return `<div class="card ${active ? 'selected' : ''}">
      <button class="card-select" data-metric="${key}" aria-pressed="${active}" aria-label="${fullMetric(key)}"></button>
      <div class="card-head">${fullMetric(key)}
      <button data-info="${key}" class="info" title="${labelInfo(key)}" aria-label="${labelInfo(key)}">${icon('info', 14)}</button>
      ${active ? `<span class="primary">${t('Primary', '主指标')}</span>` : ''}</div>
      <div class="values"><span class="old">${f(s.baseline)}</span>${icon('arrow', 16)}<b>${f(s.candidate)}</b>
      <span class="delta ${sign(s.delta)}">${diff(s.delta)}</span></div>
    </div>`;
    })
    .join('')}</div>`;
}

function updateList(keep) {
  if (filter === 'remaining') {
    remainingIds = new Set(
      replayIndex
        .at(replayDepth)
        .cases.filter((c) => c.firstRank === null || c.firstRank > replayDepth)
        .map((c) => c.id)
    );
  } else remainingIds.clear();
  // Changing the selection never requires a sort. Filtering an ordered list also
  // preserves the original input order for ties, in either sort direction.
  if (sortedSource !== result.items || order !== sortOrder) {
    sortedSource = result.items;
    sortOrder = order;
    const direction = order === 'asc' ? 1 : -1;
    ordered = sortedSource
      .slice()
      .sort((a, b) => (a.delta[options.metric] - b.delta[options.metric]) * direction);
  }
  const needle = search.trim().toLowerCase();
  const subset =
    !slice && !needle
      ? ordered
      : ordered.filter(
          ({ row }) =>
            (!slice || row.slice === slice) &&
            (!needle || [row.id, row.query, row.slice].some((v) => v.toLowerCase().includes(needle)))
        );
  const filters = {
    all: t('All', '全部'),
    worse: t('Regressed', '退步'),
    better: t('Improved', '提升'),
    lost: t('Lost hits', '丢失命中'),
    remaining: t(`Still lost at K=${replayDepth}`, `K=${replayDepth} 仍未命中`),
    missing: t('Missing', '缺失'),
  };
  visible = filter === 'all' ? subset : subset.filter(filterTypes[filter]);
  selectedIndex = keep ? visible.findIndex((x) => x.row.id === chosen) : -1;
  if (selectedIndex === -1) {
    selectedIndex = visible.length ? 0 : -1;
    chosen = visible[0]?.row.id ?? '';
    pinned = null;
  }
  tabs = Object.entries(filters)
    .filter(([id]) => id !== 'remaining' || filter === 'remaining')
    .filter(([id]) => id !== 'missing' || result.summary.missing)
    .map(
      ([id, name]) =>
        `<button data-filter="${id}" aria-pressed="${id === filter}" class="${id === filter ? 'on' : ''}">${name} <span>${subset.filter(filterTypes[id]).length}</span></button>`
    )
    .join('');
  renderPage();
  renderDetail(selectedIndex);
}

function renderPage() {
  page = Math.max(0, Math.floor(selectedIndex / pageSize));
  const chunk = visible.slice(page * pageSize, (page + 1) * pageSize);
  find('#results').innerHTML = `<div class="filters">${tabs}</div>
    ${filter === 'remaining' ? `<div class="replay-note">${t(`Showing losses still unresolved at candidate K=${replayDepth}. Scores use K=${options.k}.`, `仅查看候选 K=${replayDepth} 仍未挽回的查询。评分仍按 K=${options.k} 计算。`)} <button class="link" data-view="insights">${t('Back to replay', '返回试算')}</button></div>` : ''}
    <div class="table-head">${t('Query', '查询')}<button data-act="sort">Δ ${metricName()} ${icon('sort', 14)}</button></div>
    ${
      chunk
        .map((x, i) => {
          const d = x.delta[options.metric];
          return `<button class="qrow ${x.row.id === chosen ? 'chosen' : ''}" data-index="${page * pageSize + i}" aria-pressed="${x.row.id === chosen}">
      <span class="qtext"><span class="qtitle" title="${h(x.row.query)}">${h(x.row.query)}</span>
      <span class="qmeta">${h(x.row.id)} <span>·</span> ${h(x.row.slice)} ${badge(x)}</span></span>
      <span class="qdelta ${sign(d)}">${diff(d)}</span>${icon('next', 14)}</button>`;
        })
        .join('') ||
      `<div class="empty">${t('No matching queries.', '没有符合条件的查询。')}<button class="link" data-act="clear">${t('Reset filters', '清空筛选')}</button></div>`
    }
    <div class="pager"><span>${visible.length ? page * pageSize + 1 : 0}–${page * pageSize + chunk.length} / ${visible.length}</span>
      ${navButtons('page', page === 0, (page + 1) * pageSize >= visible.length)}</div>`;
}

function navButtons(type, left, right) {
  return `<div class="arrows"><button aria-label="${t('Previous', '上一项')}" data-act="${type}-prev" ${left ? 'disabled' : ''}>${icon('prev')}</button>
    <button aria-label="${t('Next', '下一项')}" data-act="${type}-next" ${right ? 'disabled' : ''}>${icon('next')}</button></div>`;
}

function badge(x) {
  if (x.missing) return `<span class="tag neg">${t('Missing', '缺失')}</span>`;
  if (x.lost) return `<span class="tag neg">${t('Lost hit', '丢失命中')}</span>`;
  if (x.gained) return `<span class="tag pos">${t('New hit', '新增命中')}</span>`;
  return '';
}

function comparison() {
  const groups = [['', t('All slices', '全部分组')], ...result.slices.map((s) => [s.name, s.name])];
  return `<div class="columns"><section class="panel list-panel">
    <div class="list-head"><h2>${t('Queries', '查询列表')}</h2>
    <div class="search">${icon('search', 16)}<input id="search" inputmode="search" type="search" placeholder="${t('Search queries', '搜索查询')}" aria-label="${t('Search queries', '搜索查询')}" value="${h(search)}"></div>
    ${selectField('slice', groups, slice, t('Slice', '分组'))}</div>
    <div id="results"></div></section>
    <section id="detail" class="panel detail" aria-live="polite"></section></div>`;
}

function rankFlow(item) {
  const { row, a, b } = item;
  const k = options.k;
  const [left, right] = [row.baseline ?? [], row.candidate ?? []];
  const n = Math.max(1, Math.min(k + 1, Math.max(left.length, right.length), 100));
  const gradeFor = (doc) => (Object.hasOwn(row.relevant, doc) ? row.relevant[doc] : null);
  const documents = [...new Set([...left.slice(0, n), ...right.slice(0, n)])];
  const ranks = documents.map((id) => [left.indexOf(id) + 1, right.indexOf(id) + 1]);
  const active = pinned === null ? -1 : documents.indexOf(pinned);
  const tint = (i) => {
    const [from, to] = ranks[i];
    if (!gradeFor(documents[i])) return 'neutral';
    if (!to || (from && to > from)) return 'decline';
    if (!from || to < from) return 'gain';
    return 'stable';
  };
  const rank = (v) => (v ? '#' + v : '—');
  function column(list, side) {
    return `<div class="flow-col ${side}">${Array.from({ length: n }, (_, j) => {
      const id = list[j],
        i = documents.indexOf(id);
      const number = `<span class="rank">${j + 1}</span>`;
      const grade = gradeFor(id);
      const title = id
        ? `${id} · ${rank(ranks[i][0])} → ${rank(ranks[i][1])} · ${grade === null ? t('Unjudged', '未标注') : t('Grade ', '相关度 ') + grade}`
        : '';
      const text = id
        ? `<button title="${h(title)}" data-doc="${i}" class="doc ${tint(i)}" aria-pressed="${active === i}">
        ${grade ? '<span class="gem">◆</span>' : ''}<span>${titleOf(row, id)}</span></button>`
        : '<span class="void">—</span>';
      return `<div class="slot ${j >= k ? 'beyond' : ''}">${side === 'left' ? number + text : text + number}</div>`;
    }).join('')}</div>`;
  }
  // Fixed row height keeps the paths aligned when long document titles are clipped.
  const step = 44;
  const paths = documents
    .map((id, i) => {
      const [from, to] = ranks[i];
      const start = from > 0 && from <= n,
        end = to > 0 && to <= n;
      const x = start ? 0 : 42,
        y = ((start ? from : to) - 0.5) * step;
      const u = end ? 160 : 118,
        v = ((end ? to : from) - 0.5) * step;
      const d = start && end ? `M0 ${y} C72 ${y} 88 ${v} 160 ${v}` : `M${x} ${y} H${u}`;
      return {
        importance: gradeFor(id) ? 1 : 0,
        svg: `<g data-link="${i}" class="${tint(i)} ${start && end ? '' : 'stub'}">
      <path d="${d}" fill="none" vector-effect="non-scaling-stroke"/>
      ${start ? `<circle cx="0" cy="${y}" r="3.3"/>` : ''}${end ? `<circle cx="160" cy="${v}" r="3.3"/>` : ''}</g>`,
      };
    })
    .sort((a, b) => a.importance - b.importance)
    .map((x) => x.svg)
    .join('');
  const labels = [meta.baseline, meta.candidate].map(
    (name, i) =>
      `<div class="flow-label"><i class="square ${i ? 'cand' : 'base'}"></i><b title="${h(name)}">${h(name)}</b>
    <span>${f((i ? b : a)[options.metric])}</span></div>`
  );
  return `<div class="ranks-head">${labels[0]}<span>${metricName()}</span>${labels[1]}</div>
    <div class="flow-scroll">
    <div class="flow" data-active="${active}">${column(left, 'left')}
      <svg class="paths" viewBox="0 0 160 ${n * step}" preserveAspectRatio="none" aria-hidden="true" style="height:${n * step}px">${paths}</svg>
      ${column(right, 'right')}
      ${n > k ? `<div class="cutline" style="top:${k * step}px"><span>Top ${k}</span></div>` : ''}
    </div></div>
    ${Math.max(left.length, right.length) > n && n === 100 ? `<small>${t('Flow limited to 100 ranks. All ranks count in the scores.', '图中最多显示 100 名，评分仍按完整深度计算。')}</small>` : ''}
    <div class="legend"><span><span class="gem">◆</span> ${t('Relevant', '相关文档')}</span><span><i class="line decline"></i> ${t('Rank down', '排名下降')}</span>
    <span><i class="line gain"></i> ${t('Rank up', '排名上升')}</span><span><i class="line stub"></i> ${t('Outside view', '不在图中')}</span></div>`;
}

function docList(row) {
  const n = Math.min(options.k + 1, 100);
  return [...new Set([...(row.baseline ?? []).slice(0, n), ...(row.candidate ?? []).slice(0, n)])];
}

function docFocus(index) {
  const row = current()?.row;
  if (!row || !find('.flow')) return;
  const id = docList(row)[index];
  const reset = !id;
  find('.flow').classList.toggle('focusing', !reset);
  for (const node of root.querySelectorAll('[data-doc],[data-link]'))
    node.classList.toggle('focused', !reset && Number(node.dataset.doc ?? node.dataset.link) === index);
  const hint = find('.doc-hint');
  hint.hidden = reset;
  if (reset) return;
  const rank = (list) => ((list ?? []).includes(id) ? '#' + (list.indexOf(id) + 1) : '—');
  const label = Object.hasOwn(row.relevant, id)
    ? t('Grade ', '相关度 ') + row.relevant[id]
    : t('Unjudged', '未标注');
  hint.innerHTML = `<b>${titleOf(row, id)}</b> · ${h(id)} · ${rank(row.baseline)} → ${rank(row.candidate)} · ${label}`;
}

function renderDetail(idx) {
  const x = current(),
    detail = find('#detail');
  if (!x) {
    detail.innerHTML = `<div class="empty">${icon('fork', 28)}${t('Select a query to compare rankings.', '选择一条查询来比较排名。')}</div>`;
    return;
  }
  const { row } = x;
  const evidence = explain(row, options.k);
  const d = x.delta[options.metric];
  const status = sign(d);
  const rank = (value) => (value ? '#' + value : '—');
  const missing = x.missing
    ? `<p class="notice">${!row.baseline ? t('Baseline missing. ', '缺少基线结果。') : ''}${!row.candidate ? t('Candidate missing.', '缺少候选结果。') : ''}</p>`
    : '';
  const recover = x.lost ? evidence.reduce((min, e) => Math.min(min, e.to ?? Infinity), Infinity) : null;
  detail.innerHTML = `<div class="detail-top"><div class="idline"><span>${h(row.id)}</span><span>·</span>${h(row.slice)} ${badge(x)}</div>
    ${navButtons('item', idx === 0, idx === visible.length - 1)}</div>
    <h2 class="question">${h(row.query)}</h2>${missing}
    <div class="flow-title"><span>${icon('fork', 17)} ${t('Rank flow', '排名变化')}</span>
      <span class="delta ${status}">Δ ${metricName()} ${diff(d)}</span></div>
    ${rankFlow(x)}<div class="doc-hint" hidden></div>
    <div class="attribution">
      <div class="subhead">${t('Evidence impact', '相关文档贡献')} <button data-info="impact" class="info" aria-label="${t('Details', '说明')}">${icon('info', 14)}</button>
        <span>Δ nDCG@${options.k}</span></div>
      <div class="contributions">${evidence
        .map(
          (e) => `<div class="contribution" title="${h(e.id)}">
        <b>${titleOf(row, e.id)}</b><span>${rank(e.from)} ${icon('arrow', 14)} ${rank(e.to)}</span><strong class="${sign(e.contribution)}">${diff(e.contribution)}</strong></div>`
        )
        .join('')}</div>
      ${
        x.lost
          ? `<div class="recovery">${icon('warn', 15)}${recover <= 1000 ? t(`First relevant result is now #${recover}.`, `首篇相关文档现在位于第 ${recover} 名。`) : t('No relevant result within the available depth up to 1000.', '在提供的前 1000 名范围内没有相关文档。')}
      ${recover <= 1000 ? `<button class="link" data-k="${recover}">${t('Try', '试算')} K=${recover} ${icon('arrow', 13)}</button>` : ''}</div>`
          : ''
      }
    </div>`;
  docFocus(docList(row).indexOf(pinned));
}

function replayStats(plan) {
  const { target, recovered, extraDocuments, meanExtra, shortLists, lost } = plan;
  return `<div class="replay-numbers">
    <div><b>K = ${target}</b>${t('Candidate depth', '候选深度')}</div>
    <div><b class="pos">${recovered} / ${lost}</b>${t('Lost hits recovered', '挽回的命中')}</div>
    <div><b>+${extraDocuments}</b>${t('Extra documents', '额外文档总数')}</div>
    <div><b>+${f(meanExtra, 2)}</b>${t('Per query', '平均每条查询')}</div>
  </div>
  <div class="replay-foot"><small>${budget !== '' ? `<b>${t(`Used ${extraDocuments} of ${budget} extra slots. `, `已使用 ${extraDocuments} / ${budget} 个额外文档名额。`)}</b>` : ''}${t(
    `${shortLists} lists end before K=${target}. Counts use supplied rankings only.`,
    `${shortLists} 条候选列表短于 K=${target}，开销只计算已提供的文档。`
  )}</small>
    ${
      plan.remaining
        ? `<button class="link" data-jump="remaining">${t(`Inspect ${plan.remaining} unresolved`, `排查剩余 ${plan.remaining} 条`)} ${icon('arrow', 14)}</button>`
        : `<span class="pos">${icon('check', 15)} ${t('All lost hits recovered', '已挽回所有丢失的命中')}</span>`
    }
  </div>`;
}

function resetReplay() {
  replayIndex = null;
  replayDepth = undefined;
  budget = '';
  remainingIds.clear();
  if (filter === 'remaining') filter = 'all';
}

function showReplay(plan, keepBudget = false) {
  replayDepth = plan.target;
  find('#replay').value = String(replayDepth);
  if (!keepBudget) {
    budget = '';
    find('#budget').value = '';
  }
  find('#replay-results').innerHTML = replayStats(plan);
  const old = find('.steps [aria-pressed=true]');
  if (old) old.setAttribute('aria-pressed', 'false');
  const active = find(`[data-depth="${replayDepth}"]`);
  if (active) active.setAttribute('aria-pressed', 'true');
}

function replayView() {
  if (!result.summary.lost) return '';
  replayIndex ??= recoveryCurve(result);
  const plan = replayIndex.at(replayDepth);
  replayDepth = plan.target;
  return `<section id="replay-panel" class="panel block full"><div class="replay-title"><h2>${t('Recovery by candidate depth', '增加候选深度能挽回多少命中')}</h2>
    <button class="link" data-jump="lost">${t('View losses', '查看丢失查询')} ${icon('arrow', 15)}</button></div>
    <p>${t(
      `Keep baseline K=${plan.k} fixed. Find the smallest candidate depth that recovers the most lost hits within your total budget. Checks stay unchanged.`,
      `固定基线 K=${plan.k}，在所有查询的文档总预算内，找出挽回命中最多的最小候选深度。试算不改变门禁结果。`
    )}</p>
    <form id="budget-form"><label for="budget">${t('Extra documents across all queries', '全部查询可额外取回的文档总数')}</label>
    <input id="budget" name="budget" type="number" inputmode="numeric" min="0" max="9007199254740991" step="1" value="${budget}" placeholder="${t('e.g. ', '例如 ')}${plan.milestones[1]?.extraDocuments ?? 0}" required>
    <button type="submit" class="btn dark">${t('Find best K', '计算最佳 K')}</button><span role="alert" class="error"></span></form>
    <div class="steps" aria-label="${t('Depths that recover additional hits', '能挽回更多命中的深度')}">${plan.milestones
      .map(
        (step) =>
          `<button data-depth="${step.target}" aria-pressed="${step.target === plan.target}"><b>K = ${step.target}</b> <span>${step.recovered}/${plan.lost} ${t('recovered', '已挽回')}</span> <small>+${step.extraDocuments} ${t('docs', '篇')}</small></button>`
      )
      .join('')}</div>
    <div class="slider"><span>${plan.k}</span><input id="replay" type="range" aria-label="${t('Candidate depth', '候选深度')}" min="${plan.k}" max="${plan.maxDepth}" value="${plan.target}" ${plan.k === plan.maxDepth ? 'disabled' : ''}><span>${plan.maxDepth}</span></div>
    <div id="replay-results" aria-live="polite">${replayStats(plan)}</div>
  </section>`;
}

function insights() {
  const { summary, slices, interval } = result;
  const m = options.metric,
    score = summary.scores[m];
  const parts = [
    [score.down, t('Regressed', '退步'), 'neg', 'worse'],
    [score.same, t('Unchanged', '持平'), 'flat', ''],
    [score.up, t('Improved', '提升'), 'pos', 'better'],
  ];
  const ks = [...new Set([1, 3, 5, 10, 20, options.k])].sort((a, b) => a - b);
  const data = sweep(rows, ks);
  const x = (i) => 44 + i * (424 / (ks.length - 1)),
    y = (n) => 164 - n * 148;
  const series = ['baseline', 'candidate']
    .map((key, i) => {
      const color = i ? '#7351ce' : '#2a63da';
      return `<g fill="${color}"><polyline points="${data.map((s, j) => `${x(j)},${y(s.scores[m][key])}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2.4" ${i ? '' : 'stroke-dasharray="5 4"'}/>
    ${data.map((s, j) => `<circle stroke="white" stroke-width="1.5" cx="${x(j)}" cy="${y(s.scores[m][key])}" r="4.5"><title>${h(meta[key])}@${s.k} ${f(s.scores[m][key])}</title></circle>`).join('')}</g>`;
    })
    .join('');
  const rowsAtK = data
    .map((s, i) => `<g><text x="${x(i)}" y="186" text-anchor="middle">${s.k}</text></g>`)
    .join('');
  const cov = summary.coverage;
  const limits = rows.reduce(
    (max, row) => Math.max(max, row.baseline?.length ?? 0, row.candidate?.length ?? 0),
    0
  );
  return `<div class="columns insights">
    <section class="panel block"><h2>${t('Query outcomes', '逐条结果')} · ${fullMetric()}</h2>
      <div class="outcomes">${parts.map(([n, label, color, type]) => `<button ${type ? `data-jump="${type}"` : 'disabled'}><b class="${color}">${n}</b>${label}</button>`).join('')}</div>
      <div class="distribution">${parts.map(([n, , color]) => `<i class="${color}" style="width:${(100 * n) / summary.n}%"></i>`).join('')}</div>
      <div class="interval"><b>${t('Mean change', '均值变化')} <span class="${sign(score.delta)}">${diff(score.delta, 4)}</span></b>
      ${interval ? `<span>95% CI [${diff(interval.low, 4)}, ${diff(interval.high, 4)}]</span>` : ''}</div>
      <p>${
        !interval
          ? t(
              'Interval unavailable. Use two or more queries and enable bootstrap sampling.',
              '无区间。至少需要两条查询并启用自助采样。'
            )
          : t(
              `Paired bootstrap · ${interval.samples} resamples · seed ${interval.seed}. `,
              `配对自助法 · ${interval.samples} 次重采样 · 种子 ${interval.seed}。`
            ) +
            (interval.low <= 0 && interval.high >= 0
              ? t(
                  'The interval includes zero. Treat the direction as uncertain.',
                  '区间包含零，变化方向仍不确定。'
                )
              : t(
                  'This interval excludes zero. It assumes independent queries.',
                  '区间不包含零，计算假设查询之间相互独立。'
                ))
      }</p>
      <button class="link" data-jump="lost">${t(`Inspect ${summary.lost} lost hits`, `检查 ${summary.lost} 条丢失命中的查询`)} ${icon('arrow')}</button>
    </section>
    <section class="panel block"><h2>${t('Cutoff sensitivity', '截断深度分析')} · ${metricName()}</h2>
      <svg class="curve" viewBox="0 0 500 196" role="img" aria-label="${metricName()}">
        ${[0, 0.25, 0.5, 0.75, 1].map((s) => `<text x="2" y="${y(s) + 4}">${s}</text><path d="M36 ${y(s)}H480" stroke="#e3e7ef"/>`).join('')}
        ${series}${rowsAtK}</svg>
      <div class="depths">${data.map((s) => `<button data-k="${s.k}" class="${s.k === options.k ? 'on' : ''}" title="${t('Lost hits', '丢失命中')} ${s.lost}">K=${s.k} <span class="${sign(s.scores[m].delta)}">${diff(s.scores[m].delta)}</span></button>`).join('')}</div>
      <small>${t(`Longest supplied ranking: ${limits}. Deeper cutoffs do not add documents.`, `输入的最长排名列表有 ${limits} 项，更大的 K 不会补齐结果。`)}</small>
    </section>
    ${replayView()}
    <section class="panel block full"><h2>${t('Performance by slice', '分组表现')} · ${fullMetric()}</h2>
    <div class="scroll"><table><thead><tr><th>${t('Slice', '分组')}</th><th>N</th><th>${h(meta.baseline)}</th><th>${h(meta.candidate)}</th><th>Δ</th><th>${t('Worse', '退步')}</th><th>${t('Lost hits', '丢失命中')}</th></tr></thead>
    <tbody>${slices
      .map((s, i) => {
        const v = s.scores[m];
        return `<tr><td><button class="link" data-group="${i}">${h(s.name)} ${icon('next', 14)}</button></td><td>${s.n}</td><td>${f(v.baseline, 4)}</td><td>${f(v.candidate, 4)}</td>
      <td><span class="delta ${sign(v.delta)}">${diff(v.delta, 4)}</span></td><td>${v.down}</td><td>${s.lost}</td></tr>`;
      })
      .join('')}</tbody></table></div></section>
    <section class="panel block full"><h2>${t('Judgment coverage', '标注覆盖情况')}</h2>
    <div class="scroll"><table><thead><tr><th>${t('Run', '检索版本')}</th><th>${t('Missing', '缺失')}</th><th>${t('Empty', '空结果')}</th><th>${t('Extra queries ignored', '忽略的额外查询')}</th><th>${t('Unjudged / retrieved', '未标注 / 返回总数')}</th></tr></thead>
    <tbody>${['baseline', 'candidate'].map((key, i) => `<tr><td>${h(meta[key])}</td><td>${cov[key].missing}</td><td>${cov[key].empty}</td><td>${h(meta.extras?.[i] ?? 0)}</td><td>${cov[key].unjudged} / ${cov[key].retrieved}</td></tr>`).join('')}</tbody></table></div>
    <p>${t('Every judged query counts. Missing and empty rankings score zero. An unjudged document receives zero gain, even if it might be useful.', '每条有标注的查询都参与计算。缺失和空结果计零分。未标注文档也按零分计算，实际可能有用。')}</p></section>
  </div>`;
}

const gateNames = () => ({
  maxMissing: t('Max missing queries', '最多缺失查询数'),
  maxLost: t('Max lost hits', '最多丢失命中数'),
  minDelta: t('Min overall Δ', '整体最低变化'),
  minSliceDelta: t('Min slice Δ', '分组最低变化'),
  minSliceSize: t('Min slice size', '最小分组样本数'),
});
function checkView() {
  const names = gateNames();
  const flags = Object.entries(options)
    .filter(([key]) => key !== 'minSliceSize' || options.minSliceDelta !== undefined)
    .map(([key, value]) => '--' + key.replace(/[A-Z]/g, (s) => '-' + s.toLowerCase()) + ' ' + value)
    .join(' ');
  return `<div class="columns checks"><section class="panel block">
    <h2>${t('Thresholds', '门禁阈值')} · ${fullMetric()}</h2>
    <p>${t('Lost hits are queries that go from at least one relevant result to none in the top K. Leave optional thresholds blank to disable them.', '丢失命中指前 K 名中从有相关文档变为没有。可选阈值留空即关闭。')}</p>
    <form id="gates">${Object.entries(names)
      .map(([key, name]) => {
        const frac = key.endsWith('Delta'),
          required = ['maxMissing', 'minSliceSize'].includes(key);
        return `<label>${name}<input type="number" min="${frac ? -1 : key === 'minSliceSize' ? 1 : 0}" ${frac ? 'max="1" step="any"' : 'step="1"'} name="${key}" value="${options[key] ?? ''}" ${required ? 'required' : ''} placeholder="${t('Disabled', '已关闭')}"></label>`;
      })
      .join(
        ''
      )}<p class="error" role="alert"></p><button type="submit" class="btn dark">${t('Apply thresholds', '应用阈值')}</button></form>
  </section>
  <section class="panel block"><h2>${t('Check results', '检查结果')}</h2>
    <div class="checks-list">${result.checks
      .map(
        (
          c
        ) => `<div class="check"><span class="${c.passed ? 'pos' : 'neg'}">${icon(c.passed ? 'check' : 'warn', 18)}</span>
    <div><b>${names[c.rule]} ${c.slice == null ? '' : `· ${h(c.slice)}`}</b><small>${c.value === null ? t('No eligible slices', '无符合条件的分组') : t('Observed ', '实测值 ') + Number(c.value.toFixed(6))}</small></div>
    <code>${h(c.op)} ${c.limit}</code></div>`
      )
      .join('')}</div>
    <h3>${t('Run in CI', '在 CI 中运行')}</h3>
    <pre>node bin/rankfall.js compare pairs.jsonl ${h(flags)}</pre>
    <p>${t('Use the paired JSONL export as pairs.jsonl. Exit codes are 0 for pass, 1 for a failed check and 2 for input errors.', '导出配对 JSONL 并命名为 pairs.jsonl。退出码 0 表示通过，1 表示门禁未通过，2 表示输入错误。')}</p>
  </section></div>`;
}

function render(keep = false) {
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  root.innerHTML =
    navigation() +
    `<main class="wrap">${heading()}${cards()}
    ${view === 'compare' ? comparison() : view === 'insights' ? insights() : checkView()}
    <footer><span>${icon('lock', 14)} ${t('Processed locally', '本地计算')} ${meta.demo ? t('· Synthetic demo data', '· 模拟演示数据') : ''}</span>
    <button class="link" data-act="help">${t('Methods & shortcuts', '计算方法与快捷键')} ${icon('info', 14)}</button></footer></main>`;
  if (view === 'compare') updateList(keep);
}

function refresh(next, keep = true) {
  const updated = evaluate(rows, next);
  if (next.k !== options.k) resetReplay();
  result = updated;
  options = updated.options;
  pinned = null;
  render(keep);
}

function modal(title, content) {
  dialog.innerHTML = `<div class="modal-top"><h2 id="modal-label">${title}</h2><button class="dismiss" data-act="close" aria-label="${t('Close', '关闭')}">${icon('close', 20)}</button></div>${content}`;
  dialog.setAttribute('aria-labelledby', 'modal-label');
  if (!dialog.open) dialog.showModal();
}
function errorInForm(form, error) {
  form.querySelector('.error').textContent = error.message;
}
function help(topic) {
  const details = Object.keys(metrics)
    .map((key) => `<p><b>${fullMetric(key)}</b> · ${labelInfo(key)}</p>`)
    .join('');
  const impact = t(
    'Each relevant document contributes grade / log₂(rank + 1), divided by the ideal top-K gain. Contributions outside K are zero. The differences add up to ΔnDCG.',
    '每篇相关文档贡献为相关度除以 log₂(排名 + 1)，再除以理想前 K 名的折损累计增益。K 之外计零分，各文档贡献变化之和等于 ΔnDCG。'
  );
  if (topic && topic !== 'impact') {
    modal(
      fullMetric(topic),
      `<p>${labelInfo(topic)}</p><p>${t('Scores are averaged over all judged queries. Select a metric card to sort queries and apply thresholds to that metric.', '按所有已标注查询取平均。选择指标卡片即可按该指标排序并应用阈值。')}</p>`
    );
  } else if (topic === 'impact') modal(t('Evidence impact', '相关文档贡献'), `<p>${impact}</p>`);
  else
    modal(
      t('Methods & shortcuts', '计算方法与快捷键'),
      `${details}<p>${impact}</p>
    <p>${t('Click a metric to change the primary score. Select a document to pin its rank path. Arrows and J / K move through the filtered list. Press / to search.', '点击指标切换主分数，点击文档固定路径。方向键或 J / K 浏览筛选结果，按 / 搜索。')}</p>
    <p>${t('A lost hit means a query lost all relevant results within K. Dotted stubs denote items outside the displayed ranks. The extra row just below the cutoff is for context only.', '丢失命中表示前 K 名失去了所有相关文档。虚线短线表示另一侧在图外，截断线下的额外一行仅供参考。')}</p>`
    );
}

function showImport() {
  const pair = importMode === 'jsonl';
  const upload = (id, name, required = true) =>
    `<label class="file">${name}<input type="file" name="${id}" ${required ? 'required' : ''}></label>`;
  const sample = JSON.stringify({
    id: 'q1',
    query: 'Change plan',
    slice: 'Docs',
    relevant: { a: 2 },
    baseline: ['a', 'b'],
    candidate: ['b', 'a'],
  });
  modal(
    t('Import rankings', '导入检索结果'),
    `<div class="filters">
    <button data-mode="jsonl" class="${pair ? 'on' : ''}">${t('Paired JSONL', '配对 JSONL')}</button>
    <button data-mode="runs" class="${!pair ? 'on' : ''}">TREC / BEIR</button></div>
    <form id="import-form">
    ${
      pair
        ? `<p>${t('One object per line. Use string IDs, positive relevance grades and ranked document ID arrays.', '每行一个对象。ID 为字符串，相关度为正整数，排名为有序的文档 ID 数组。')}</p><pre>${h(sample)}</pre>
      ${upload('paired', t('JSONL file', 'JSONL 文件'), false)}
      <label class="file">${t('Or paste JSONL', '或直接粘贴 JSONL')}<textarea rows="3" name="paste" placeholder="${h(sample)}"></textarea></label>`
        : `<p>${t('Use a TREC qrels file, BEIR TSV or JSON map. Runs can be TREC (6 columns) or nested JSON score maps.', '请使用 TREC 标注、BEIR TSV 或 JSON 映射。结果可以是六列 TREC 文件或嵌套 JSON 得分映射。')}</p>
       ${upload('qrels', 'Qrels')}${upload('baseline', t('Baseline run', '基线结果'))}${upload('candidate', t('Candidate run', '候选结果'))}${upload('queries', t('Queries JSONL (optional)', '查询 JSONL（可选）'), false)}`
    }
    <div class="names"><label>${t('Baseline name', '基线名称')}<input name="nameA" maxlength="64" value="Baseline" required></label>
    <label>${t('Candidate name', '候选名称')}<input name="nameB" maxlength="64" value="Candidate" required></label></div>
    <p class="error" role="alert"></p>
    <div class="modal-foot"><span>${icon('lock', 15)} ${t('Local files only', '文件仅在本地读取')}</span>
    <button type="submit" class="btn dark">${t('Compare', '开始对比')} ${icon('arrow')}</button></div></form>`
  );
}

async function readImport(form) {
  const values = new FormData(form);
  async function textOf(key) {
    const file = values.get(key);
    if (!file?.name) return '';
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  }
  let input,
    extras = [0, 0];
  if (values.has('paired')) {
    const paste = values.get('paste').trim();
    if (paste && values.get('paired')?.name)
      throw Error(t('Choose one input method.', '请选择一种输入方式。'));
    input = parseJSONL(paste || (await textOf('paired')));
  } else {
    const files = {};
    for (const key of ['qrels', 'baseline', 'candidate', 'queries']) files[key] = await textOf(key);
    ({ rows: input, extras } = parseRuns(files));
  }
  const next = evaluate(input, {
    k: options.k,
    metric: options.metric,
    samples: input.length > 100000 ? 0 : 1000,
  });
  if (!dialog.open || !form.isConnected) return;
  resetReplay();
  rows = input;
  options = next.options;
  result = next;
  meta = { baseline: values.get('nameA'), candidate: values.get('nameB'), extras };
  dialog.close();
  jump();
}

function showExport() {
  const cases = [
    [
      'html',
      t('Interactive HTML', '交互式 HTML'),
      t('All rankings, labels and current thresholds', '所有排名、标注与当前阈值'),
    ],
    [
      'json',
      t('Scores & evidence · JSON', '分数和贡献 · JSON'),
      t('Summary, checks and per-query contributions', '摘要、门禁和逐查询贡献'),
    ],
    [
      'all',
      t('Paired dataset · JSONL', '完整配对数据 · JSONL'),
      t('All queries in reusable input format', '可复用的全部查询'),
    ],
    ...(view === 'compare' && current()
      ? [
          [
            'case',
            t('Selected query · JSONL', '当前查询 · JSONL'),
            t('One reproducible case with both rankings', '包含两套排名的单条复现样本'),
          ],
        ]
      : []),
    [
      'worse',
      t('Regressions · JSONL', '退步查询 · JSONL'),
      t('Only queries with a lower primary score', '仅主指标下降的查询'),
    ],
    ...(view === 'compare'
      ? [
          [
            'filtered',
            t('Filtered queries · JSONL', '当前筛选 · JSONL'),
            t('All rows matching the current filters', '所有符合当前筛选条件的查询'),
          ],
        ]
      : []),
  ];
  modal(
    t('Export results', '导出结果'),
    `<p>${t('Exports may contain sensitive query text and document IDs. Review before sharing.', '导出文件可能含有敏感查询文本与文档 ID，分享前请检查。')}</p>
  <label class="mask-option"><input type="checkbox" id="mask"><span>${t('Remove text and replace IDs, group and run names', '去除原文，替换 ID、分组名和检索版本名')}<small>${t('Ranking patterns and grades remain visible.', '排名关系和相关度标注仍然可见。')}</small></span></label>
  ${cases.map(([id, name, desc]) => `<button class="download" data-download="${id}" ${(id === 'worse' && !result.summary.scores[options.metric].down) || (id === 'filtered' && !visible.length) ? 'disabled' : ''}>${icon('doc', 20)}<span><b>${name}</b><small>${desc}</small></span>${icon('download', 18)}</button>`).join('')}`
  );
}

function saveFile(type) {
  let body, extension;
  const masked = find('#mask').checked;
  const exportedRows = masked ? maskRows(rows) : rows;
  const exportedMeta = masked
    ? { masked: true, demo: meta.demo, extras: meta.extras, baseline: 'Baseline', candidate: 'Candidate' }
    : meta;
  if (type === 'html') {
    const copy = document.documentElement.cloneNode(true);
    copy.querySelector('#app').replaceChildren();
    const popup = copy.querySelector('#dialog');
    popup.replaceChildren();
    popup.removeAttribute('open');
    popup.removeAttribute('aria-labelledby');
    copy.querySelector('#dataset').textContent = JSON.stringify({
      rows: exportedRows,
      options,
      meta: { ...exportedMeta, lang: zh ? 'zh' : 'en' },
    })
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e')
      .replaceAll('&', '\\u0026');
    body = '<!doctype html>\n' + copy.outerHTML;
    extension = 'html';
  } else if (type === 'json') {
    body =
      JSON.stringify(toReport(masked ? evaluate(exportedRows, options) : result, exportedMeta), null, 2) +
      '\n';
    extension = 'json';
  } else {
    const items =
      type === 'case'
        ? [current()]
        : type === 'filtered'
          ? visible
          : type === 'worse'
            ? result.items.filter(isWorse).sort((a, b) => a.delta[options.metric] - b.delta[options.metric])
            : result.items;
    const byId = masked ? new Map(rows.map((row, i) => [row.id, exportedRows[i]])) : null;
    body = items.map((x) => JSON.stringify(masked ? byId.get(x.row.id) : x.row) + '\n').join('');
    extension = 'jsonl';
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([body], { type: 'application/octet-stream' }));
  link.download = 'rankfall-' + (masked ? 'masked-' : '') + type + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  dialog.close();
}

function jump(nextFilter = 'all', nextSlice = '') {
  view = 'compare';
  filter = nextFilter;
  slice = nextSlice;
  search = '';
  order = 'asc';
  pinned = null;
  render();
  window.scrollTo(0, 0);
}
function selectItem(i) {
  if (!visible[i]) return;
  const oldIndex = selectedIndex;
  selectedIndex = i;
  chosen = visible[i].row.id;
  pinned = null;
  if (Math.floor(i / pageSize) !== page) renderPage();
  else
    for (const idx of [oldIndex, i]) {
      const node = find(`[data-index="${idx}"]`);
      node.classList.toggle('chosen', idx === i);
      node.setAttribute('aria-pressed', String(idx === i));
    }
  renderDetail(i);
}
function setDepth(k) {
  if (view === 'compare' && filter !== 'all') filter = 'all';
  refresh({ ...options, k });
}

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    if (form.id === 'budget-form') {
      budget = String(Number(find('#budget').value));
      showReplay(replayIndex.withinBudget(Number(budget)), true);
    } else if (form.id === 'gates') {
      const next = { ...options };
      for (const [key, value] of new FormData(form)) {
        if (!value) delete next[key];
        else next[key] = Number(value);
      }
      refresh(next);
    } else if (form.id === 'import-form') {
      form.querySelector('button[type=submit]').disabled = true;
      await readImport(form);
    } else if (form.id === 'depth-form') {
      setDepth(Number(new FormData(form).get('k')));
      dialog.close();
    }
  } catch (err) {
    errorInForm(form, err);
  } finally {
    if (form.isConnected) form.querySelector('button[type=submit]').disabled = false;
  }
});
document.addEventListener('change', (event) => {
  const node = event.target;
  if (node.id === 'slice') {
    slice = node.value;
    updateList(false);
  }
  if (node.id === 'cutoff') {
    if (node.value === 'custom') {
      node.value = options.k;
      modal(
        t('Custom cutoff', '自定义截断深度'),
        `<form id="depth-form"><label>Top K<input type="number" name="k" min="1" max="1000" required value="${options.k}"></label>
        <p class="error"></p><button class="btn dark" type="submit">${t('Apply', '应用')}</button></form>`
      );
    } else setDepth(Number(node.value));
  }
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'replay') showReplay(replayIndex.at(Number(event.target.value)));
  if (event.target.id === 'search') {
    search = event.target.value;
    updateList(false);
  }
});

document.addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (!btn || btn.disabled) return;
  const d = btn.dataset;
  if (d.view) {
    view = d.view;
    render(true);
    if (btn.closest('.replay-note')) find('#replay-panel')?.scrollIntoView({ block: 'center' });
  }
  if (d.depth) showReplay(replayIndex.at(Number(d.depth)));
  if (d.metric) refresh({ ...options, metric: d.metric }, false);
  if (d.filter) {
    filter = d.filter;
    updateList(false);
  }
  if (d.index !== undefined) {
    selectItem(+d.index);
    if (window.matchMedia('(max-width: 900px)').matches) find('#detail').scrollIntoView({ block: 'start' });
  }
  if (d.info) help(d.info);
  if (d.mode) {
    importMode = d.mode;
    showImport();
  }
  if (d.download) saveFile(d.download);
  if (d.jump) jump(d.jump);
  if (d.group !== undefined) jump('all', result.slices[+d.group].name);
  if (d.k) setDepth(+d.k);
  if (d.doc !== undefined) {
    const docs = docList(current().row);
    pinned = pinned === docs[+d.doc] ? null : docs[+d.doc];
    for (const el of root.querySelectorAll('[data-doc]'))
      el.setAttribute('aria-pressed', String(docs[el.dataset.doc] === pinned));
    docFocus(docs.indexOf(pinned));
  }
  switch (d.act) {
    case 'clear':
      jump();
      break;
    case 'sort':
      order = order === 'asc' ? 'desc' : 'asc';
      updateList(false);
      break;
    case 'item-prev':
    case 'item-next':
      selectItem(selectedIndex + (d.act === 'item-prev' ? -1 : 1));
      break;
    case 'page-prev':
    case 'page-next':
      selectItem((page + (d.act === 'page-prev' ? -1 : 1)) * pageSize);
      break;
    case 'lang':
      zh = !zh;
      render(true);
      break;
    case 'import':
      showImport();
      break;
    case 'export':
      showExport();
      break;
    case 'close':
      dialog.close();
      break;
    case 'help':
      help();
      break;
  }
});
root.addEventListener('mouseover', (event) => {
  const doc = event.target.closest('[data-doc]');
  if (doc && !pinned) docFocus(+doc.dataset.doc);
});
root.addEventListener('mouseout', (event) => {
  if (event.target.closest('[data-doc]') && !pinned) docFocus(-1);
});
document.addEventListener('keydown', (event) => {
  if (
    dialog.open ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    view !== 'compare' ||
    event.target.matches('input,select,textarea')
  )
    return;
  if (event.key === '/') {
    event.preventDefault();
    find('#search').focus();
    return;
  }
  const dir = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1 }[event.key];
  if (dir) {
    event.preventDefault();
    selectItem(selectedIndex + dir);
  }
});
render();
