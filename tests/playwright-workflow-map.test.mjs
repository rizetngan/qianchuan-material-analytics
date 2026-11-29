import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.cwd();
const registry = JSON.parse(await readFile(join(root, 'docs', 'playwright-actions.json'), 'utf8'));

test('every mapped Playwright action has a unique source marker and symbol', async () => {
  const ids = new Set();
  const document = await readFile(join(root, 'docs', 'playwright-workflow.md'), 'utf8');
  for (const action of registry.actions) {
    assert.equal(ids.has(action.id), false, `重复动作编号: ${action.id}`);
    ids.add(action.id);
    const source = await readFile(join(root, action.source), 'utf8');
    assert.match(source, new RegExp(`@workflow-action\\s+${action.id}\\b`));
    assert.match(source, new RegExp(`(?:function|const)\\s+${action.symbol}\\s*\\(`));
    const markerLine = source.slice(0, source.indexOf(`@workflow-action ${action.id}`)).split(/\r?\n/).length;
    assert.match(document, new RegExp(`${action.id}.*${action.source}:${markerLine}`), `流程图未同步: ${action.id}`);
  }
});

test('workflow edges only reference mapped actions', () => {
  const ids = new Set(registry.actions.map(action => action.id));
  for (const [from, to] of registry.edges) {
    assert.equal(ids.has(from), true, `不存在的起点: ${from}`);
    assert.equal(ids.has(to), true, `不存在的终点: ${to}`);
  }
});
