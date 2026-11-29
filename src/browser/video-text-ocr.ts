import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from 'playwright';
import { isReusableScriptResult } from '../script-results.js';
import type { ScriptResult } from '../types.js';

export { videoOcrExtractionVersion } from '../script-results.js';

const OCR_TIMEOUT_MS = 120_000;
const PLAYBACK_CONFIRM_MS = 3_000;
const FRAME_INTERVAL_SECONDS = 2;
const MAX_OCR_FRAMES = 30;
const MIN_READABLE_CONFIDENCE = 45;
const MIN_READABLE_HAN_CHARS = 8;
const MIN_READABLE_HAN_RATIO = 0.55;
const MIN_LINE_HAN_CHARS = 4;
const MIN_LINE_HAN_RATIO = 0.5;
const SIMILAR_LINE_THRESHOLD = 0.55;
const STATIC_FRAME_THRESHOLD = 0.72;
const MIN_CONSENSUS_FRAMES = 2;
const TITLE_ALIGNMENT_THRESHOLD = 0.7;
const OCR_PYTHON = process.env.QIANCHUAN_OCR_PYTHON || (process.platform === 'win32'
  ? fileURLToPath(new URL('../../.venv-ocr/Scripts/python.exe', import.meta.url))
  : 'python3');
const OCR_WORKER_SCRIPT = fileURLToPath(new URL('../../scripts/ocr-worker.py', import.meta.url));

export interface VideoOcrResult {
  text: string | null;
  attempted: boolean;
  playable: boolean;
  durationSeconds?: number;
  sampledFrames: number;
  recognizedFrames: number;
  confidence?: number;
  timestamps: number[];
  captureMode?: 'video_canvas' | 'rendered_video_screenshot';
  frameWidth?: number;
  frameHeight?: number;
  evidencePath?: string;
  failureType?: string;
  technicalFailure: boolean;
  /**
   * 在线快速路径无法可靠确认字幕块（无可靠大字号覆盖层、或密集小字号书页正文被误选）时置 true。
   * 一旦为 true，下游必须进入人工复核（video_ocr_needs_review），即使 text 非空或与标题对齐也不得自动成功。
   */
  reviewRequired: boolean;
  /** 低置信度/无可靠块时仍保留的 OCR 候选文本，供人工/Agent 复核；不因为未达到最终阈值就丢弃。 */
  candidateText?: string | null;
}

export interface OcrFrame {
  image: Buffer;
  timestamp: number;
  text: string;
  confidence: number;
  readable: boolean;
  captureMode: 'video_canvas' | 'rendered_video_screenshot';
  width: number;
  height: number;
  /** 来自 Python worker 的可靠块判断；true 表示该帧在线快速 OCR 无法可靠确认字幕。 */
  reviewRequired: boolean;
  /** 最佳努力候选（即使不可靠也保留，供 Agent 看截图复核）。 */
  candidateText: string | null;
}

interface SceneOcrResult {
  text: string;
  confidence: number;
  reviewRequired: boolean;
  candidateText: string | null;
}

interface PendingOcrRequest {
  hash: string;
  resolve: (result: SceneOcrResult) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

let workerProcess: ChildProcessWithoutNullStreams | undefined;
let workerReady: Promise<void> | undefined;
let workerOutput = '';
let workerErrorOutput = '';
let nextRequestId = 1;
const pendingRequests = new Map<number, PendingOcrRequest>();
const exactOcrCache = new Map<string, SceneOcrResult>();

function normalizeChineseLine(value: string): string {
  const content = value.match(/[\p{L}\p{N}]/gu) ?? [];
  const hanCount = content.filter(char => /\p{Script=Han}/u.test(char)).length;
  if (hanCount < MIN_LINE_HAN_CHARS || hanCount / content.length < MIN_LINE_HAN_RATIO) return '';
  return (value.match(/[\p{Script=Han}\p{N}，。！？、；：“”‘’（）《》—…]/gu) ?? []).join('');
}

export function normalizeOcrFrameText(value: string): string {
  return value
    .replace(/\r/g, '\n')
    .split(/\n+/)
    .map(line => normalizeChineseLine(line.replace(/[ \t\u00a0]+/g, ' ').trim()))
    .filter(Boolean)
    .join('\n');
}

function dedupeKey(value: string): string {
  return value.toLocaleLowerCase('zh-CN').replace(/[\s\p{P}\p{S}]/gu, '');
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1]! + 1,
        previous[rightIndex]! + 1,
        previous[rightIndex - 1]! + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length]!;
}

export function ocrLineSimilarity(left: string, right: string): number {
  const a = dedupeKey(left);
  const b = dedupeKey(right);
  if (!a || !b) return 0;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

export function ocrFrameSimilarity(left: string, right: string): number {
  const a = normalizeOcrFrameText(left).split('\n').filter(Boolean);
  const b = normalizeOcrFrameText(right).split('\n').filter(Boolean);
  if (!a.length || !b.length) return 0;
  const matched = a.reduce((sum, line) => sum + Math.max(...b.map(candidate => ocrLineSimilarity(line, candidate))), 0);
  return matched / Math.max(a.length, b.length);
}

function compactChinese(value: string): string {
  return (value.match(/\p{Script=Han}/gu) ?? []).join('');
}

export function extractMaterialTitleFromRowText(value: string, materialId: string): string {
  const escapedId = materialId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const beforeId = value.split(new RegExp(`\\s*(?:首发|可提升)?\\s*ID[:：]\\s*${escapedId}`))[0] ?? '';
  const beforeTags = beforeId.split('#')[0] ?? '';
  const segments = beforeTags
    .split(/\s+/)
    .map(segment => compactChinese(segment))
    .filter(segment => segment.length >= MIN_LINE_HAN_CHARS);
  return segments.join('\n');
}

function segmentTitleLikeOcr(title: string, ocrText: string): string {
  const titleLines = normalizeOcrFrameText(title).split('\n').filter(Boolean);
  const ocrLines = normalizeOcrFrameText(ocrText).split('\n').filter(Boolean);
  if (titleLines.length > 1 || ocrLines.length <= 1) return titleLines.join('\n');
  const compactTitle = compactChinese(titleLines[0] ?? '');
  const ocrLengths = ocrLines.map(line => compactChinese(line).length);
  const ocrTotal = ocrLengths.reduce((sum, length) => sum + length, 0);
  if (!compactTitle || !ocrTotal) return titleLines.join('\n');
  const output: string[] = [];
  let start = 0;
  let cumulativeOcrLength = 0;
  for (let index = 0; index < ocrLengths.length; index += 1) {
    cumulativeOcrLength += ocrLengths[index]!;
    const end = index === ocrLengths.length - 1
      ? compactTitle.length
      : Math.round(compactTitle.length * cumulativeOcrLength / ocrTotal);
    output.push(compactTitle.slice(start, end));
    start = end;
  }
  return output.filter(Boolean).join('\n');
}

export interface OcrTitleAlignment {
  text: string;
  similarity: number;
  aligned: boolean;
}

export function alignOcrWithMaterialTitle(materialTitle: string, ocrText: string): OcrTitleAlignment {
  const cleanedTitle = normalizeOcrFrameText(materialTitle);
  const cleanedOcr = normalizeOcrFrameText(ocrText);
  const similarity = ocrLineSimilarity(compactChinese(cleanedTitle), compactChinese(cleanedOcr));
  const aligned = Boolean(cleanedTitle && cleanedOcr && similarity >= TITLE_ALIGNMENT_THRESHOLD);
  return {
    text: aligned ? segmentTitleLikeOcr(cleanedTitle, cleanedOcr) : cleanedOcr,
    similarity: Math.round(similarity * 1_000) / 1_000,
    aligned,
  };
}

interface MergeFrame {
  timestamp: number;
  text: string;
  confidence?: number;
}

interface LineCandidate {
  text: string;
  timestamp: number;
  lineIndex: number;
  confidence: number;
}

export function mergeOcrFrameTexts(frames: MergeFrame[]): string {
  const clusters: LineCandidate[][] = [];
  for (const frame of [...frames].sort((a, b) => a.timestamp - b.timestamp)) {
    const lines = normalizeOcrFrameText(frame.text).split('\n').filter(Boolean);
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const candidate = { text: lines[lineIndex]!, timestamp: frame.timestamp, lineIndex, confidence: frame.confidence ?? 0 };
      let bestCluster: LineCandidate[] | undefined;
      let bestSimilarity = 0;
      for (const cluster of clusters) {
        const similarity = Math.max(...cluster.map(existing => ocrLineSimilarity(existing.text, candidate.text)));
        if (similarity > bestSimilarity) {
          bestSimilarity = similarity;
          bestCluster = cluster;
        }
      }
      if (bestCluster && bestSimilarity >= SIMILAR_LINE_THRESHOLD) bestCluster.push(candidate);
      else clusters.push([candidate]);
    }
  }
  return clusters
    .sort((left, right) => left[0]!.timestamp - right[0]!.timestamp || left[0]!.lineIndex - right[0]!.lineIndex)
    .map(cluster => cluster.reduce((best, candidate) => {
      const consensus = cluster.reduce((sum, other) => sum + ocrLineSimilarity(candidate.text, other.text), 0) / cluster.length;
      const bestConsensus = cluster.reduce((sum, other) => sum + ocrLineSimilarity(best.text, other.text), 0) / cluster.length;
      const score = consensus + candidate.confidence / 500;
      const bestScore = bestConsensus + best.confidence / 500;
      return score > bestScore ? candidate : best;
    }).text)
    .join('\n');
}

function selectConsensusFrame(frames: OcrFrame[]): OcrFrame {
  return frames.reduce((best, candidate) => {
    const consensus = frames.reduce((sum, other) => sum + ocrFrameSimilarity(candidate.text, other.text), 0) / frames.length;
    const bestConsensus = frames.reduce((sum, other) => sum + ocrFrameSimilarity(best.text, other.text), 0) / frames.length;
    return consensus + candidate.confidence / 500 > bestConsensus + best.confidence / 500 ? candidate : best;
  });
}

export interface ChineseReadability {
  readable: boolean;
  hanChars: number;
  contentChars: number;
  hanRatio: number;
}

export function assessChineseReadability(text: string, confidence: number): ChineseReadability {
  const compact = normalizeOcrFrameText(text).replace(/[\s\p{P}\p{S}]/gu, '');
  const hanChars = compact.match(/\p{Script=Han}/gu)?.length ?? 0;
  const contentChars = compact.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const hanRatio = contentChars ? hanChars / contentChars : 0;
  return {
    readable: confidence >= MIN_READABLE_CONFIDENCE &&
      hanChars >= MIN_READABLE_HAN_CHARS &&
      hanRatio >= MIN_READABLE_HAN_RATIO,
    hanChars,
    contentChars,
    hanRatio,
  };
}

function rejectPendingRequests(error: Error): void {
  for (const pending of pendingRequests.values()) {
    clearTimeout(pending.timer);
    pending.reject(error);
  }
  pendingRequests.clear();
}

function handleWorkerLine(line: string, markReady: () => void): void {
  if (!line.trim()) return;
  const message = JSON.parse(line) as { ready?: boolean; id?: number; error?: string; result?: SceneOcrResult };
  if (message.ready) {
    markReady();
    return;
  }
  if (message.id === undefined) return;
  const pending = pendingRequests.get(message.id);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingRequests.delete(message.id);
  if (message.error || !message.result) pending.reject(new Error(message.error || 'video_ocr_worker_invalid_response'));
  else {
    const result = {
      text: normalizeOcrFrameText(message.result.text),
      confidence: Number.isFinite(message.result.confidence) ? message.result.confidence : 0,
      reviewRequired: Boolean(message.result.reviewRequired),
      candidateText: message.result.candidateText ? normalizeOcrFrameText(message.result.candidateText) : null,
    };
    exactOcrCache.set(pending.hash, result);
    pending.resolve(result);
  }
}

async function ensureWorker(): Promise<ChildProcessWithoutNullStreams> {
  if (workerProcess && workerReady) {
    await workerReady;
    return workerProcess;
  }
  const process = spawn(OCR_PYTHON, ['-u', OCR_WORKER_SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  workerProcess = process;
  workerOutput = '';
  workerErrorOutput = '';
  workerReady = new Promise<void>((resolve, reject) => {
    let ready = false;
    const markReady = () => {
      if (!ready) {
        ready = true;
        resolve();
      }
    };
    process.stdout.setEncoding('utf8');
    process.stderr.setEncoding('utf8');
    process.stdout.on('data', (chunk: string) => {
      workerOutput += chunk;
      let newline = workerOutput.indexOf('\n');
      while (newline >= 0) {
        const line = workerOutput.slice(0, newline);
        workerOutput = workerOutput.slice(newline + 1);
        try {
          handleWorkerLine(line, markReady);
        } catch (error) {
          rejectPendingRequests(error instanceof Error ? error : new Error(String(error)));
        }
        newline = workerOutput.indexOf('\n');
      }
    });
    process.stderr.on('data', (chunk: string) => {
      workerErrorOutput = `${workerErrorOutput}${chunk}`.slice(-4_000);
    });
    process.once('error', reject);
    process.once('exit', code => {
      const error = new Error(`video_ocr_worker_exited:${code ?? 'unknown'}:${workerErrorOutput.trim()}`);
      if (!ready) reject(error);
      rejectPendingRequests(error);
      if (workerProcess === process) {
        workerProcess = undefined;
        workerReady = undefined;
      }
    });
  });
  await workerReady;
  return process;
}

export async function shutdownVideoOcr(): Promise<void> {
  const process = workerProcess;
  workerProcess = undefined;
  workerReady = undefined;
  if (!process) return;
  rejectPendingRequests(new Error('video_ocr_worker_shutdown'));
  process.kill();
}

export async function recognizeVideoFrameImage(image: Buffer): Promise<SceneOcrResult> {
  const hash = createHash('sha256').update(image).digest('hex');
  const cached = exactOcrCache.get(hash);
  if (cached) return cached;
  const process = await ensureWorker();
  const id = nextRequestId++;
  return new Promise<SceneOcrResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      process.kill();
      reject(new Error('video_ocr_timeout'));
    }, OCR_TIMEOUT_MS);
    pendingRequests.set(id, { hash, resolve, reject, timer });
    process.stdin.write(`${JSON.stringify({ id, imageBase64: image.toString('base64'), mode: 'fast' })}\n`, error => {
      if (!error) return;
      clearTimeout(timer);
      pendingRequests.delete(id);
      reject(error);
    });
  });
}

async function findPrimaryVideo(page: Page): Promise<Locator | null> {
  const videos = page.locator('video:visible');
  const candidates: Array<{ index: number; area: number }> = [];
  for (let index = 0; index < await videos.count(); index += 1) {
    const box = await videos.nth(index).boundingBox().catch(() => null);
    if (box && box.width >= 80 && box.height >= 80) {
      candidates.push({ index, area: box.width * box.height });
    }
  }
  candidates.sort((a, b) => b.area - a.area);
  return candidates.length ? videos.nth(candidates[0]!.index) : null;
}

async function confirmPlayback(video: Locator): Promise<{ duration: number; currentTime: number }> {
  const metadata = await video.evaluate(async (node: HTMLVideoElement) => {
    if (node.ended) node.currentTime = 0;
    node.muted = true;
    await node.play();
    return { duration: node.duration, currentTime: node.currentTime };
  }).catch(() => null);
  if (!metadata) {
    await video.click({ position: { x: 10, y: 10 }, timeout: PLAYBACK_CONFIRM_MS }).catch(() => undefined);
  }

  const startedAt = Date.now();
  const startTime = metadata?.currentTime ?? await video.evaluate((node: HTMLVideoElement) => node.currentTime).catch(() => 0);
  while (Date.now() - startedAt < PLAYBACK_CONFIRM_MS) {
    const state = await video.evaluate((node: HTMLVideoElement) => ({
      currentTime: node.currentTime,
      duration: node.duration,
      paused: node.paused,
      readyState: node.readyState,
    })).catch(() => null);
    if (state && !state.paused && state.readyState >= 2 && state.currentTime >= startTime + 0.15) {
      if (!Number.isFinite(state.duration) || state.duration <= 0) throw new Error('video_duration_unavailable');
      return { duration: state.duration, currentTime: state.currentTime };
    }
    await video.page().waitForTimeout(200);
  }
  throw new Error('video_playback_not_advancing');
}

function uniqueTimes(values: number[]): number[] {
  return [...new Set(values.map(value => Math.round(Math.max(0, value) * 10) / 10))].sort((a, b) => a - b);
}

function initialSampleTimes(duration: number): number[] {
  const last = Math.max(0, duration - 0.25);
  return uniqueTimes([Math.min(0.5, last), Math.min(duration / 2, last), last]);
}

function expandedSampleTimes(duration: number, capacity: number): number[] {
  const regularTimes: number[] = [];
  for (let current = 0.5; current < duration; current += FRAME_INTERVAL_SECONDS) {
    regularTimes.push(Math.min(current, Math.max(0, duration - 0.25)));
  }
  const uniqueRegularTimes = uniqueTimes(regularTimes);
  if (uniqueRegularTimes.length <= capacity) return uniqueRegularTimes;
  const last = Math.max(0, duration - 0.25);
  return uniqueTimes(Array.from(
    { length: capacity },
    (_, index) => Math.min(last, duration * ((index + 0.5) / capacity)),
  ));
}

interface CapturedFrame {
  image: Buffer;
  mode: 'video_canvas' | 'rendered_video_screenshot';
  width: number;
  height: number;
}

async function captureRenderedVideoScreenshot(video: Locator): Promise<CapturedFrame> {
  const page = video.page();
  await video.scrollIntoViewIfNeeded().catch(() => undefined);
  const box = await video.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) throw new Error('video_display_size_unavailable');
  const frame = {
    x: Math.max(0, Math.floor(box.x)),
    y: Math.max(0, Math.floor(box.y)),
    width: Math.max(1, Math.ceil(box.width)),
    height: Math.max(1, Math.ceil(box.height)),
  };
  // Capture compositor output so browser overlays remain visible, then scale the
  // pixels before OCR instead of changing the page or the video DOM.
  let screenshot: Buffer;
  let scale = 3;
  try {
    const client = await page.context().newCDPSession(page);
    const result = await client.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { ...frame, scale: 3 },
    }) as { data: string };
    screenshot = Buffer.from(result.data, 'base64');
  } catch {
    scale = 1;
    screenshot = await page.screenshot({ type: 'png', clip: frame, animations: 'disabled' });
  }
  return {
    image: screenshot,
    mode: 'rendered_video_screenshot',
    width: frame.width * scale,
    height: frame.height * scale,
  };
}

async function captureVideoFrame(video: Locator): Promise<CapturedFrame> {
  return captureRenderedVideoScreenshot(video);
}

async function seekAndCapture(video: Locator, timestamp: number): Promise<CapturedFrame> {
  const actual = await video.evaluate(async (node: HTMLVideoElement, target: number) => {
    node.pause();
    if (Math.abs(node.currentTime - target) < 0.05) return node.currentTime;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('video_seek_timeout')), 3_000);
      node.addEventListener('seeked', () => {
        window.clearTimeout(timer);
        resolve();
      }, { once: true });
      node.currentTime = target;
    });
    return node.currentTime;
  }, timestamp);
  if (Math.abs(actual - timestamp) > 1) throw new Error('video_seek_mismatch');
  await video.evaluate(async (node: HTMLVideoElement) => {
    await new Promise<void>((resolve) => {
      const anyNode = node as HTMLVideoElement & { requestVideoFrameCallback?: (callback: FrameRequestCallback) => number };
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      window.setTimeout(finish, 500);
      if (typeof anyNode.requestVideoFrameCallback === 'function') {
        anyNode.requestVideoFrameCallback(finish);
        return;
      }
      requestAnimationFrame(finish);
    });
  }).catch(() => undefined);
  return captureVideoFrame(video);
}

async function recognizeAt(video: Locator, timestamp: number): Promise<OcrFrame> {
  const frame = await seekAndCapture(video, timestamp);
  let recognized: SceneOcrResult;
  try {
    recognized = await recognizeVideoFrameImage(frame.image);
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { ocrFrame: frame, ocrTimestamp: timestamp });
  }
  return {
    image: frame.image,
    timestamp,
    text: recognized.text,
    confidence: recognized.confidence,
    reviewRequired: recognized.reviewRequired,
    candidateText: recognized.candidateText,
    readable: assessChineseReadability(recognized.text, recognized.confidence).readable,
    captureMode: frame.mode,
    width: frame.width,
    height: frame.height,
  };
}

export async function saveVideoOcrEvidence(materialId: string | undefined, frames: OcrFrame[], root = 'data/evidence/video-ocr'): Promise<string | undefined> {
  if (!materialId || !frames.length) return undefined;
  const dir = join(root, materialId);
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const entries: Array<{ timestamp: number; path: string; width: number; height: number }> = [];
  for (const [index, frame] of frames.entries()) {
    const fileName = `${stamp}-frame-${index}-${frame.timestamp.toFixed(1)}.png`;
    const path = join(dir, fileName);
    await writeFile(path, frame.image);
    entries.push({ timestamp: frame.timestamp, path, width: frame.width, height: frame.height });
  }
  const manifest = join(dir, `${stamp}-evidence.json`);
  await writeFile(manifest, JSON.stringify({ materialId, frames: entries }, null, 2), 'utf8');
  return manifest;
}

export async function extractVideoText(page: Page, materialId?: string): Promise<VideoOcrResult> {
  const video = await findPrimaryVideo(page);
  if (!video) {
    return {
      text: null,
      attempted: false,
      playable: false,
      sampledFrames: 0,
      recognizedFrames: 0,
      timestamps: [],
      technicalFailure: false,
      reviewRequired: false,
      failureType: 'video_not_available',
    };
  }

  let duration = 0;
  // 在线阶段：onlineFrames 为少量代表帧（初始采样点），真正执行 mobile_a 快速 OCR 并产出初步候选。
  // coverageFrames 为其余采样时间点仅截图的证据帧，不在在线阶段做 OCR，延后到离线批量核对，
  // 避免在素材页面上串行等待数十帧。两者合并保证原有采样时间点和帧覆盖不减少。
  const onlineFrames: OcrFrame[] = [];
  const coverageFrames: OcrFrame[] = [];
  try {
    duration = (await confirmPlayback(video)).duration;
    const initialTimes = initialSampleTimes(duration);
    for (const timestamp of initialTimes) onlineFrames.push(await recognizeAt(video, timestamp));

    const initialReadableFrames = onlineFrames.filter(frame => frame.readable && !frame.reviewRequired);
    const pairwiseSimilarities = initialReadableFrames.flatMap((frame, index) =>
      initialReadableFrames.slice(index + 1).map(other => ocrFrameSimilarity(frame.text, other.text)));
    const stableFixedText = initialReadableFrames.length === initialTimes.length &&
      initialReadableFrames.length >= MIN_CONSENSUS_FRAMES &&
      pairwiseSimilarities.length > 0 &&
      pairwiseSimilarities.reduce((sum, score) => sum + score, 0) / pairwiseSimilarities.length >= STATIC_FRAME_THRESHOLD;
    // 为保持原有采样时间点和帧覆盖，仍捕获扩展帧作为证据，但不在在线阶段做 OCR。
    if (!stableFixedText) {
      const alreadySampled = new Set(initialTimes);
      for (const timestamp of expandedSampleTimes(duration, MAX_OCR_FRAMES - initialTimes.length)) {
        if (!alreadySampled.has(timestamp)) {
          const frame = await seekAndCapture(video, timestamp);
          coverageFrames.push({
            image: frame.image,
            timestamp,
            text: '',
            confidence: 0,
            readable: false,
            captureMode: frame.mode,
            width: frame.width,
            height: frame.height,
            reviewRequired: true,
            candidateText: null,
          });
        }
      }
    }

    const allFrames = [...onlineFrames, ...coverageFrames];
    const readableFrames = onlineFrames.filter(frame => frame.readable && !frame.reviewRequired);
    const outputFrames = stableFixedText ? [selectConsensusFrame(initialReadableFrames)] : readableFrames;
    const text = mergeOcrFrameTexts(outputFrames);
    const recognizedFrames = onlineFrames.filter(frame => frame.text.length > 0);
    const confidence = recognizedFrames.length
      ? recognizedFrames.reduce((sum, frame) => sum + frame.confidence, 0) / recognizedFrames.length
      : undefined;
    const captureMode = allFrames.some(frame => frame.captureMode === 'rendered_video_screenshot')
      ? 'rendered_video_screenshot'
      : allFrames[0]?.captureMode;
    const frameWidth = allFrames.length ? Math.max(...allFrames.map(frame => frame.width)) : undefined;
    const frameHeight = allFrames.length ? Math.max(...allFrames.map(frame => frame.height)) : undefined;
    const consensusFrameCount = stableFixedText ? initialReadableFrames.length : readableFrames.length;
    const consensusText = text || null;
    // 在线阶段只有在初始代表帧形成可靠共识时才允许作为可信候选；否则一律 reviewRequired，
    // 交由离线 Agent 复核（含动态字幕、无文字、书页正文误选等所有不确定情形）。
    const reviewRequired = !(consensusText && consensusFrameCount >= MIN_CONSENSUS_FRAMES);
    const unreadable = recognizedFrames.length > 0 && readableFrames.length === 0;
    // 保留低置信度/无可靠块的 OCR 候选（优先用 worker 返回的最佳努力候选），供人工/Agent 复核。
    const candidateText = (() => {
      const sources = onlineFrames.filter(frame => (frame.candidateText && frame.candidateText.length > 0) || frame.text.length > 0);
      if (!sources.length) return null;
      return mergeOcrFrameTexts(sources.map(frame => ({
        timestamp: frame.timestamp,
        text: frame.candidateText && frame.candidateText.length > 0 ? frame.candidateText : frame.text,
        confidence: frame.confidence,
      }))) || null;
    })();
    const evidencePath = await saveVideoOcrEvidence(materialId, allFrames).catch(() => undefined);
    return {
      text: reviewRequired ? null : consensusText,
      candidateText,
      reviewRequired,
      attempted: true,
      playable: true,
      durationSeconds: Math.round(duration * 10) / 10,
      sampledFrames: allFrames.length,
      recognizedFrames: recognizedFrames.length,
      confidence: confidence === undefined ? undefined : Math.round(confidence * 10) / 10,
      timestamps: allFrames.map(frame => frame.timestamp),
      captureMode,
      frameWidth,
      frameHeight,
      // 非异常路径：OCR 已成功执行，仅结果不确定/无文字/帧不一致，不属于技术故障。
      // 技术故障（worker 崩溃/超时/图片解码失败）只在下方 except 分支置 true 并触发 retry。
      technicalFailure: false,
      ...(evidencePath ? { evidencePath } : {}),
      failureType: reviewRequired
        ? (recognizedFrames.length > 0 ? 'video_ocr_needs_review' : 'video_ocr_no_text')
        : undefined,
    };
  } catch (error) {
    const typedError = error as { ocrFrame?: CapturedFrame; ocrTimestamp?: number };
    const frame = typedError.ocrFrame;
    if (frame) onlineFrames.push({ image: frame.image, timestamp: typedError.ocrTimestamp ?? 0, text: '', confidence: 0, readable: false, captureMode: frame.mode, width: frame.width, height: frame.height, reviewRequired: true, candidateText: null });
    const allFrames = [...onlineFrames, ...coverageFrames];
    const evidencePath = await saveVideoOcrEvidence(materialId, allFrames).catch(() => undefined);
    return {
      text: null,
      attempted: true,
      playable: true,
      durationSeconds: duration > 0 ? Math.round(duration * 10) / 10 : undefined,
      sampledFrames: allFrames.length,
      recognizedFrames: allFrames.filter(frame => frame.text.length > 0).length,
      timestamps: allFrames.map(frame => frame.timestamp),
      technicalFailure: true,
      reviewRequired: false,
      ...(evidencePath ? { evidencePath } : {}),
      failureType: error instanceof Error ? error.message : String(error),
    };
  }
}

export const videoOcrMaxFrames = MAX_OCR_FRAMES;
export const videoOcrReadabilityThreshold = {
  confidence: MIN_READABLE_CONFIDENCE,
  hanChars: MIN_READABLE_HAN_CHARS,
  hanRatio: MIN_READABLE_HAN_RATIO,
};
export const videoOcrTitleAlignmentThreshold = TITLE_ALIGNMENT_THRESHOLD;

export function isTerminalScriptResult(item: ScriptResult): boolean {
  return isReusableScriptResult(item);
}
