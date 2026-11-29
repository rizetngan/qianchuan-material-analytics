import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const root = process.cwd();
const registryPath = join(root, 'docs', 'playwright-actions.json');
const outputPath = join(root, 'docs', 'playwright-workflow.md');
const registry = JSON.parse(await readFile(registryPath, 'utf8'));
const seen = new Set();

async function sourceLine(source, id) {
  const path = join(root, source);
  const text = await readFile(path, 'utf8');
  const marker = `@workflow-action ${id}`;
  const markerIndex = text.indexOf(marker);
  if (markerIndex < 0) throw new Error(`${id}: 未找到源码标记 ${source}`);
  return { text, line: text.slice(0, markerIndex).split(/\r?\n/).length };
}

for (const action of registry.actions) {
  if (seen.has(action.id)) throw new Error(`重复动作编号: ${action.id}`);
  seen.add(action.id);
  const { text, line } = await sourceLine(action.source, action.id);
  if (!new RegExp(`(?:function|const)\\s+${action.symbol}\\s*\\(`).test(text)) {
    throw new Error(`${action.id}: 未找到函数符号 ${action.symbol}`);
  }
  action.line = line;
}
for (const [from, to] of registry.edges) {
  if (!seen.has(from) || !seen.has(to)) throw new Error(`边引用不存在的动作: ${from} -> ${to}`);
}

const mermaid = [
  '```mermaid',
  'flowchart LR',
  ...registry.actions.map(action => `  ${action.id.replace('-', '_')}["${action.id} ${action.title}<br/>${action.symbol}<br/>${action.source}:${action.line}"]`),
  ...registry.edges.map(([from, to]) => `  ${from.replace('-', '_')} --> ${to.replace('-', '_')}`),
  '```',
].join('\n');
const rows = registry.actions.map(action => `| ${action.id} | ${action.title} | \`${action.symbol}()\` | [${action.source}:${action.line}](../${action.source}#L${action.line}) | ${action.target} |`).join('\n');
const document = `# Playwright 网页动作流程图\n\n本文件由 \`scripts/generate-playwright-workflow.mjs\` 生成。动作编号是稳定索引；源码行号仅用于当前版本导航。\n\n${mermaid}\n\n## 动作—代码映射\n\n| 编号 | 网页动作 | Playwright 入口 | 源码 | 目标/定位意图 |\n|---|---|---|---|---|\n${rows}\n\n## 阅读边界\n\n- PW 编号只覆盖网页动作；账户遍历、Excel 合并、文案分析和汇总属于业务编排。\n- selector 和等待实现仍以源码为唯一事实来源；本表不复制 selector。\n- 修改动作标记、函数符号或动作顺序后必须重新运行生成脚本和契约测试。\n`;
await writeFile(outputPath, document, 'utf8');
console.log(JSON.stringify({ output: relative(root, outputPath), actions: registry.actions.length, edges: registry.edges.length }));
