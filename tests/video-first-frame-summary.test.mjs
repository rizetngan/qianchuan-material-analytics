import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ExcelJS from 'exceljs';
import { saveVideoFirstFrameEvidence } from '../src/browser/video-first-frame.ts';
import { createVideoFirstFrameSummary } from '../src/excel/video-first-frame-summary.ts';

test('first-frame evidence is indexed by account and material and summary reports every saved PNG', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qianchuan-first-frame-'));
  try {
    const evidenceRoot = join(root, 'evidence');
    const resultsDir = join(root, 'results');
    const manifest = await saveVideoFirstFrameEvidence('account-1', 'material-1', { image: Buffer.from('png'), width: 633, height: 1125, timestamp: 0, captureMode: 'loaded-frame-fallback' }, evidenceRoot);
    const parsed = JSON.parse(await readFile(manifest, 'utf8'));
    assert.equal(parsed.compositeKey, 'account-1:material-1');
    assert.equal(parsed.timestamp, 0);
    assert.equal(parsed.captureMode, 'loaded-frame-fallback');
    assert.match(parsed.imagePath, /first-frame-0\.0\.png$/);
    await mkdir(resultsDir, { recursive: true });
    await writeFile(join(resultsDir, 'one.jsonl'), `${JSON.stringify({ accountId: 'account-1', accountAlias: '账户A', filter: '推商品', materialId: 'material-1', status: 'user_skipped', pendingUserReview: true, firstFrameTimestamp: 0, firstFrameCaptureMode: 'loaded-frame-fallback', videoDurationSeconds: 12.3 })}\n`, 'utf8');
    const output = join(root, 'summary.xlsx');
    assert.deepEqual(await createVideoFirstFrameSummary(output, { evidenceRoot, resultsDir }), { output, rows: 1 });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(output);
    const row = workbook.worksheets[0].getRow(2);
    assert.equal(row.getCell(1).value, 'account-1');
    assert.equal(row.getCell(4).value, 'material-1');
    assert.equal(row.getCell(13).value, '是');
    assert.equal(row.getCell(9).value, 'loaded-frame-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
