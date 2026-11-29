import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ExcelJS from 'exceljs';
import { mergeScriptResults } from '../src/excel/merge.ts';
import { createFinalSummary } from '../src/excel/summary.ts';

test('merge accepts failed manual as covered and preserves its failure fields', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qianchuan-manual-'));
  try {
    const rawPath = join(root, 'raw.xlsx');
    const resultPath = join(root, 'results.jsonl');
    const raw = new ExcelJS.Workbook();
    const sheet = raw.addWorksheet('raw');
    sheet.addRow(['素材ID', '素材名称']);
    sheet.addRow(['123456789', 'sample material']);
    await raw.xlsx.writeFile(rawPath);
    await mkdir(join(root, 'state'), { recursive: true });
    await writeFile(resultPath, `${JSON.stringify({
      materialId: '123456789', status: 'failed', action: 'manual',
      script: null, contentFormula: null, failureType: 'ocr_failed_after_retries',
      updatedAt: '2026-01-03T01:02:03.000Z',
    })}\n`, 'utf8');

    const output = await mergeScriptResults({
      rawPath, resultPath, accountId: 'account-1', accountAlias: 'Example Account',
      start: '2026-01-01', end: '2026-01-31', filter: '推商品', dataRoot: root,
    });
    assert.ok((await readFile(output)).length > 0);
    const merged = new ExcelJS.Workbook();
    await merged.xlsx.readFile(output);
    const headers = new Map();
    merged.worksheets[0].getRow(1).eachCell((cell, column) => headers.set(String(cell.value), column));
    const row = merged.worksheets[0].getRow(2);
    assert.equal(row.getCell(headers.get('脚本状态')).value, 'failed');
    assert.equal(row.getCell(headers.get('处理动作')).value, 'manual');
    assert.equal(row.getCell(headers.get('失败类型')).value, 'ocr_failed_after_retries');
    assert.equal(row.getCell(headers.get('脚本抓取时间')).value, '2026-01-03T01:02:03.000Z');

    const summaryPath = join(root, 'summary.xlsx');
    await createFinalSummary([{ accountAlias: 'Example Account', filter: '推商品', enhancedPath: output }], summaryPath);
    const summary = new ExcelJS.Workbook();
    await summary.xlsx.readFile(summaryPath);
    const review = summary.getWorksheet('人工确认清单');
    assert.ok(review);
    assert.deepEqual(review.getRow(1).values.slice(1), ['账户', '筛选类型', '素材ID', '失败原因', '证据路径', 'OCR候选', '决定', '修正文本', '更新时间']);
    assert.deepEqual(review.getRow(2).values.slice(1), ['Example Account', '推商品', '123456789', 'ocr_failed_after_retries', '', '', '', '', '2026-01-03T01:02:03.000Z']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
