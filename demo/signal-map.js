const TYPES = ['痛点', '测评', '场景', '卖点'];
const PRODUCTS = ['通勤杯', '便携雨伞', '桌面收纳盒'];
const SCRIPTS = [
  '从早高峰忘带杯或桌面散落的真实痛点切入，前 3 秒交代使用摩擦。',
  '近景展示杯身结构、开合阻尼或防滑细节，用直观画面替代口头承诺。',
  '还原通勤地铁、工位与书桌的日常场景，建立具体使用画面感。',
  '逐条列出可核验的容量、材质与分区规格，最后平稳收尾。',
];

const DATA = Array.from({ length: 36 }, (_, i) => {
  const cost = 400 + (i * 137) % 3300;
  const roi = 1.05 + ((i * 53) % 260) / 100;
  return {
    id: 'M' + String(i + 1).padStart(3, '0'),
    name: `${TYPES[i % 4]} · ${PRODUCTS[i % 3]} #${i + 1}`,
    account: Math.floor(i / 4) % 2 ? '示例 B' : '示例 A',
    type: TYPES[i % 4],
    product: PRODUCTS[i % 3],
    cost,
    gmv: Math.round(cost * roi),
    script: SCRIPTS[i % 4],
    state: i % 7 === 0 ? '待复核' : '已匹配',
  };
});

// Two localized entry points share the fixture and all analysis logic.
const en = document.documentElement.lang === 'en';
const englishTypes = ['Pain point', 'Review', 'Use case', 'Feature'];
const englishCsvTypes = ['Pain', 'Review', 'Scene', 'Feature'];
const englishProducts = ['Tumbler', 'Umbrella', 'Organizer'];
const englishScripts = [
  'Open with a real point of friction, such as forgetting a tumbler in the morning rush or a cluttered desk. Set up the problem in the first three seconds.',
  'Use close-ups of the construction, opening action, or anti-slip details. Let the footage show the benefit instead of making a verbal promise.',
  'Show the product on the metro, at a workstation, or at a desk to give the audience a concrete everyday use case.',
  'List verifiable details such as capacity, materials, and compartments, then end with a measured closing line.',
];
const typeColors = ['#a75a4e', '#456e99', '#43796a', '#8a6738'];
const t = (zh, eng) => en ? eng : zh;
const el = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const number = n => n.toLocaleString(en ? 'en-US' : 'zh-CN');
const money = n => '¥' + number(n);
const sum = (arr, k) => arr.reduce((a, r) => a + r[k], 0);
const roi = r => r.gmv / r.cost;
const typeName = v => en ? englishTypes[TYPES.indexOf(v)] : v;
const itemName = r => en ? `${typeName(r.type)} · ${englishProducts[PRODUCTS.indexOf(r.product)]} #${Number(r.id.slice(1))}` : r.name;
const accountName = a => en ? a.replace('示例', 'Sample') : a;
const scriptText = r => en ? englishScripts[TYPES.indexOf(r.type)] : r.script;
const statusText = r => r.state === '待复核' ? t('待复核', 'Review') : t('已匹配', 'Matched');
const costLine = 1850;
const quads = {
  all: [t('全部象限', 'All quadrants'), t('全部象限', 'All quadrants')],
  scale: [t('放量主力', 'Scale leaders'), t('高消耗 / 高 ROI', 'High spend / high ROI')],
  potential: [t('高效潜力', 'Potential'), t('低消耗 / 高 ROI', 'Low spend / high ROI')],
  risk: [t('高耗警戒', 'High-spend risk'), t('高消耗 / 低 ROI', 'High spend / low ROI')],
  observe: [t('低耗观察', 'Watch'), t('低消耗 / 低 ROI', 'Low spend / low ROI')],
};
const state = { account: '', kind: '', query: '', sort: 'cost', quad: 'all', selectedId: '', compareIds: [] };
const mobile = matchMedia('(max-width: 800px)');
const sc = el('scatterSvg');
const detail = el('detailDialog');
const comparison = el('compareDialog');
let currentRows = [];
let weightedRoi = 2;

function classify(r, threshold) {
  return r.cost >= costLine ? (roi(r) >= threshold ? 'scale' : 'risk') : (roi(r) >= threshold ? 'potential' : 'observe');
}

function getContext() {
  const q = state.query.trim().toLowerCase();
  return DATA.filter(r => (!state.account || r.account === state.account) &&
    (!q || [itemName(r), r.name, r.product, r.id].join(' ').toLowerCase().includes(q)));
}

function scopeModel() {
  const context = getContext();
  const base = context.filter(r => !state.kind || r.type === state.kind);
  const baseCost = sum(base, 'cost');
  const threshold = baseCost ? sum(base, 'gmv') / baseCost : 2.0;
  const matchingQuadrant = r => state.quad === 'all' || classify(r, threshold) === state.quad;
  // Keep the alternate type buckets visible during cross-filtering, evaluated
  // against the same currently drawn quadrant lines.
  return { threshold, breakdown: context.filter(matchingQuadrant), shown: base.filter(matchingQuadrant)
    .sort((a, b) => state.sort === 'roi' ? roi(b) - roi(a) : b.cost - a.cost) };
}

function renderPlot() {
  const rect = sc.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const w = Math.round(rect.width), h = Math.round(rect.height);
  const narrow = w < 550;
  const l = narrow ? 34 : 47, r = w - (narrow ? 15 : 21), top = 30, bottom = h - 51;
  const sx = v => l + v / 3900 * (r - l);
  const sy = v => bottom - v / 4 * (bottom - top);
  const cx = sx(costLine), cy = sy(weightedRoi);
  sc.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const focused = sc.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
  const box = (left, y, right, end, fill) => `<rect x="${left}" y="${y}" width="${right-left}" height="${end-y}" fill="${fill}"/>`;
  let graphics = '<g aria-hidden="true">' +
    box(l, top, cx, cy, '#edf5f2') + box(cx, top, r, cy, '#e5f0ee') +
    box(l, cy, cx, bottom, '#f4f7f8') + box(cx, cy, r, bottom, '#f8efec');
  for (const v of [0, 1, 2, 3, 4]) {
    graphics += `<path d="M${l} ${sy(v)}H${r}" stroke="#cddadc" stroke-width=".75"/><text class="tick-label" x="${l-8}" y="${sy(v)+4}" text-anchor="end">${v.toFixed(1)}</text>`;
  }
  for (const v of [0, 1000, 2000, 3000]) {
    graphics += `<path d="M${sx(v)} ${top}V${bottom}" stroke="#cddadc" stroke-width=".75"/><text class="tick-label" x="${sx(v)}" y="${bottom+19}" text-anchor="middle">${money(v)}</text>`;
  }
  graphics += `<path d="M${l} ${top}V${bottom}H${r}" fill="none" stroke="#9eb4b9"/>
    <path d="M${l} ${cy}H${r}M${cx} ${top}V${bottom}" fill="none" stroke="#6b9297" stroke-dasharray="4 4"/>
    <text class="axis-label" x="${l}" y="${top-11}">ROI</text>
    <text class="axis-label" x="${r}" y="${h-9}" text-anchor="end">${t('消耗（CNY）','Spend (CNY)')}</text>
    <text class="plot-label" x="${l+9}" y="${top+17}">${t('高效潜力','Potential')}</text>
    <text class="plot-label" x="${r-9}" y="${top+17}" text-anchor="end">${t('放量主力','Scale leaders')}</text>
    <text class="plot-label" x="${l+9}" y="${bottom-10}">${t('低耗观察','Watch')}</text>
    <text class="plot-label risk" x="${r-9}" y="${bottom-10}" text-anchor="end">${t('高耗警戒','High-spend risk')}</text>
    </g>`;
  const marks = currentRows.map(row => {
    const selected = row.id === state.selectedId;
    const pinned = state.compareIds.includes(row.id);
    const label = `${row.id} · ${itemName(row)} · ${money(row.cost)} · ROI ${roi(row).toFixed(2)}`;
    return {
      row,
      mark: `<g class="mark${state.selectedId && !selected && !pinned ? ' is-muted' : ''}" role="button" tabindex="0" aria-label="${esc(label)}" aria-pressed="${selected}" data-id="${row.id}" transform="translate(${sx(row.cost)},${sy(roi(row))})">
        <title>${esc(label)}</title>
        <circle class="hit" r="${narrow ? 12 : 11}" fill="transparent"/>
        ${selected || pinned ? `<circle r="10" fill="none" stroke="${selected ? '#155b62' : '#667d93'}" stroke-width="1.6"${selected ? '' : ' stroke-dasharray="2 2"'} pointer-events="none"/>` : ''}
        <circle class="point" r="${selected ? 6.3 : 5.2}" fill="${typeColors[TYPES.indexOf(row.type)]}" stroke="white" stroke-width="1.3" pointer-events="none"/>
      </g>`,
    };
  });
  // Paint and tab through points left-to-right; keep overlapping points reachable via the ledger.
  graphics += marks.sort((a, b) => a.row.cost - b.row.cost).map(m => m.mark).join('');
  sc.innerHTML = graphics;
  if (focused) sc.querySelector(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
}

const metric = (label, value) => `<div class="kpi"><dt>${label}</dt><dd>${value}</dd></div>`;
const evidenceNumbers = row => `<dl class="detail-nums">
  <div><dt>${t('消耗', 'Spend')}</dt><dd>${money(row.cost)}</dd></div>
  <div><dt>GMV</dt><dd>${money(row.gmv)}</dd></div>
  <div><dt>ROI</dt><dd>${roi(row).toFixed(2)}</dd></div>
</dl>`;

function renderInspector() {
  const selected = currentRows.find(row => row.id === state.selectedId);
  const insp = el('inspectorBox');
  const heading = `<div><div class="eyebrow">02 / EVIDENCE</div><h2 id="evidenceTitle">${t('口播核验','Creative evidence')}</h2></div>`;
  if (!selected) {
    insp.innerHTML = `<div class="detail-heading">${heading}</div><p class="empty-note">${currentRows.length
      ? t('点选图中的圆点或明细中的素材，查看对应指标和口播。', 'Select a point or a ledger entry to see its metrics and script.')
      : t('没有匹配的素材，试着放宽筛选条件。', 'No matching creatives. Try widening the filters.')}</p>`;
    return;
  }
  const inCompare = state.compareIds.includes(selected.id);
  const atLimit = state.compareIds.length === 2 && !inCompare;
  insp.innerHTML = `<div class="detail-heading">${heading}<span class="status ${selected.state === '待复核' ? 'risk' : ''}">${statusText(selected)}</span></div>
    <h3 class="detail-name">${esc(itemName(selected))}</h3>
    <div class="detail-meta">${selected.id} / ${esc(accountName(selected.account))} / ${quads[classify(selected, weightedRoi)][1]}</div>
    ${evidenceNumbers(selected)}
    <p class="excerpt-label">${t('样例口播提要', 'SAMPLE SCRIPT NOTES')}</p><p class="excerpt">${esc(scriptText(selected))}</p>
    <button id="pinCompare" class="btn quiet add-compare" type="button" aria-pressed="${inCompare}"${atLimit ? ' disabled' : ''}>${inCompare
      ? t('− 移出对比','− Remove from comparison')
      : atLimit ? t('对比已满，请先移出一条','Comparison full · remove one first') : t('+ 加入对比','+ Add to comparison')}</button>`;
}

function renderLedger() {
  const table = el('rowsBody');
  const list = el('ledgerList');
  const focused = document.activeElement.dataset.rowButton;
  const fromMobile = list.contains(document.activeElement);
  table.innerHTML = currentRows.map(row => {
    const selected = row.id === state.selectedId;
    return `<tr data-row="${row.id}" class="${selected ? 'is-selected' : ''}">
      <td><button type="button" class="row-button" data-row-button="${row.id}" aria-pressed="${selected}"><small>${row.id} · ${esc(typeName(row.type))}</small>${esc(itemName(row))}</button></td>
      <td>${money(row.cost)}</td><td>${roi(row).toFixed(2)}</td>
      <td><span class="status ${row.state === '待复核' ? 'risk' : ''}">${statusText(row)}</span></td>
    </tr>`;
  }).join('') || `<tr><td colspan="4">${t('无匹配素材','No matching creatives')}</td></tr>`;
  list.innerHTML = currentRows.map(row => `<li data-row="${row.id}"><button type="button" class="list-button" data-row-button="${row.id}" aria-pressed="${row.id === state.selectedId}">
    <span>${esc(itemName(row))}<small>${row.id} · ${money(row.cost)} · ${statusText(row)}</small></span>
    <span class="list-roi">ROI ${roi(row).toFixed(2)}</span>
  </button></li>`).join('') || `<li class="empty-note">${t('无匹配素材','No matching creatives')}</li>`;
  if (focused) (fromMobile ? list : table).querySelector(`[data-row-button="${focused}"]`)?.focus({ preventScroll: true });
}

function renderComparison() {
  const pins = state.compareIds.map(id => DATA.find(r => r.id === id));
  el('compareCount').textContent = `${pins.length} / 2`;
  el('compareBody').innerHTML = `<p class="empty-note">${pins.length < 2
    ? t('在素材证据中选择「加入对比」，最多保留两条。切换筛选条件不会丢失对比素材。', 'Choose “Add to comparison” in a creative’s evidence. You can keep two creatives, even when filters change.')
    : t('对照这两条素材的指标和口播。数据表现要结合内容来阅读。', 'Compare metrics and script notes to interpret each creative in context.')}</p>
    <div class="compare-grid">${pins.map(row => `<article class="compare-item">
      <div class="eyebrow">${row.id} / ${esc(accountName(row.account))}</div><h3 class="detail-name">${esc(itemName(row))}</h3>
      ${evidenceNumbers(row)}<p class="excerpt">${esc(scriptText(row))}</p>
      <button type="button" class="btn quiet" data-remove="${row.id}" aria-label="${t('移出','Remove')} ${row.id}">${t('移出对比','Remove')}</button>
    </article>`).join('')}</div>`;
}

function announce(message) { el('announcement').textContent = message; }

function render() {
  const { shown, threshold, breakdown } = scopeModel();
  currentRows = shown;
  weightedRoi = threshold;
  if (!shown.some(r => r.id === state.selectedId)) state.selectedId = '';
  const cost = sum(shown, 'cost'), gmv = sum(shown, 'gmv');
  el('kpiRibbon').innerHTML = metric(t('总消耗','Spend'), money(cost)) + metric(t('成交 GMV','GMV'), money(gmv)) +
    metric(t('加权 ROI','Weighted ROI'), cost ? (gmv / cost).toFixed(2) : '—') +
    metric(t('当前样本','Creatives'), `${shown.length} / ${DATA.length}`);
  el('avgCrossLabel').textContent = `${t('分界','Lines')}  ${money(costLine)} · ROI ${threshold.toFixed(2)}`;
  el('rowCount').textContent = `${shown.length} ${t('条','ROWS')}`;
  el('export').disabled = !shown.length;
  el('clearSelection').hidden = !state.selectedId;
  el('chartEmpty').hidden = !!shown.length;
  el('filterCount').textContent = [state.account, state.kind, state.query.trim(), state.sort !== 'cost'].filter(Boolean).length || '';
  el('kind').value = state.kind;
  for (const button of el('quadTabs').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.quad === state.quad));
  el('typeStrip').querySelectorAll('button').forEach((button, i) => {
    const group = breakdown.filter(r => r.type === TYPES[i]);
    const typeCost = sum(group, 'cost');
    const typeRoi = typeCost ? sum(group, 'gmv') / typeCost : 0;
    button.setAttribute('aria-pressed', String(state.kind === TYPES[i]));
    button.innerHTML = `<span class="type-top"><span>${typeName(TYPES[i])}</span><strong>${typeCost ? typeRoi.toFixed(2) : '—'}</strong></span>
      <span class="type-bar-track" aria-hidden="true"><span class="type-bar-fill" style="width:${Math.min(100, typeRoi / 4 * 100)}%;background:${typeColors[i]}"></span></span>
      <span class="type-caption"><span>${group.length} ${t('条','rows')}</span><span>ROI</span></span>`;
  });
  renderPlot();
  renderInspector();
  renderLedger();
  renderComparison();
}

function revealLedgerRow(id) {
  const scroll = el('ledgerScroll');
  const ledger = mobile.matches ? el('ledgerList') : el('rowsBody');
  const row = ledger.querySelector(`[data-row="${id}"]`);
  if (!row) return;
  const a = scroll.getBoundingClientRect(), b = row.getBoundingClientRect();
  const sticky = scroll.querySelector('thead tr').getBoundingClientRect().height;
  if (b.top < a.top + sticky) scroll.scrollTop += b.top - a.top - sticky;
  else if (b.bottom > a.bottom) scroll.scrollTop += b.bottom - a.bottom;
}

function select(id, origin) {
  if (!currentRows.some(row => row.id === id)) return;
  state.selectedId = id;
  render();
  if (origin === 'plot') revealLedgerRow(id);
  const row = currentRows.find(r => r.id === id);
  announce(`${t('已选中','Selected')} ${id} · ROI ${roi(row).toFixed(2)}`);
  if (mobile.matches && !detail.open) detail.showModal();
}

function options(target, items) {
  el(target).innerHTML = items.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
}
options('account', [['', t('全部账户','All accounts')], ['示例 A', accountName('示例 A')], ['示例 B', accountName('示例 B')]]);
options('kind', [['', t('全部类型','All types')], ...TYPES.map(v => [v, typeName(v)])]);
options('sort', [['cost', t('按消耗排序','Sort: Spend')], ['roi', t('按 ROI 排序','Sort: ROI')]]);
el('quadTabs').innerHTML = Object.entries(quads).map(([key, [label, description]]) =>
  `<button type="button" class="q-btn" data-quad="${key}" aria-pressed="false" title="${description}">${label}</button>`).join('');
el('typeStrip').innerHTML = TYPES.map((_, i) => `<button type="button" class="type-cell" data-type-index="${i}"></button>`).join('');

sc.addEventListener('click', e => {
  const mark = e.target.closest('[data-id]');
  if (mark) select(mark.dataset.id, 'plot');
});
sc.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-id]')) {
    e.preventDefault();
    select(e.target.dataset.id, 'plot');
  }
});
for (const key of ['rowsBody', 'ledgerList']) {
  el(key).addEventListener('click', e => {
    const row = e.target.closest('[data-row]');
    if (row) select(row.dataset.row, 'ledger');
  });
}
for (const id of ['account', 'kind', 'query', 'sort']) {
  el(id).addEventListener(id === 'query' ? 'input' : 'change', e => {
    state[id] = e.target.value;
    render();
    announce(`${currentRows.length} ${t('条匹配素材','matching creatives')}`);
  });
}
el('quadTabs').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  state.quad = button.dataset.quad;
  render();
  announce(`${currentRows.length} ${t('条匹配素材','matching creatives')}`);
});
el('typeStrip').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const kind = TYPES[button.dataset.typeIndex];
  state.kind = state.kind === kind ? '' : kind;
  render();
  announce(`${currentRows.length} ${t('条匹配素材','matching creatives')}`);
});
el('clear').addEventListener('click', () => {
  Object.assign(state, { account: '', kind: '', query: '', sort: 'cost', quad: 'all', selectedId: '' });
  el('account').value = el('query').value = '';
  el('sort').value = 'cost';
  el('ledgerScroll').scrollTop = 0;
  render();
  announce(t('已重置筛选','Filters reset'));
});
el('clearSelection').addEventListener('click', () => {
  state.selectedId = '';
  render();
  el('quadTabs').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
});
el('filterToggle').addEventListener('click', e => {
  const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
  e.currentTarget.setAttribute('aria-expanded', String(open));
  el('filterStrip').classList.toggle('is-open', open);
});
el('inspectorBox').addEventListener('click', e => {
  if (!e.target.closest('#pinCompare') || !state.selectedId) return;
  const removing = state.compareIds.includes(state.selectedId);
  if (removing) state.compareIds = state.compareIds.filter(id => id !== state.selectedId);
  else if (state.compareIds.length < 2) state.compareIds.push(state.selectedId);
  render();
  el('pinCompare')?.focus({ preventScroll: true });
  announce(`${state.selectedId} ${removing ? t('已移出对比','removed from comparison') : t('已加入对比','added to comparison')}`);
});
el('compareOpen').addEventListener('click', () => comparison.showModal());
el('compareBody').addEventListener('click', e => {
  const button = e.target.closest('[data-remove]');
  if (!button) return;
  state.compareIds = state.compareIds.filter(id => id !== button.dataset.remove);
  render();
  (el('compareBody').querySelector('button') || comparison.querySelector('[data-close]')).focus({ preventScroll: true });
});
for (const dialog of [detail, comparison]) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  // Consume dialog Escape locally; preserve the existing portfolio overlay shortcut otherwise.
  dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation(); });
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
}

function adaptInspector() {
  if (!mobile.matches && detail.open) detail.close();
  (mobile.matches ? el('mobileDetail') : el('desktopDetail')).append(el('inspectorBox'));
  renderPlot();
}
mobile.addEventListener('change', adaptInspector);
new ResizeObserver(renderPlot).observe(sc);
el('export').addEventListener('click', () => {
  if (!currentRows.length) return;
  const fields = en
    ? [['ID','Name','Type','Cost','GMV'], ...currentRows.map(r => {
      const type = englishCsvTypes[TYPES.indexOf(r.type)];
      return [r.id, `${type} · ${englishProducts[PRODUCTS.indexOf(r.product)]} #${Number(r.id.slice(1))}`, type, r.cost, r.gmv];
    })]
    : [['素材ID','素材名称','账户','类型','商品','消耗','GMV','ROI','状态'], ...currentRows.map(r => [r.id,r.name,r.account,r.type,r.product,r.cost,r.gmv,roi(r).toFixed(2),r.state])];
  const quote = value => /[",\r\n]/.test(String(value)) ? '"' + String(value).replace(/"/g, '""') + '"' : String(value);
  const csv = (en ? '' : '\uFEFF') + fields.map(row => row.map(quote).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.download = en ? 'materials.csv' : 'material-analytics.csv';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
});
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && window.parent !== window && !detail.open && !comparison.open) {
    window.parent.postMessage({ type: 'rizet-demo-close' }, '*');
  }
});
adaptInspector();
render();
