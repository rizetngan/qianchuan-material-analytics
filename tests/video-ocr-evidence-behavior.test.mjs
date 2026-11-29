import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveVideoOcrEvidence } from '../src/browser/video-text-ocr.ts';

test('OCR evidence writer preserves every captured frame for an OCR attempt', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qianchuan-ocr-evidence-'));
  try {
    const manifest = await saveVideoOcrEvidence('material-1', [
      { image: Buffer.from('png-a'), timestamp: 0.5, text: '', confidence: 0, readable: false, captureMode: 'rendered_video_screenshot', width: 633, height: 1125 },
      { image: Buffer.from('png-b'), timestamp: 2, text: '异常前已抓到', confidence: 90, readable: true, captureMode: 'rendered_video_screenshot', width: 633, height: 1125 },
    ], root);
    assert.ok(manifest);
    const parsed = JSON.parse(await readFile(manifest, 'utf8'));
    assert.equal(parsed.frames.length, 2);
    assert.deepEqual(parsed.frames.map(frame => frame.timestamp), [0.5, 2]);
    assert.equal((await readdir(join(root, 'material-1'))).filter(name => name.endsWith('.png')).length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
