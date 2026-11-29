import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import ExcelJS from 'exceljs';
import type { ScriptResult } from '../types.js';

const ID_HEADERS = ['视频ID', '视频 Id', '视频ID号', '素材ID', 'ID'];
const EXTRA_HEADERS = [
  '视频脚本', '视频脚本来源', '纯视频脚本', '纯视频脚本来源',
  '内容公式', '内容公式来源', '内容公式复制状态',
  'OCR尝试状态', 'OCR采样帧数', 'OCR识别帧数', 'OCR置信度',
  'OCR取帧方式', 'OCR帧宽度', 'OCR帧高度', '视频时长（秒）', '采集版本',
  'OCR原始文字', 'OCR标题相似度', 'OCR证据路径',
  '脚本状态', '处理动作', '失败类型', '脚本抓取时间',
];

const SCRIPT_LABEL = /\(\s*(?:商品信息|商品卖点|特点描述|适用人群|话题\/玩法|话题玩法|场景描述|行动指令)\s*\)/gu;

export function toPureVideoScript(script: string | null): string {
  if (!script) return '';
  return script
    .replace(SCRIPT_LABEL, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function text(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export async function createEnhancedWorkbook(rawPath: string, outputPath: string, results: Map<string, ScriptResult>): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(rawPath);
  let matchedRows = 0;
  for (const sheet of workbook.worksheets) {
    const headerRow = sheet.getRow(1);
    const headers = new Map<string, number>();
    headerRow.eachCell((cell, column) => headers.set(text(cell.value).trim(), column));
    const idColumn = ID_HEADERS.map(name => headers.get(name)).find(Boolean);
    if (!idColumn) continue;
    const extraColumns = EXTRA_HEADERS.map(name => {
      const existing = headers.get(name);
      if (existing) return existing;
      const column = sheet.columnCount + 1;
      sheet.getCell(1, column).value = name;
      headers.set(name, column);
      return column;
    });
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
      const row = sheet.getRow(rowNumber);
      const materialId = text(row.getCell(idColumn).value).trim();
      if (!materialId) continue;
      const result = results.get(materialId);
      if (!result) continue;
      matchedRows += 1;
      const values = [
        result.script ?? '', result.scriptSource ?? '', result.pureScript ?? '', result.pureScriptSource ?? '',
        result.contentFormula ?? '', result.contentFormulaSource ?? '', result.contentFormulaCopyAvailable ? '可复制' : '未确认',
        result.ocrAttempted === undefined ? '' : result.ocrAttempted ? '已尝试' : '未尝试',
        result.ocrFrameCount ?? '', result.ocrRecognizedFrameCount ?? '', result.ocrConfidence ?? '',
        result.ocrCaptureMode ?? '', result.ocrFrameWidth ?? '', result.ocrFrameHeight ?? '',
        result.videoDurationSeconds ?? '', result.extractionVersion ?? '',
        result.ocrRawText ?? '', result.ocrTitleSimilarity ?? '', result.evidencePath ?? '',
        result.status, result.action, result.failureType ?? '', result.updatedAt ?? new Date().toISOString(),
      ];
      extraColumns.forEach((column, index) => { row.getCell(column).value = values[index]; });
    }
  }
  await mkdir(dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
}
