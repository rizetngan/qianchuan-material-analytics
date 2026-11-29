import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ExcelJS from 'exceljs';
import { mergeManualReviewWorkbook } from '../src/excel/manual-merge.ts';
import { reusableResultsFromJsonl } from '../src/script-results.ts';
const accountRegistry = [{
  alias: 'Example Account',
  accountId: '0000000000000001',
  url: 'https://qianchuan.jinritemai.com/dataV2/roi2-material-analysis?aavid=0000000000000001',
  collectFilters: ['推商品'],
}];

test('manual review workbook appends verified and skipped results without rewriting history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qianchuan-manual-merge-'));
  try {
    await mkdir(join(root, 'state', 'script-results'), { recursive: true });
    const path = join(root, 'state', 'script-results', 'scripts__0000000000000001__Example_Account__2026-01-01_2026-01-31__推商品.jsonl');
    await writeFile(path, `${JSON.stringify({ materialId: '111111111', status: 'failed', action: 'manual', script: null, contentFormula: null })}\n${JSON.stringify({ materialId: '222222222', status: 'failed', action: 'manual', script: null, contentFormula: null })}\n`, 'utf8');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('人工确认清单');
    sheet.addRow(['账户', '筛选类型', '素材ID', 'OCR候选', '证据路径', '决定', '修正文本']);
    sheet.addRow(['Example Account', '推商品', '111111111', 'Sample OCR text', 'evidence.json', 'correct', '']);
    sheet.addRow(['Example Account', '推商品', '222222222', 'Ignored candidate', 'evidence-2.json', 'ignore', '']);
    await workbook.xlsx.writeFile(join(root, 'review.xlsx'));
    const result = await mergeManualReviewWorkbook({ input: join(root, 'review.xlsx'), start: '2026-01-01', end: '2026-01-31', dataRoot: root, accountRegistry });
    assert.equal(result.appended, 2);
    const rows = reusableResultsFromJsonl(await readFile(path, 'utf8'));
    assert.equal(rows.get('111111111')?.scriptSource, 'manual_verified');
    assert.equal(rows.get('111111111')?.script, 'Sample OCR text');
    const skipped = reusableResultsFromJsonl(await readFile(path, 'utf8'));
    assert.equal(skipped.get('222222222')?.status, 'user_skipped');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('manual merge rejects an ID absent from the target JSONL and preserves bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qianchuan-manual-reject-'));
  try {
    await mkdir(join(root, 'state', 'script-results'), { recursive: true });
    const path = join(root, 'state', 'script-results', 'scripts__0000000000000001__Example_Account__2026-01-01_2026-01-31__推商品.jsonl');
    await writeFile(path, `${JSON.stringify({ materialId: '111111111', status: 'failed', action: 'manual', script: null, contentFormula: null })}\n`, 'utf8');
    const before = await readFile(path);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('人工确认清单');
    sheet.addRow(['账户', '筛选类型', '素材ID', 'OCR候选', '证据路径', '决定', '修正文本']);
    sheet.addRow(['Example Account', '推商品', '999999999', 'Unrelated candidate', 'evidence.json', 'correct', '']);
    const review = join(root, 'review.xlsx');
    await workbook.xlsx.writeFile(review);
    await assert.rejects(
      mergeManualReviewWorkbook({ input: review, start: '2026-01-01', end: '2026-01-31', dataRoot: root, accountRegistry }),
      /素材ID 999999999 不属于目标脚本结果 JSONL/,
    );
    assert.deepEqual(await readFile(path), before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
