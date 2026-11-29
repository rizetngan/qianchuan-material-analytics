import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import ExcelJS from 'exceljs';

type SummaryInput = { accountAlias: string; filter: string; enhancedPath: string };
type Row = Record<string, string | number>;

function number(value: ExcelJS.CellValue): number {
  if (typeof value === 'number') return value;
  const parsed = Number(String(value ?? '').replace(/[,￥%]/g, '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}
function text(value: ExcelJS.CellValue): string { return value === null || value === undefined ? '' : String(value).trim(); }
function numeric(row: ExcelJS.Row, headers: Map<string, number>, names: string[]): number {
  for (const name of names) if (headers.has(name)) return number(row.getCell(headers.get(name)!).value);
  return 0;
}
function addSheet(workbook: ExcelJS.Workbook, name: string, rows: Row[], emptyColumns?: string[]): void {
  const sheet = workbook.addWorksheet(name);
  const keys = Object.keys(rows[0] ?? Object.fromEntries((emptyColumns ?? ['状态']).map(key => [key, ''])));
  sheet.columns = keys.map(key => ({ header: key, key, width: key.includes('脚本') || key.includes('证据') || key.includes('回答') ? 48 : key === '账户' ? 28 : 18 }));
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function createFinalSummary(inputs: SummaryInput[], output: string): Promise<void> {
  const accounts: Row[] = [];
  const details: Row[] = [];
  const structures: Row[] = [];
  const manualReview: Row[] = [];
  const products = new Map<string, { materials: number; scripts: number; spend: number; paidAmount: number; orders: number; inferred: number; pending: number }>();
  for (const input of inputs) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(input.enhancedPath);
    const sheet = workbook.worksheets[0];
    const headers = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, column) => headers.set(text(cell.value), column));
    const totals = { materials: 0, spend: 0, paidAmount: 0, orders: 0, success: 0, platformNoData: 0, failed: 0, matched: 0, inferred: 0, pending: 0 };
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
      const row = sheet.getRow(rowNumber);
      const materialId = text(row.getCell(headers.get('素材ID') ?? headers.get('视频ID') ?? 0).value);
      if (!/^\d{6,}$/.test(materialId)) continue;
      const spend = numeric(row, headers, ['整体消耗']);
      const impressions = numeric(row, headers, ['整体展示次数', '整体展现次数']);
      const clicks = numeric(row, headers, ['整体点击次数']);
      const paidAmount = numeric(row, headers, ['用户实际支付金额', '用户实际支付净成交金额', '净成交金额']);
      const orders = numeric(row, headers, ['整体成交订单数', '净成交订单数']);
      totals.materials += 1; totals.spend += spend; totals.paidAmount += paidAmount; totals.orders += orders;
      const status = text(row.getCell(headers.get('脚本状态') ?? 0).value);
      if (status === 'success') totals.success += 1;
      else if (status === 'platform_no_data') totals.platformNoData += 1;
      else if (status === 'failed') totals.failed += 1;
      if (status === 'failed' && text(row.getCell(headers.get('处理动作') ?? 0).value) === 'manual' && manualReview.length < 20) {
        manualReview.push({
          账户: input.accountAlias,
          筛选类型: input.filter,
          素材ID: materialId,
          失败原因: text(row.getCell(headers.get('失败类型') ?? 0).value),
          证据路径: text(row.getCell(headers.get('OCR证据路径') ?? headers.get('证据路径') ?? 0).value),
          OCR候选: text(row.getCell(headers.get('OCR原始文字') ?? 0).value),
          决定: '',
          修正文本: '',
          更新时间: text(row.getCell(headers.get('脚本抓取时间') ?? 0).value),
        });
      }
      const script = text(row.getCell(headers.get('纯视频脚本') ?? 0).value);
      if (!script) continue;
      const productStatus = text(row.getCell(headers.get('产品识别状态') ?? 0).value);
      if (productStatus === 'matched') totals.matched += 1; else if (productStatus === 'inferred') totals.inferred += 1; else if (productStatus === 'pending_review') totals.pending += 1;
      const productName = text(row.getCell(headers.get('具体产品名') ?? 0).value);
      const productSeries = text(row.getCell(headers.get('产品系列') ?? 0).value);
      details.push({ 账户: input.accountAlias, 筛选类型: input.filter, 素材ID: materialId, 素材名称: text(row.getCell(headers.get('素材名称') ?? 0).value), 具体产品名: productName, 产品系列: productSeries, 产品识别状态: productStatus, 识别置信度: number(row.getCell(headers.get('产品识别置信度') ?? 0).value), 产品判断策略: text(row.getCell(headers.get('产品判断策略') ?? 0).value), 产品识别来源: text(row.getCell(headers.get('产品识别来源') ?? 0).value), 产品识别依据: text(row.getCell(headers.get('产品识别依据') ?? 0).value), 素材名识别依据: text(row.getCell(headers.get('素材名识别依据') ?? 0).value), 脚本识别依据: text(row.getCell(headers.get('脚本识别依据') ?? 0).value), 产品候选: text(row.getCell(headers.get('产品候选') ?? 0).value), 文案框架: text(row.getCell(headers.get('文案框架') ?? 0).value), 主钩子类型: text(row.getCell(headers.get('主钩子类型') ?? 0).value), 核心卖点类型: text(row.getCell(headers.get('核心卖点类型') ?? 0).value), CTA类型: text(row.getCell(headers.get('CTA类型') ?? 0).value), 'K→P→CTA连贯性': text(row.getCell(headers.get('K→P→CTA连贯性') ?? 0).value), 纯视频脚本: script, 整体展示次数: impressions, 整体点击次数: clicks, 整体点击率: impressions ? clicks / impressions : 0, 整体消耗: spend, 用户实际支付金额: paidAmount, 成交订单数: orders, 支付ROI: spend ? paidAmount / spend : 0 });
      const key = productSeries || '待复核';
      const aggregate = products.get(key) ?? { materials: 0, scripts: 0, spend: 0, paidAmount: 0, orders: 0, inferred: 0, pending: 0 };
      aggregate.materials += 1; aggregate.scripts += 1; aggregate.spend += spend; aggregate.paidAmount += paidAmount; aggregate.orders += orders;
      if (productStatus === 'inferred') aggregate.inferred += 1;
      if (productStatus === 'pending_review') aggregate.pending += 1;
      products.set(key, aggregate);
      try {
        const segments = JSON.parse(text(row.getCell(headers.get('文案结构明细') ?? 0).value)) as Array<{ sequence: number; role: string; type: string; evidence: string }>;
        for (const segment of segments) structures.push({ 账户: input.accountAlias, 筛选类型: input.filter, 素材ID: materialId, 具体产品名: productName, 产品系列: productSeries, 顺序: segment.sequence, 角色: segment.role, 类型: segment.type, 原文证据: segment.evidence });
      } catch { /* an empty or manually edited detail is intentionally skipped */ }
    }
    accounts.push({ 账户: input.accountAlias, 筛选类型: input.filter, 素材数: totals.materials, 整体消耗: totals.spend, 用户实际支付金额: totals.paidAmount, 成交订单数: totals.orders, 综合支付ROI: totals.spend ? totals.paidAmount / totals.spend : 0, 脚本成功: totals.success, 平台无脚本: totals.platformNoData, 未解决失败: totals.failed, 产品已识别: totals.matched, 产品推断填充: totals.inferred, 产品待复核: totals.pending });
  }
  const productRows = [...products.entries()].sort(([a], [b]) => a.localeCompare(b, 'zh-CN')).map(([series, total]) => ({ 产品系列: series, 素材数: total.materials, 脚本数: total.scripts, 整体消耗: total.spend, 用户实际支付金额: total.paidAmount, 成交订单数: total.orders, 综合支付ROI: total.spend ? total.paidAmount / total.spend : 0, 推断填充脚本数: total.inferred, 待复核脚本数: total.pending }));
  const result = new ExcelJS.Workbook();
  addSheet(result, '账户汇总', accounts);
  addSheet(result, '产品汇总', productRows);
  addSheet(result, '脚本产品明细', details);
  addSheet(result, '文案结构明细', structures);
  addSheet(result, '人工确认清单', manualReview, ['账户', '筛选类型', '素材ID', '证据路径', 'OCR候选', '决定', '修正文本', '失败原因', '更新时间']);
  await mkdir(dirname(output), { recursive: true });
  const temp = `${output}.tmp.xlsx`;
  await result.xlsx.writeFile(temp);
  const check = new ExcelJS.Workbook();
  await check.xlsx.readFile(temp);
  await rm(output, { force: true });
  await rename(temp, output);
}
