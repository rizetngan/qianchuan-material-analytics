import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import type { FilterType, ScriptResult } from '../types.js';
import { createEnhancedWorkbook } from './enrich.js';
import { workbookPath } from '../storage/naming.js';
import { coveredResultsFromJsonl, missingMaterialIds } from '../script-results.js';

export interface MergeInput {
  rawPath: string;
  resultPath: string;
  accountId: string;
  accountAlias: string;
  start: string;
  end: string;
  filter: FilterType;
  dataRoot: string;
  allowPartial?: boolean;
}

async function readResults(path: string): Promise<Map<string, ScriptResult>> {
  return coveredResultsFromJsonl(await readFile(path, 'utf8'));
}

async function countRawIds(path: string): Promise<Set<string>> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const sheet = workbook.worksheets[0];
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => headers.set(String(cell.value ?? '').trim(), column));
  const idColumn = headers.get('素材ID') ?? headers.get('视频ID');
  if (!idColumn) throw new Error('原始表缺少素材ID/视频ID列');
  const ids = new Set<string>();
  for (let row = 2; row <= sheet.rowCount; row += 1) {
    const value = String(sheet.getRow(row).getCell(idColumn).value ?? '').trim();
    if (/^\d{6,}$/.test(value)) ids.add(value);
  }
  return ids;
}

export async function mergeScriptResults(input: MergeInput): Promise<string> {
  const results = await readResults(input.resultPath);
  const rawIds = await countRawIds(input.rawPath);
  const missing = missingMaterialIds(rawIds, results);
  const matched = rawIds.size - missing.length;
  if (rawIds.size > 0 && !matched) throw new Error('JSONL 与原始表没有有效终态可匹配的素材 ID');
  if (missing.length > 0 && !input.allowPartial) {
    throw new Error(`结果尚未覆盖全部素材: 已匹配 ${matched}/${rawIds.size}；如需测试输出请显式使用 --allow-partial`);
  }
  const output = workbookPath(input.dataRoot, {
    stage: 'enhanced', accountId: input.accountId, accountAlias: input.accountAlias,
    start: input.start, end: input.end, filter: input.filter,
  });
  await createEnhancedWorkbook(input.rawPath, output, results);
  return output;
}
