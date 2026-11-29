import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeContent } from '../src/content/analysis.ts';

test('matches products from the configurable demo catalog', () => {
  const result = analyzeContent('示例商品A', '示例商品A这款产品可以帮助你快速完成练习。');
  assert.equal(result.productName, '示例商品 A');
  assert.equal(result.productSeries, '示例商品系列');
  assert.equal(result.productStatus, 'matched');
  assert.equal(result.recognitionSource, '纯视频脚本+素材名辅助');
});

test('script evidence takes priority when title and script disagree', () => {
  const result = analyzeContent('示例商品A', '示例商品B这款产品适合日常使用。');
  assert.equal(result.productName, '示例商品 B');
  assert.equal(result.productStatus, 'matched');
  assert.equal(result.candidates, '示例商品 A');
  assert.match(result.recognitionSource, /素材名冲突已记录/);
});

test('title-only matches remain inferred rather than confirmed', () => {
  const result = analyzeContent('示例商品A', '今天分享一个简单实用的方法。');
  assert.equal(result.productName, '示例商品 A');
  assert.equal(result.productStatus, 'inferred');
  assert.equal(result.recognitionSource, '素材名辅助（脚本未命中）');
});

test('unknown products remain pending review', () => {
  const result = analyzeContent('Unknown item', '今天分享一个没有出现在词库中的内容。');
  assert.equal(result.productName, '');
  assert.equal(result.productStatus, 'pending_review');
});

test('extracts hook, product response and CTA segments', () => {
  const result = analyzeContent(
    '示例商品A',
    '你是不是也想提升效率？这款产品提供系统练习和详细解析。现在下单即可开始体验。',
  );
  assert.equal(result.segments[0]?.role, 'K');
  assert.equal(result.segments.at(-1)?.role, 'CTA');
  assert.match(result.framework, /提问钩子/);
  assert.equal(result.relationship, '连贯');
});
