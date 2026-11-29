import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import ExcelJS from 'exceljs';

type ScriptRow = {
  product: string; productName: string; title: string; script: string; hook: string; selling: string; cta: string;
  spend: number; impressions: number; clicks: number; paid: number; orders: number;
};
type Aggregate = {
  product: string; dimension: string; samples: number; spend: number; impressions: number; clicks: number; paid: number; orders: number;
  ctr: number; cvr: number; roi: number; quality: string; clickRank: string; conversionRank: string; suggestion: string;
};

function text(value: ExcelJS.CellValue): string { return value === null || value === undefined ? '' : String(value).trim(); }
function number(value: ExcelJS.CellValue): number { const parsed = Number(String(value ?? '').replace(/[,￥%]/g, '').trim()); return Number.isFinite(parsed) ? parsed : 0; }
function firstSentence(value: string): string { return value.split(/[。！？!?\n]/u).find(Boolean)?.trim().slice(0, 120) ?? ''; }

function openingType(script: string): string {
  const opening = firstSentence(script);
  if (!opening) return '无有效开头';
  if (/[？?]|是不是|为什么|怎么/u.test(opening)) return '提问互动型';
  if (/别再|千万|焦虑|刷不动|不会|做不完|卡在|盲目|难|慢/u.test(opening)) return '痛点警示型';
  if (/震惊|福利|高频|命题|真题|都在|一定要/u.test(opening)) return '信息差利益型';
  if (/今天|分享|教你|先看|我们来看|给大家/u.test(opening)) return '干货教学型';
  if (/去年|我当时|朋友|学姐|小时候|第一次/u.test(opening)) return '经历故事型';
  if (/加油|坚持|上岸|梦想|努力|雨季|治愈/u.test(opening)) return '情绪共鸣型';
  if (/这套|这本|这款|这个产品/u.test(opening)) return '直接产品型';
  return '直给观点型';
}

function structureType(row: ScriptRow): string {
  const parts = [openingType(row.script)];
  parts.push(row.script.includes('这套') || row.script.includes('这本') || Boolean(row.selling) ? '产品/卖点承接' : '无显性承接');
  parts.push(row.cta ? '行动引导' : '无CTA');
  return parts.join('→');
}

function quality(samples: number, spend: number, clicks: number, orders: number): string {
  if (samples >= 3 && spend >= 50 && clicks >= 20 && orders >= 3) return '可参考';
  if (spend < 10 || clicks < 10 || orders < 2) return '样本偏少/极端';
  return '继续观察';
}

function suggestion(item: Aggregate): string {
  if (item.quality === '样本偏少/极端') return '消耗、点击或订单不足；不以本行判断为最佳脚本。';
  if (item.quality === '继续观察') return '已有方向信号，但需继续放量验证。';
  if (item.clickRank === '高点击参考' && item.conversionRank === '高转化参考') return '同时具备点击和转化表现，可作为优先复用与迭代基准。';
  if (item.clickRank === '高点击参考') return '适合作为前3秒开场方向；后续重点增强产品承接与CTA。';
  if (item.conversionRank === '高转化参考') return '适合作为成交导向结构；可测试更强的开场钩子扩大点击。';
  return '表现稳定但未进入当前产品领先组，可做对照组。';
}

function aggregate(rows: ScriptRow[], dimension: (row: ScriptRow) => string): Aggregate[] {
  const groups = new Map<string, Aggregate>();
  for (const row of rows) {
    const key = `${row.product}\u0000${dimension(row)}`;
    const item = groups.get(key) ?? { product: row.product, dimension: dimension(row), samples: 0, spend: 0, impressions: 0, clicks: 0, paid: 0, orders: 0, ctr: 0, cvr: 0, roi: 0, quality: '', clickRank: '', conversionRank: '', suggestion: '' };
    item.samples += 1; item.spend += row.spend; item.impressions += row.impressions; item.clicks += row.clicks; item.paid += row.paid; item.orders += row.orders;
    groups.set(key, item);
  }
  const result = [...groups.values()];
  for (const item of result) {
    item.ctr = item.impressions ? item.clicks / item.impressions : 0;
    item.cvr = item.clicks ? item.orders / item.clicks : 0;
    item.roi = item.spend ? item.paid / item.spend : 0;
    item.quality = quality(item.samples, item.spend, item.clicks, item.orders);
  }
  for (const product of new Set(result.map(item => item.product))) {
    const valid = result.filter(item => item.product === product && item.quality === '可参考');
    valid.sort((a, b) => b.ctr - a.ctr).slice(0, 3).forEach(item => { item.clickRank = '高点击参考'; });
    valid.sort((a, b) => b.cvr - a.cvr).slice(0, 3).forEach(item => { item.conversionRank = '高转化参考'; });
  }
  for (const item of result) item.suggestion = suggestion(item);
  return result.sort((a, b) => a.product.localeCompare(b.product, 'zh-CN') || b.spend - a.spend);
}

function addTable(workbook: ExcelJS.Workbook, name: string, rows: Array<Record<string, string | number>>): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name);
  const keys = Object.keys(rows[0] ?? { 状态: '无数据' });
  sheet.columns = keys.map(key => ({ header: key, key, width: /建议|脚本|开头|结构/u.test(key) ? 42 : 18 }));
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + Math.min(keys.length, 26))}1` };
  return sheet;
}

function rowsFor(items: Aggregate[]): Array<Record<string, string | number>> {
  return items.map(item => ({ 产品系列: item.product, 类型: item.dimension, 样本数: item.samples, 整体消耗: item.spend, 展示次数: item.impressions, 点击次数: item.clicks, 点击率: item.ctr, 成交订单数: item.orders, 点击后成交率: item.cvr, 用户实际支付金额: item.paid, 支付ROI: item.roi, 样本判断: item.quality, 点击结论: item.clickRank, 转化结论: item.conversionRank, 建议: item.suggestion }));
}

export async function createScriptPerformanceReport(summaryPath: string, outputPath: string, period = '未指定'): Promise<void> {
  const source = new ExcelJS.Workbook();
  await source.xlsx.readFile(summaryPath);
  const sheet = source.getWorksheet('脚本产品明细');
  if (!sheet) throw new Error('最终汇总缺少“脚本产品明细”');
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => headers.set(text(cell.value), column));
  const rows: ScriptRow[] = [];
  for (let index = 2; index <= sheet.rowCount; index += 1) {
    const row = sheet.getRow(index);
    const script = text(row.getCell(headers.get('纯视频脚本') ?? 0).value);
    const product = text(row.getCell(headers.get('产品系列') ?? 0).value);
    if (!script || !product) continue;
    rows.push({ product, productName: text(row.getCell(headers.get('具体产品名') ?? 0).value), title: text(row.getCell(headers.get('素材名称') ?? 0).value), script, hook: text(row.getCell(headers.get('主钩子类型') ?? 0).value), selling: text(row.getCell(headers.get('核心卖点类型') ?? 0).value), cta: text(row.getCell(headers.get('CTA类型') ?? 0).value), spend: number(row.getCell(headers.get('整体消耗') ?? 0).value), impressions: number(row.getCell(headers.get('整体展示次数') ?? 0).value), clicks: number(row.getCell(headers.get('整体点击次数') ?? 0).value), paid: number(row.getCell(headers.get('用户实际支付金额') ?? 0).value), orders: number(row.getCell(headers.get('成交订单数') ?? 0).value) });
  }
  const openings = aggregate(rows, row => openingType(row.script));
  const structures = aggregate(rows, structureType);
  const productOverview = aggregate(rows, () => '产品整体').map(item => ({ 产品系列: item.product, 脚本样本数: item.samples, 整体消耗: item.spend, 展示次数: item.impressions, 点击次数: item.clicks, 点击率: item.ctr, 成交订单数: item.orders, 点击后成交率: item.cvr, 用户实际支付金额: item.paid, 支付ROI: item.roi, 样本判断: item.quality }));
  const workbook = new ExcelJS.Workbook();
  addTable(workbook, '报告说明', [
    { 项目: '统计范围', 说明: `${period}，按纯视频脚本聚合。` },
    { 项目: '高点击', 说明: '在同一产品内、满足可参考门槛的类型中，按整体点击率排名前3。' },
    { 项目: '高转化', 说明: '在同一产品内、满足可参考门槛的类型中，按点击后成交率排名前3。' },
    { 项目: '可参考门槛', 说明: '至少3条脚本、消耗≥50、点击≥20、成交订单≥3。' },
    { 项目: '样本偏少/极端', 说明: '消耗<10、点击<10或成交订单<2；不据此判断最佳结构。' },
  ]);
  addTable(workbook, '全产品概览', productOverview);
  addTable(workbook, '开头类型表现', rowsFor(openings));
  addTable(workbook, '脚本结构表现', rowsFor(structures));
  const lowSampleRows: Array<Record<string, string | number>> = [
    ...rowsFor(openings).map(row => ({ 维度: '开头类型', ...row })),
    ...rowsFor(structures).map(row => ({ 维度: '脚本结构', ...row })),
  ];
  addTable(workbook, '低样本与极端', lowSampleRows.filter(row => row.样本判断 === '样本偏少/极端'));
  const used = new Set<string>();
  for (const product of [...new Set(rows.map(row => row.product))].sort((a, b) => a.localeCompare(b, 'zh-CN'))) {
    const safe = product.replace(/[\\/:*?"<>|]/g, '').slice(0, 24) || '产品';
    let name = `产品-${safe}`; let suffix = 2;
    while (used.has(name)) { name = `产品-${safe.slice(0, 20)}-${suffix}`; suffix += 1; }
    used.add(name);
    const openingRows = rowsFor(openings.filter(item => item.product === product));
    const structureRows = rowsFor(structures.filter(item => item.product === product));
    const top = rows.filter(row => row.product === product).sort((a, b) => b.spend - a.spend).slice(0, 5).map(row => ({ 素材名称: row.title, 开头类型: openingType(row.script), 脚本结构: structureType(row), 整体消耗: row.spend, 点击率: row.impressions ? row.clicks / row.impressions : 0, 点击后成交率: row.clicks ? row.orders / row.clicks : 0, 成交订单数: row.orders, 开头原文: firstSentence(row.script) }));
    const productRows = [
      ...openingRows.map(row => ({ 分析区: '开头类型表现', 类型: row.类型, 样本数: row.样本数, 整体消耗: row.整体消耗, 点击率: row.点击率, 点击后成交率: row.点击后成交率, 成交订单数: row.成交订单数, 样本判断: row.样本判断, 点击结论: row.点击结论, 转化结论: row.转化结论, 建议: row.建议, 素材名称: '', 开头原文: '' })),
      ...structureRows.map(row => ({ 分析区: '脚本结构表现', 类型: row.类型, 样本数: row.样本数, 整体消耗: row.整体消耗, 点击率: row.点击率, 点击后成交率: row.点击后成交率, 成交订单数: row.成交订单数, 样本判断: row.样本判断, 点击结论: row.点击结论, 转化结论: row.转化结论, 建议: row.建议, 素材名称: '', 开头原文: '' })),
      ...top.map(row => ({ 分析区: '高消耗脚本样本', 类型: row.脚本结构, 样本数: '', 整体消耗: row.整体消耗, 点击率: row.点击率, 点击后成交率: row.点击后成交率, 成交订单数: row.成交订单数, 样本判断: '', 点击结论: '', 转化结论: '', 建议: '', 素材名称: row.素材名称, 开头原文: row.开头原文 })),
    ];
    const productSheet = addTable(workbook, name, productRows);
    productSheet.getColumn(1).width = 18;
  }
  await mkdir(dirname(outputPath), { recursive: true });
  const temp = `${outputPath}.tmp.xlsx`;
  await workbook.xlsx.writeFile(temp);
  const check = new ExcelJS.Workbook();
  await check.xlsx.readFile(temp);
  await rm(outputPath, { force: true });
  await rename(temp, outputPath);
}
