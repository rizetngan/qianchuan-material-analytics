import { rename, rm } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { analyzeContent } from './analysis.js';

const columns = ['具体产品名', '产品系列', '产品识别状态', '产品识别置信度', '产品判断策略', '产品识别来源', '产品识别依据', '素材名识别依据', '脚本识别依据', '产品候选', '文案框架', '主钩子类型', '钩子证据', '产品回答', '核心卖点类型', '卖点证据', 'CTA类型', 'CTA证据', 'K→P→CTA连贯性', '文案结构明细'];
function text(value: ExcelJS.CellValue): string { return value === null || value === undefined ? '' : String(value); }

export async function annotateEnhancedWorkbook(path: string, accountAlias = ''): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  for (const sheet of workbook.worksheets) {
    const headers = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, column) => headers.set(text(cell.value).trim(), column));
    const scriptColumn = headers.get('纯视频脚本');
    if (!scriptColumn) continue;
    const titleColumn = headers.get('素材名称');
    const analysisColumns = columns.map(name => headers.get(name) ?? (() => { const column = sheet.columnCount + 1; sheet.getCell(1, column).value = name; headers.set(name, column); return column; })());
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
      const row = sheet.getRow(rowNumber);
      const analysis = analyzeContent(text(row.getCell(titleColumn ?? 0).value), text(row.getCell(scriptColumn).value), accountAlias);
      const values = [analysis.productName, analysis.productSeries, analysis.productStatus, analysis.confidence, analysis.recognitionPolicy, analysis.recognitionSource, analysis.evidence, analysis.titleEvidence, analysis.scriptEvidence, analysis.candidates, analysis.framework, analysis.hookType, analysis.hookEvidence, analysis.productAnswer, analysis.sellingPointTypes, analysis.sellingPointEvidence, analysis.ctaType, analysis.ctaEvidence, analysis.relationship, JSON.stringify(analysis.segments)];
      analysisColumns.forEach((column, index) => { row.getCell(column).value = values[index]; });
    }
  }
  const temp = `${path}.content-analysis.tmp.xlsx`;
  await workbook.xlsx.writeFile(temp);
  const check = new ExcelJS.Workbook();
  await check.xlsx.readFile(temp);
  await rm(path, { force: true });
  await rename(temp, path);
}
