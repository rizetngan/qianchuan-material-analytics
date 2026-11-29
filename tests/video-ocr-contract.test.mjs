import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  alignOcrWithMaterialTitle,
  assessChineseReadability,
  extractMaterialTitleFromRowText,
  isTerminalScriptResult,
  mergeOcrFrameTexts,
  normalizeOcrFrameText,
  ocrFrameSimilarity,
  videoOcrExtractionVersion,
  videoOcrMaxFrames,
  videoOcrReadabilityThreshold,
  videoOcrTitleAlignmentThreshold,
} from '../src/browser/video-text-ocr.ts';

const sampleScript = [
  '示例产品可以这样使用',
  '每天完成一项练习',
  '记录自己的学习进度',
  '定期复盘薄弱环节',
  '持续练习逐步提升',
].join('\n');

test('video OCR text is normalized and deduplicated in timestamp order', () => {
  assert.equal(normalizeOcrFrameText('  示例产品可以这样使用  \n00:27\n'), '示例产品可以这样使用');
  assert.equal(mergeOcrFrameTexts([
    { timestamp: 2, text: '记录自己的学习进度\n定期复盘薄弱环节' },
    { timestamp: 0.5, text: '示例产品可以这样使用\n每天完成一项练习' },
  ]), '示例产品可以这样使用\n每天完成一项练习\n记录自己的学习进度\n定期复盘薄弱环节');
});

test('resume retries stale OCR results once', () => {
  const base = {
    materialId: '0000000000000000',
    script: null,
    contentFormula: null,
    status: 'platform_no_data',
    action: 'skip_script',
    failureType: 'ai_script_formula_not_identified',
  };
  assert.equal(isTerminalScriptResult(base), false);
  assert.equal(isTerminalScriptResult({ ...base, ocrAttempted: true, extractionVersion: 2 }), false);
  assert.equal(isTerminalScriptResult({ ...base, extractionVersion: videoOcrExtractionVersion }), true);
  assert.equal(isTerminalScriptResult({ ...base, failureType: 'material_not_found_after_retries' }), true);
  assert.equal(isTerminalScriptResult({
    ...base,
    status: 'success',
    action: 'none',
    script: 'old OCR output',
    scriptSource: 'video_ocr',
    extractionVersion: 2,
  }), false);
  assert.equal(isTerminalScriptResult({
    ...base,
    status: 'success',
    action: 'none',
    script: sampleScript,
    scriptSource: 'video_ocr_title_aligned',
    extractionVersion: videoOcrExtractionVersion,
  }), true);
});

test('DOM extraction remains first and playable videos are routed to first-frame review', async () => {
  const driver = await readFile(new URL('../src/browser/qianchuan-driver.ts', import.meta.url), 'utf8');
  assert.ok(driver.indexOf('const SCRIPT_WAIT_BUDGET_MS = 10_000') < driver.indexOf('await captureVideoFirstFrame(page, accountId, materialId)'));
  assert.match(driver, /let noAnalysisConfirmed = false/);
  assert.match(driver, /noAnalysisConfirmed = true/);
  assert.match(driver, /if \(noAnalysisConfirmed\)[\s\S]*await captureVideoFirstFrame\(page, accountId, materialId\)/);
  assert.match(driver, /firstFrame\.technicalFailure[\s\S]*status: 'failed'[\s\S]*action: 'retry'/);
  assert.match(driver, /!firstFrame\.playable[\s\S]*status: 'platform_no_data'/);
  assert.match(driver, /status: 'user_skipped'[\s\S]*pendingUserReview: true/);
  assert.doesNotMatch(driver, /recognizeVideoFrameImage|ocr-worker|extractVideoText|alignOcrWithMaterialTitle/);
});

test('OCR runtime uses a persistent local PaddleOCR worker', async () => {
  const source = await readFile(new URL('../src/browser/video-text-ocr.ts', import.meta.url), 'utf8');
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const worker = await readFile(new URL('../scripts/ocr-worker.py', import.meta.url), 'utf8');
  assert.equal(packageJson.dependencies['tesseract.js'], undefined);
  assert.doesNotMatch(source, /Tesseract|tesseract\.js/);
  assert.match(source, /spawn\(OCR_PYTHON/);
  assert.match(source, /pendingRequests/);
  assert.match(worker, /PaddleOCR\(/);
  assert.match(worker, /use_doc_orientation_classify=False/);
  assert.equal(videoOcrMaxFrames, 30);
  assert.match(source, /MAX_OCR_FRAMES - initialTimes\.length/);
  assert.match(source, /captureRenderedVideoScreenshot/);
  assert.match(source, /saveVideoOcrEvidence/);
  assert.match(source, /requestVideoFrameCallback/);
  assert.deepEqual(videoOcrReadabilityThreshold, { confidence: 45, hanChars: 8, hanRatio: 0.55 });
  assert.equal(videoOcrTitleAlignmentThreshold, 0.7);
});

test('readability and title alignment use reviewable text evidence', () => {
  const lowQuality = assessChineseReadability('0027\nE PzTzQ\n明标刁白火驱陈相', 33.3);
  assert.equal(lowQuality.readable, false);
  const readable = assessChineseReadability(sampleScript, 51);
  assert.equal(readable.readable, true);
  assert.ok(readable.hanChars >= 40);

  const materialId = '0000000000000000';
  const rowText = `${sampleScript.replaceAll('\n', ' ')} #demo-tag\nMaterial ID: ${materialId} Data Metrics`;
  const title = extractMaterialTitleFromRowText(rowText, materialId);
  const rawOcr = [
    '示例产品可以这样使用',
    '每天完成一项练习',
    '记录自己的学习进度',
    '定期复盘薄弱环节',
    '持续练习逐步提升',
  ].join('\n');
  const alignment = alignOcrWithMaterialTitle(title, rawOcr);
  assert.equal(alignment.aligned, true);
  assert.ok(alignment.similarity >= videoOcrTitleAlignmentThreshold);

  const unrelated = alignOcrWithMaterialTitle('完全无关的示例标题', rawOcr);
  assert.equal(unrelated.aligned, false);
  assert.equal(unrelated.text, rawOcr);
});

test('video OCR provenance and metrics are persisted to the enhanced workbook contract', async () => {
  const [types, enrich] = await Promise.all([
    readFile(new URL('../src/types.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/excel/enrich.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(types, /scriptSource\?: 'dom' \| 'video_ocr' \| 'video_ocr_title_aligned'/);
  assert.match(types, /pureScriptSource\?: 'clipboard' \| 'dom_fallback' \| 'video_ocr' \| 'video_ocr_title_aligned'/);
  for (const header of [
    'OCR尝试状态', 'OCR采样帧数', 'OCR识别帧数', 'OCR置信度',
    'OCR取帧方式', 'OCR帧宽度', 'OCR帧高度', '视频时长（秒）', '采集版本',
    'OCR原始文字', 'OCR标题相似度',
  ]) {
    assert.ok(enrich.includes(header));
  }
});
