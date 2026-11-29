import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import ExcelJS from 'exceljs';

type Cell = string | number | boolean | null;
type TableRow = Record<string, Cell>;

function value(cell: ExcelJS.CellValue): Cell {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'object') return String(cell);
  return cell;
}

async function sheetRows(path: string, sheetName: string): Promise<TableRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const sheet = workbook.getWorksheet(sheetName);
  if (!sheet) return [];
  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, index) => { headers[index] = String(value(cell.value) ?? ''); });
  const rows: TableRow[] = [];
  for (let index = 2; index <= sheet.rowCount; index += 1) {
    const row: TableRow = {};
    for (let column = 1; column < headers.length; column += 1) if (headers[column]) row[headers[column]] = value(sheet.getRow(index).getCell(column).value);
    if (Object.values(row).some(item => item !== null && item !== '')) rows.push(row);
  }
  return rows;
}

export async function createScriptPerformanceHtmlReport(sourcePath: string, outputPath: string, period: string): Promise<void> {
  const [overview, openings, structures, lowSamples] = await Promise.all([
    sheetRows(sourcePath, '全产品概览'), sheetRows(sourcePath, '开头类型表现'), sheetRows(sourcePath, '脚本结构表现'), sheetRows(sourcePath, '低样本与极端'),
  ]);
  const payload = JSON.stringify({ period, overview, openings, structures, lowSamples }).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>产品脚本表现报告</title>
<style>
:root{color-scheme:dark;--bg:#08111f;--panel:#0f1c2e;--panel-2:#13243a;--line:#243a55;--ink:#f1f6fc;--muted:#a6b8cc;--cyan:#62d2e6;--lime:#a9df6b;--amber:#ffbd6a;--rose:#fb8b9c}*{box-sizing:border-box}body{margin:0;background:var(--bg);font:14px/1.5 Inter,"Microsoft YaHei",system-ui,sans-serif;color:var(--ink)}.shell{max-width:1440px;margin:auto;padding:32px 28px 64px}.mast{display:flex;justify-content:space-between;gap:24px;align-items:end;border-bottom:1px solid var(--line);padding-bottom:26px}.mast h1{font-size:32px;letter-spacing:-.025em;margin:0 0 8px}.mast p{margin:0;color:var(--muted)}.stamp{font-variant-numeric:tabular-nums;color:var(--cyan);text-align:right}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:var(--line);border:1px solid var(--line);margin:24px 0}.metric{background:var(--panel);padding:18px 20px}.metric b{font-size:26px;display:block;letter-spacing:-.02em}.metric span{color:var(--muted);font-size:12px}.controls{display:flex;justify-content:space-between;gap:16px;align-items:center;margin:28px 0 14px}.select{background:var(--panel);color:var(--ink);border:1px solid var(--line);padding:10px 12px;border-radius:8px;min-width:250px}.tabs{display:flex;gap:8px;flex-wrap:wrap}.tabs button{border:1px solid var(--line);background:transparent;color:var(--muted);padding:8px 12px;border-radius:7px;cursor:pointer}.tabs button.active{background:var(--cyan);color:#06121f;border-color:var(--cyan);font-weight:700}.grid{display:grid;grid-template-columns:1.2fr .8fr;gap:20px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px}.panel h2{font-size:16px;margin:0 0 4px}.sub{color:var(--muted);font-size:12px;margin:0 0 18px}.bar{display:grid;grid-template-columns:minmax(120px,1fr) 2fr 76px;gap:12px;align-items:center;margin:12px 0}.bar label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.track{height:9px;background:#1b2b42;border-radius:999px;overflow:hidden}.fill{height:100%;border-radius:inherit;background:var(--cyan)}.bar em{font-style:normal;text-align:right;font-variant-numeric:tabular-nums;color:#dbeaf8}.insight{padding:14px 0;border-bottom:1px solid var(--line)}.insight:last-child{border:0}.badge{font-size:11px;border-radius:999px;padding:3px 7px;margin-right:6px;display:inline-block}.click{background:rgba(98,210,230,.18);color:var(--cyan)}.conv{background:rgba(169,223,107,.16);color:var(--lime)}.warn{background:rgba(255,189,106,.15);color:var(--amber)}.table-wrap{overflow:auto;margin-top:20px}.table{width:100%;border-collapse:collapse;font-size:12px}.table th{text-align:left;color:var(--muted);font-weight:600;padding:10px;border-bottom:1px solid var(--line);white-space:nowrap}.table td{padding:10px;border-bottom:1px solid rgba(36,58,85,.7);vertical-align:top}.table tr:last-child td{border:0}.muted{color:var(--muted)}.empty{padding:24px;color:var(--muted)}@media(max-width:850px){.shell{padding:22px 16px}.mast{display:block}.stamp{text-align:left;margin-top:14px}.metrics{grid-template-columns:repeat(2,1fr)}.grid{grid-template-columns:1fr}.controls{display:block}.select{width:100%;margin-top:12px}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
</style></head><body><main class="shell"><header class="mast"><div><h1>产品脚本表现报告</h1><p>以视频脚本开头与完整结构为单位，比较点击、成交与样本可靠性。</p></div><div class="stamp" id="period"></div></header><section class="metrics" id="metrics"></section><section class="controls"><div class="tabs" id="tabs"></div><select class="select" id="product"></select></section><section class="grid"><article class="panel"><h2 id="chartTitle"></h2><p class="sub">只展示当前产品中满足可参考门槛的类型；按所选指标排序。</p><div id="bars"></div></article><aside class="panel"><h2>本产品可执行结论</h2><p class="sub">高点击与高转化均需同时满足：≥3条脚本、消耗≥50、点击≥20、成交≥3。</p><div id="insights"></div></aside></section><section class="panel table-wrap"><h2 id="tableTitle"></h2><p class="sub">“样本偏少/极端”已单列，不宜直接复用。</p><table class="table"><thead id="thead"></thead><tbody id="tbody"></tbody></table></section></main><script>const D=${payload};const $=s=>document.querySelector(s);let mode='openings',metric='点击率';const n=x=>Number(x||0),pct=x=>(n(x)*100).toFixed(2)+'%',money=x=>'¥'+n(x).toLocaleString('zh-CN',{maximumFractionDigits:0});const products=[...new Set(D.overview.map(x=>x['产品系列']))].sort((a,b)=>a.localeCompare(b,'zh-CN'));function metricSummary(){const all=D.overview.reduce((a,x)=>({samples:a.samples+n(x['脚本样本数']),spend:a.spend+n(x['整体消耗']),clicks:a.clicks+n(x['点击次数']),orders:a.orders+n(x['成交订单数'])}),{samples:0,spend:0,clicks:0,orders:0});$('#metrics').innerHTML=[['脚本样本',all.samples.toLocaleString()],['整体消耗',money(all.spend)],['点击次数',all.clicks.toLocaleString()],['成交订单',all.orders.toLocaleString()]].map(x=>'<div class="metric"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>').join('')}function current(){const product=$('#product').value;return (mode==='openings'?D.openings:D.structures).filter(x=>x['产品系列']===product)}function render(){const rows=current(),good=rows.filter(x=>x['样本判断']==='可参考').sort((a,b)=>n(b[metric])-n(a[metric]));$('#chartTitle').textContent=(mode==='openings'?'开头类型':'脚本结构')+' · '+metric;const max=Math.max(...good.map(x=>n(x[metric])),1);$('#bars').innerHTML=good.length?good.slice(0,8).map(x=>'<div class="bar"><label title="'+x['类型']+'">'+x['类型']+'</label><div class="track"><div class="fill" style="width:'+(n(x[metric])/max*100)+'%"></div></div><em>'+pct(x[metric])+'</em></div>').join(''):'<div class="empty">当前产品没有达到可参考门槛的分组，请以低样本表为准。</div>';const picks=good.filter(x=>x['点击结论']==='高点击参考'||x['转化结论']==='高转化参考').slice(0,5);$('#insights').innerHTML=picks.length?picks.map(x=>'<div class="insight">'+(x['点击结论']?'<span class="badge click">高点击</span>':'')+(x['转化结论']?'<span class="badge conv">高转化</span>':'')+'<b>'+x['类型']+'</b><div class="muted">点击率 '+pct(x['点击率'])+' · 点击后成交率 '+pct(x['点击后成交率'])+' · '+x['建议']+'</div></div>').join(''):'<div class="empty">暂无满足门槛的领先类型。</div>';const view=[...rows].sort((a,b)=>n(b[metric])-n(a[metric]));$('#tableTitle').textContent=(mode==='openings'?'开头类型明细':'脚本结构明细');const keys=['类型','样本数','整体消耗','点击率','点击后成交率','成交订单数','样本判断','建议'];$('#thead').innerHTML='<tr>'+keys.map(k=>'<th>'+k+'</th>').join('')+'</tr>';$('#tbody').innerHTML=view.map(x=>'<tr>'+keys.map(k=>'<td>'+(['点击率','点击后成交率'].includes(k)?pct(x[k]):k==='整体消耗'?money(x[k]):x[k]||'—')+'</td>').join('')+'</tr>').join('')}function init(){$('#period').textContent='统计周期 · '+D.period;metricSummary();$('#product').innerHTML=products.map(x=>'<option>'+x+'</option>').join('');$('#tabs').innerHTML=[['openings','开头类型','点击率'],['openings','开头转化','点击后成交率'],['structures','脚本结构','点击率'],['structures','结构转化','点击后成交率']].map((x,i)=>'<button class="'+(i===0?'active':'')+'" data-mode="'+x[0]+'" data-metric="'+x[2]+'">'+x[1]+'</button>').join('');$('#tabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;mode=b.dataset.mode;metric=b.dataset.metric;document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('active',x===b));render()};$('#product').onchange=render;render()}init();</script></body></html>`;
  await mkdir(dirname(outputPath), { recursive: true });
  const temp = `${outputPath}.tmp.html`;
  await rm(temp, { force: true });
  await writeFile(temp, html, 'utf8');
  await readFile(temp, 'utf8');
  await rm(outputPath, { force: true });
  await rename(temp, outputPath);
}
