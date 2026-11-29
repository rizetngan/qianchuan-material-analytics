import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coveredResultsFromJsonl,
  isReusableScriptResult,
  isScriptResultFileForAccount,
  mergeReusableResults,
  missingMaterialIds,
  prioritizeUnattemptedMaterialIds,
  reusableResultsFromJsonl,
  videoOcrExtractionVersion,
} from '../src/script-results.ts';

test('reuse invalidates only stale OCR-derived and stale no-analysis results', () => {
  const base = { materialId: '100', action: 'skip_script', script: null, contentFormula: null };

  assert.equal(isReusableScriptResult({ ...base, status: 'platform_no_data', failureType: 'ai_script_formula_not_identified' }), false);
  assert.equal(isReusableScriptResult({ ...base, status: 'platform_no_data', failureType: 'ai_script_formula_not_identified', extractionVersion: videoOcrExtractionVersion }), true);
  assert.equal(isReusableScriptResult({ ...base, status: 'platform_no_data', failureType: 'material_not_found_after_retries' }), true);
  assert.equal(isReusableScriptResult({ ...base, status: 'success', scriptSource: 'video_ocr', extractionVersion: videoOcrExtractionVersion - 1 }), false);
  assert.equal(isReusableScriptResult({ ...base, status: 'success', scriptSource: 'video_ocr_title_aligned', extractionVersion: videoOcrExtractionVersion - 1 }), false);
  assert.equal(isReusableScriptResult({ ...base, status: 'success', scriptSource: 'dom' }), true);
  assert.equal(isReusableScriptResult({ ...base, status: 'user_skipped' }), true);
  assert.equal(isReusableScriptResult({ ...base, status: 'success', scriptSource: 'manual_verified', extractionVersion: 1 }), true);
});

test('script reuse is account-scoped, status-aware, and based on the actual missing ID set', () => {
  const accountId = '0000000000000001';
  assert.equal(isScriptResultFileForAccount(`scripts__${accountId}__alias__2026-01-01_2026-01-31__推商品.jsonl`, accountId), true);
  assert.equal(isScriptResultFileForAccount('scripts__0000000000000002__alias__2026-01-01_2026-01-31__推商品.jsonl', accountId), false);
  assert.equal(isScriptResultFileForAccount(`scripts__${accountId}__alias.jsonl.bak`, accountId), false);

  const results = reusableResultsFromJsonl([
    JSON.stringify({ materialId: '100', status: 'success', action: 'none', script: 'ok', contentFormula: null }),
    JSON.stringify({ materialId: '200', status: 'failed', action: 'retry', script: null, contentFormula: null }),
    JSON.stringify({ materialId: 300, status: 'platform_no_data', action: 'skip_script', script: null, contentFormula: null }),
    JSON.stringify({ materialId: '400', status: 'user_skipped', action: 'manual', script: null, contentFormula: null }),
    JSON.stringify({ materialId: '500', status: 'success', action: 'none', script: 'old OCR sample', scriptSource: 'video_ocr', extractionVersion: 5, contentFormula: null }),
    JSON.stringify({ materialId: '600', status: 'success', action: 'none', script: 'current OCR sample', scriptSource: 'video_ocr_title_aligned', extractionVersion: videoOcrExtractionVersion, contentFormula: null }),
  ].join('\n'));

  assert.deepEqual([...results.keys()], ['100', '300', '400', '600']);
  assert.deepEqual(missingMaterialIds(new Set(['100', '200', '300']), results), ['200']);
});

test('never-attempted missing materials are collected before historical failures', () => {
  assert.deepEqual(
    prioritizeUnattemptedMaterialIds(['1', '2', '3', '4'], new Set(['1']), new Set(['1', '2'])),
    ['3', '4', '2'],
  );
});

test('failed manual is covered in the current batch and is not queued again', () => {
  const results = coveredResultsFromJsonl([
    JSON.stringify({ materialId: '100', status: 'failed', action: 'retry', failureType: 'old_failure' }),
    JSON.stringify({ materialId: '100', status: 'failed', action: 'manual', failureType: 'three_attempts_failed' }),
    JSON.stringify({ materialId: '200', status: 'failed', action: 'retry', failureType: 'retry_next_run' }),
    JSON.stringify({ materialId: '300', status: 'success', action: 'none', script: 'usable script', contentFormula: null }),
    JSON.stringify({ materialId: '300', status: 'platform_no_data', action: 'skip_script', script: null, contentFormula: null }),
    JSON.stringify({ materialId: '400', status: 'failed', action: 'manual', failureType: 'video_ocr_failed:video_ocr_no_text', extractionVersion: videoOcrExtractionVersion - 1 }),
    JSON.stringify({ materialId: '500', status: 'failed', action: 'manual', failureType: 'video_ocr_failed:video_ocr_no_text', extractionVersion: videoOcrExtractionVersion }),
  ].join('\n'));
  assert.deepEqual([...results.keys()], ['100', '300', '500']);
  assert.deepEqual(missingMaterialIds(new Set(['100', '200', '400', '500']), results), ['200', '400']);
  assert.equal(results.get('300')?.status, 'success');
});

test('a successful historical script wins over conflicting no-data records', () => {
  const results = reusableResultsFromJsonl([
    JSON.stringify({ materialId: '100', status: 'success', action: 'none', script: 'usable script', contentFormula: null }),
    JSON.stringify({ materialId: '100', status: 'platform_no_data', action: 'skip_script', script: null, contentFormula: null }),
  ].join('\n'));
  assert.equal(results.get('100')?.status, 'success');

  mergeReusableResults(results, [
    { materialId: '100', status: 'platform_no_data', action: 'skip_script', script: null, contentFormula: null },
    { materialId: '500', status: 'success', action: 'none', script: 'old OCR sample', scriptSource: 'video_ocr', extractionVersion: 5, contentFormula: null },
  ]);
  assert.equal(results.get('100')?.script, 'usable script');
  assert.equal(results.get('500'), undefined);
});

test('saved first-frame pending review is reusable and is never overwritten by later platform no-data', () => {
  const results = new Map();
  mergeReusableResults(results, [{ materialId: '100', status: 'user_skipped', action: 'manual', script: null, contentFormula: null, pendingUserReview: true, failureType: 'video_first_frame_pending_user', extractionVersion: videoOcrExtractionVersion + 1 }]);
  mergeReusableResults(results, [{ materialId: '100', status: 'platform_no_data', action: 'skip_script', script: null, contentFormula: null }]);
  assert.equal(isReusableScriptResult(results.get('100')), true);
  assert.equal(results.get('100')?.pendingUserReview, true);
});
