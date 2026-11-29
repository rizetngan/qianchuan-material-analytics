import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import ExcelJS from 'exceljs';

interface FirstFrameManifest {
  accountId: string;
  materialId: string;
  compositeKey: string;
  imagePath: string;
  timestamp: number;
  captureMode: string;
  dimensions: { width: number; height: number };
  capturedAt: string;
}

interface ResultContext { accountAlias?: string; filter?: string; status?: string; pendingUserReview?: boolean; videoDurationSeconds?: number; updatedAt?: string; }

async function manifests(root: string): Promise<FirstFrameManifest[]> {
  if (!existsSync(root)) return [];
  const output: FirstFrameManifest[] = [];
  for (const account of await readdir(root, { withFileTypes: true })) {
    if (!account.isDirectory()) continue;
    for (const material of await readdir(join(root, account.name), { withFileTypes: true })) {
      if (!material.isDirectory()) continue;
      const path = join(root, account.name, material.name, 'manifest.json');
      try {
        const value = JSON.parse(await readFile(path, 'utf8')) as FirstFrameManifest;
        if (value.accountId === account.name && value.materialId === material.name && existsSync(value.imagePath)) output.push(value);
      } catch { /* only valid manifests with a real PNG are reportable */ }
    }
  }
  return output;
}

async function resultContexts(resultsDir: string): Promise<Map<string, ResultContext>> {
  const contexts = new Map<string, ResultContext>();
  if (!existsSync(resultsDir)) return contexts;
  for (const entry of await readdir(resultsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
    for (const line of (await readFile(join(resultsDir, entry.name), 'utf8')).split(/\r?\n/)) {
      try {
        const item = JSON.parse(line) as ResultContext & { accountId?: string; materialId?: string };
        if (item.accountId && item.materialId) contexts.set(`${item.accountId}:${item.materialId}`, item);
      } catch { /* ignore partial JSONL tails */ }
    }
  }
  return contexts;
}

export async function createVideoFirstFrameSummary(outputPath: string, options: { evidenceRoot?: string; resultsDir?: string } = {}): Promise<{ output: string; rows: number }> {
  const evidenceRoot = options.evidenceRoot ?? join('data', 'evidence', 'video-first-frame');
  const resultsDir = options.resultsDir ?? join('data', 'state', 'script-results');
  const [items, contexts] = await Promise.all([manifests(evidenceRoot), resultContexts(resultsDir)]);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('待用户处理首帧');
  sheet.columns = [
    { header: '账户ID', key: 'accountId', width: 20 }, { header: '账户', key: 'account', width: 20 }, { header: '筛选类型', key: 'filter', width: 12 },
    { header: '素材ID/视频ID', key: 'materialId', width: 22 }, { header: '复合键', key: 'compositeKey', width: 44 }, { header: '状态', key: 'status', width: 16 },
    { header: '首帧路径', key: 'imagePath', width: 62 }, { header: '首帧时间', key: 'timestamp', width: 12 }, { header: '取帧方式', key: 'captureMode', width: 28 },
    { header: '宽', key: 'width', width: 10 }, { header: '高', key: 'height', width: 10 }, { header: '时长', key: 'duration', width: 12 },
    { header: '待用户决定', key: 'pending', width: 16 }, { header: '采集时间', key: 'capturedAt', width: 26 },
  ];
  for (const item of items.sort((a, b) => a.compositeKey.localeCompare(b.compositeKey))) {
    const context = contexts.get(item.compositeKey);
    sheet.addRow({ accountId: item.accountId, account: context?.accountAlias ?? '', filter: context?.filter ?? '', materialId: item.materialId, compositeKey: item.compositeKey, status: context?.status ?? 'user_skipped', imagePath: item.imagePath, timestamp: item.timestamp, captureMode: item.captureMode, width: item.dimensions.width, height: item.dimensions.height, duration: context?.videoDurationSeconds ?? '', pending: context?.pendingUserReview ? '是' : '待确认', capturedAt: item.capturedAt });
  }
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  await mkdir(dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
  return { output: outputPath, rows: items.length };
}
