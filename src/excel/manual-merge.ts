import { appendFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { config, loadAccountUrlRegistry, type AccountUrlEntry } from '../config.js';
import type { FilterType, ScriptResult } from '../types.js';

type ManualDecision = 'correct' | 'edit' | 'ignore';
type ManualMergeOptions = { input: string; start: string; end: string; dataRoot?: string; accountRegistry?: AccountUrlEntry[] };
type ReviewRow = { account: string; filter: FilterType; materialId: string; decision: ManualDecision; text?: string; evidencePath?: string; ocrRawText?: string };

const safe = (value: string) => value.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_');

function cellText(row: ExcelJS.Row, headers: Map<string, number>, name: string): string {
  const column = headers.get(name);
  return column ? String(row.getCell(column).value ?? '').trim() : '';
}

function resultPath(dataRoot: string, accountId: string, alias: string, start: string, end: string, filter: FilterType): string {
  return join(dataRoot, 'state', 'script-results', `scripts__${safe(accountId)}__${safe(alias)}__${start}_${end}__${safe(filter)}.jsonl`);
}

async function existingMaterialIds(path: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const line of (await readFile(path, 'utf8')).split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line) as { materialId?: unknown };
      const id = String(item.materialId ?? '').trim();
      if (id) ids.add(id);
    } catch {
      throw new Error(`脚本结果 JSONL 含无效 JSON: ${path}`);
    }
  }
  return ids;
}

async function readReviewRows(input: string): Promise<ReviewRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(input);
  const sheet = workbook.getWorksheet('人工确认清单') ?? workbook.worksheets[0];
  if (!sheet) throw new Error('人工确认清单缺少工作表');
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => headers.set(String(cell.value ?? '').trim(), column));
  const rows: ReviewRow[] = [];
  for (let index = 2; index <= sheet.rowCount; index += 1) {
    const row = sheet.getRow(index);
    const decision = cellText(row, headers, '决定').toLowerCase() as ManualDecision | '';
    if (!decision) continue;
    const account = cellText(row, headers, '账户');
    const filter = cellText(row, headers, '筛选类型') as FilterType;
    const materialId = cellText(row, headers, '素材ID');
    if (!account || (filter !== '推商品' && filter !== '推直播') || !/^\d{6,}$/.test(materialId)) {
      throw new Error(`人工确认清单第${index}行账户/筛选/素材ID无效`);
    }
    if (decision !== 'correct' && decision !== 'edit' && decision !== 'ignore') {
      throw new Error(`人工确认清单第${index}行决定无效: ${decision}`);
    }
    const candidate = cellText(row, headers, 'OCR候选');
    const edited = cellText(row, headers, '修正文本');
    if (decision === 'correct' && !candidate) throw new Error(`人工确认清单第${index}行 correct 缺少 OCR候选`);
    if (decision === 'edit' && !edited) throw new Error(`人工确认清单第${index}行 edit 缺少 修正文本`);
    rows.push({ account, filter, materialId, decision, text: decision === 'correct' ? candidate : edited, evidencePath: cellText(row, headers, '证据路径'), ocrRawText: candidate });
  }
  return rows;
}

export async function mergeManualReviewWorkbook(options: ManualMergeOptions): Promise<{ files: string[]; appended: number }> {
  const rows = await readReviewRows(options.input);
  const registry = options.accountRegistry ?? loadAccountUrlRegistry();
  const dataRoot = options.dataRoot ?? config.dataDir;
  const additions = new Map<string, ScriptResult[]>();
  const existingByPath = new Map<string, Set<string>>();
  for (const row of rows) {
    const account = registry.find(item => item.alias === row.account);
    if (!account) throw new Error(`人工确认清单账户未注册: ${row.account}`);
    const path = resultPath(dataRoot, account.accountId, account.alias, options.start, options.end, row.filter);
    if (!existsSync(path)) throw new Error(`找不到对应脚本结果 JSONL: ${path}`);
    const existing = existingByPath.get(path) ?? await existingMaterialIds(path);
    existingByPath.set(path, existing);
    if (!existing.has(row.materialId)) throw new Error(`素材ID ${row.materialId} 不属于目标脚本结果 JSONL: ${path}`);
    const result: ScriptResult = row.decision === 'ignore'
      ? { materialId: row.materialId, script: null, contentFormula: null, status: 'user_skipped', action: 'manual', ocrRawText: row.ocrRawText || undefined, evidencePath: row.evidencePath || undefined, updatedAt: new Date().toISOString() }
      : { materialId: row.materialId, script: row.text!, pureScript: row.text!, scriptSource: 'manual_verified', pureScriptSource: 'manual_verified', contentFormula: null, action: 'none', status: 'success', ocrRawText: row.ocrRawText || row.text, evidencePath: row.evidencePath || undefined, updatedAt: new Date().toISOString() };
    const list = additions.get(path) ?? [];
    list.push({ accountAlias: row.account, ...result } as ScriptResult);
    additions.set(path, list);
  }
  for (const [path, results] of additions) await appendFile(path, `${results.map(result => JSON.stringify(result)).join('\n')}\n`, 'utf8');
  return { files: [...additions.keys()], appended: rows.length };
}
