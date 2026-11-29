import type { ScriptResult, ScriptStatus } from './types.js';

export const videoOcrExtractionVersion = 9;

const REUSABLE_STATUSES = new Set<ScriptStatus>(['success', 'platform_no_data', 'user_skipped']);
const REUSABLE_STATUS_PRIORITY: Record<ScriptStatus, number> = {
  pending: 0,
  failed: 0,
  user_skipped: 1,
  platform_no_data: 2,
  success: 3,
};

export function materialId(value: unknown): string | null {
  const id = String(value ?? '').trim();
  return id || null;
}

export function isReusableScriptResult(item: Pick<ScriptResult, 'materialId' | 'status' | 'scriptSource' | 'extractionVersion' | 'failureType' | 'pendingUserReview'>): boolean {
  if (!Boolean(materialId(item.materialId)) || !REUSABLE_STATUSES.has(item.status)) return false;
  const legacyExtraction = (item.extractionVersion ?? 0) < videoOcrExtractionVersion;
  if (legacyExtraction && (item.scriptSource === 'video_ocr' || item.scriptSource === 'video_ocr_title_aligned')) return false;
  if (legacyExtraction && item.status === 'platform_no_data' && item.failureType === 'ai_script_formula_not_identified') return false;
  return true;
}

export function isCoveredScriptResult(item: Pick<ScriptResult, 'materialId' | 'status' | 'action' | 'scriptSource' | 'extractionVersion' | 'failureType'>): boolean {
  if (isReusableScriptResult(item)) return true;
  if (!Boolean(materialId(item.materialId)) || item.status !== 'failed' || item.action !== 'manual') return false;
  const staleOcrFailure = (item.extractionVersion ?? 0) < videoOcrExtractionVersion &&
    ((typeof item.failureType === 'string' && item.failureType.startsWith('video_ocr_failed:')) ||
      item.failureType === 'video_ocr_needs_review');
  return !staleOcrFailure;
}

export function reusableResultsFromJsonl(text: string): Map<string, ScriptResult> {
  const results = new Map<string, ScriptResult>();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line) as ScriptResult;
      const id = materialId(item.materialId);
      if (id && isReusableScriptResult(item)) mergeReusableResults(results, [{ ...item, materialId: id }]);
    } catch {
      // A partial trailing JSONL line must not hide earlier completed results.
    }
  }
  return results;
}

export function coveredResultsFromJsonl(text: string): Map<string, ScriptResult> {
  const results = new Map<string, ScriptResult>();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line) as ScriptResult;
      const id = materialId(item.materialId);
      if (!id || !isCoveredScriptResult(item)) continue;
      const existing = results.get(id);
      if (isReusableScriptResult(item)) {
        mergeReusableResults(results, [{ ...item, materialId: id }]);
      } else if (!existing || !isReusableScriptResult(existing)) {
        results.set(id, { ...item, materialId: id });
      }
    } catch {
      // A partial trailing JSONL line must not hide earlier covered results.
    }
  }
  return results;
}

export function mergeReusableResults(target: Map<string, ScriptResult>, source: Iterable<ScriptResult>): void {
  for (const item of source) {
    const id = materialId(item.materialId);
    if (!id || !isReusableScriptResult(item)) continue;
    const existing = target.get(id);
    const pendingFirstFrame = item.pendingUserReview === true && item.failureType === 'video_first_frame_pending_user';
    const existingPendingFirstFrame = existing?.pendingUserReview === true && existing.failureType === 'video_first_frame_pending_user';
    if (!existing || pendingFirstFrame || (!existingPendingFirstFrame && REUSABLE_STATUS_PRIORITY[item.status] >= REUSABLE_STATUS_PRIORITY[existing.status])) {
      target.set(id, { ...item, materialId: id });
    }
  }
}

export function missingMaterialIds(rawIds: Set<string>, results: Map<string, ScriptResult>): string[] {
  return [...rawIds].filter(id => !results.has(id));
}

export function prioritizeUnattemptedMaterialIds(allIds: string[], completed: Set<string>, attempted: Set<string>): string[] {
  const missing = allIds.filter(id => !completed.has(id));
  return [
    ...missing.filter(id => !attempted.has(id)),
    ...missing.filter(id => attempted.has(id)),
  ];
}

export function isScriptResultFileForAccount(fileName: string, accountId: string): boolean {
  const escaped = accountId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^scripts__${escaped}__.+\\.jsonl$`).test(fileName);
}
