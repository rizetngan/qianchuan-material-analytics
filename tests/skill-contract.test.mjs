import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const skillPath = new URL('../skill/SKILL.md', import.meta.url);

test('skill has discoverable frontmatter and operational gates', async () => {
  const text = await readFile(skillPath, 'utf8');
  assert.match(text, /^---\nname: [a-z0-9-]+\ndescription: Use when .+\n---/);
  for (const section of [
    '## Inputs and confirmation',
    '## Data reuse contract',
    '## Human intervention',
    '## Web interaction contract',
    '## Resume and partial-run contract',
    '## Full-run contract',
    '## Completion gates',
  ]) {
    assert.match(text, new RegExp(section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(text, /视频脚本/);
  assert.match(text, /跳过.*脚本/);
  assert.match(text, /密码[\s\S]*不得|不得[\s\S]*密码/);
  assert.match(text, /左上角蓝色.*×/);
  assert.match(text, /run-analysis/);
  assert.match(text, /直接全量采集/);
  assert.doesNotMatch(text, /不超过 3 条素材/);
  assert.match(text, /账户.*筛选类型.*日期范围/);
  assert.match(text, /Cookie.*Credential Manager.*验证码/s);
  assert.match(text, /巨量引擎.*直达 URL/s);
  assert.match(text, /新建标签页.*直达 URL/s);
  assert.match(text, /aavid.*目标账户 ID/s);
  assert.doesNotMatch(text, /悬停.*切换/s);
  assert.match(text, /纯视频脚本.*DOM/s);
  assert.doesNotMatch(text, /点击“复制脚本”|点击“复制内容公式”/);
  assert.match(text, /DOM回退/);
  assert.match(text, /AI暂未识别出内容公式与脚本.*5 秒.*视频 OCR/s);
  assert.match(text, /currentTime.*video_ocr/s);
  assert.match(text, /无可播放视频.*OCR 未识别到有效文字.*平台无数据/s);
  assert.match(text, /技术失败.*failed\/retry/s);
  assert.match(text, /当前取帧\/可读性版本之前的 `video_ocr`.*旧 `failureType=ai_script_formula_not_identified`.*定向重试一次/s);
});
