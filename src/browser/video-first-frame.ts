import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright';

export const videoFirstFrameExtractionVersion = 11;

export interface VideoFirstFrameResult {
  playable: boolean;
  durationSeconds?: number;
  timestamp?: number;
  captureMode?: 'rendered_video_screenshot' | 'loaded-frame-fallback';
  width?: number;
  height?: number;
  evidencePath?: string;
  technicalFailure: boolean;
  failureType?: string;
}

async function findPrimaryVideo(page: Page): Promise<Locator | null> {
  const videos = page.locator('video:visible');
  const candidates: Array<{ index: number; area: number }> = [];
  for (let index = 0; index < await videos.count(); index += 1) {
    const box = await videos.nth(index).boundingBox().catch(() => null);
    if (box && box.width >= 80 && box.height >= 80) candidates.push({ index, area: box.width * box.height });
  }
  candidates.sort((a, b) => b.area - a.area);
  return candidates.length ? videos.nth(candidates[0]!.index) : null;
}

async function readVideoState(video: Locator): Promise<{ currentTime: number; duration: number; readyState: number; width: number; height: number } | null> {
  return video.evaluate((node: HTMLVideoElement) => ({
    currentTime: node.currentTime,
    duration: node.duration,
    readyState: node.readyState,
    width: node.videoWidth,
    height: node.videoHeight,
  })).catch(() => null);
}

async function captureVisibleFrame(video: Locator): Promise<{ image: Buffer; width: number; height: number }> {
  const page = video.page();
  await video.scrollIntoViewIfNeeded();
  const box = await video.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) throw new Error('video_display_size_unavailable');
  const clip = { x: Math.max(0, Math.floor(box.x)), y: Math.max(0, Math.floor(box.y)), width: Math.max(1, Math.ceil(box.width)), height: Math.max(1, Math.ceil(box.height)) };
  try {
    const client = await page.context().newCDPSession(page);
    const result = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false, clip: { ...clip, scale: 3 } }) as { data: string };
    return { image: Buffer.from(result.data, 'base64'), width: clip.width * 3, height: clip.height * 3 };
  } catch {
    return { image: await page.screenshot({ type: 'png', clip, animations: 'disabled' }), width: clip.width, height: clip.height };
  }
}

async function captureFirstFrame(video: Locator): Promise<{ image: Buffer; width: number; height: number; timestamp: number; captureMode: 'rendered_video_screenshot' | 'loaded-frame-fallback'; duration?: number }> {
  const state = await readVideoState(video);
  if (!state) throw new Error('video_state_unavailable');
  if (!Number.isFinite(state.duration) || state.duration <= 0) throw new Error('video_duration_unavailable');
  const page = video.page();
  const canSeek = state.readyState >= 2;
  if (canSeek) {
    try {
      await video.evaluate(async (node: HTMLVideoElement) => {
        node.pause();
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('video_seek_timeout')), 3_000);
          node.addEventListener('seeked', () => { window.clearTimeout(timer); resolve(); }, { once: true });
          node.currentTime = 0;
        });
      });
      const frame = await captureVisibleFrame(video);
      return { ...frame, timestamp: 0, captureMode: 'rendered_video_screenshot', duration: state.duration };
    } catch (error) {
      const fallbackState = await readVideoState(video);
      if (!fallbackState || fallbackState.readyState < 2 || fallbackState.width <= 0 || fallbackState.height <= 0) throw error instanceof Error ? error : new Error(String(error));
      const frame = await captureVisibleFrame(video);
      return { ...frame, timestamp: fallbackState.currentTime, captureMode: 'loaded-frame-fallback', duration: fallbackState.duration };
    }
  }
  const fallbackState = await readVideoState(video);
  if (!fallbackState || fallbackState.readyState < 2 || fallbackState.width <= 0 || fallbackState.height <= 0) throw new Error('video_seek_timeout');
  const frame = await captureVisibleFrame(video);
  return { ...frame, timestamp: fallbackState.currentTime, captureMode: 'loaded-frame-fallback', duration: fallbackState.duration };
}

export async function saveVideoFirstFrameEvidence(accountId: string, materialId: string, frame: { image: Buffer; width: number; height: number; timestamp: number; captureMode: 'rendered_video_screenshot' | 'loaded-frame-fallback' }, root = 'data/evidence/video-first-frame'): Promise<string> {
  const dir = join(root, accountId, materialId);
  await mkdir(dir, { recursive: true });
  const imagePath = join(dir, `first-frame-${frame.timestamp.toFixed(1)}.png`);
  const manifestPath = join(dir, 'manifest.json');
  await writeFile(imagePath, frame.image);
  await writeFile(manifestPath, JSON.stringify({ accountId, materialId, compositeKey: `${accountId}:${materialId}`, imagePath, timestamp: frame.timestamp, captureMode: frame.captureMode, dimensions: { width: frame.width, height: frame.height }, capturedAt: new Date().toISOString() }, null, 2), 'utf8');
  return manifestPath;
}

export async function captureVideoFirstFrame(page: Page, accountId: string, materialId: string): Promise<VideoFirstFrameResult> {
  const video = await findPrimaryVideo(page);
  if (!video) return { playable: false, technicalFailure: false, failureType: 'video_not_available' };
  try {
    const frame = await captureFirstFrame(video);
    const evidencePath = await saveVideoFirstFrameEvidence(accountId, materialId, frame);
    return { playable: true, durationSeconds: frame.duration ? Math.round(frame.duration * 10) / 10 : undefined, timestamp: frame.timestamp, captureMode: frame.captureMode, width: frame.width, height: frame.height, evidencePath, technicalFailure: false };
  } catch (error) {
    return { playable: true, technicalFailure: true, failureType: error instanceof Error ? error.message : String(error) };
  }
}
