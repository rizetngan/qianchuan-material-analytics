import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { collectScripts } from '../browser/collector.js';
import { exportRawWorkbook } from '../browser/exporter.js';
import { config, loadAccountUrlRegistry, loadAccounts } from '../config.js';
import { openDatabase } from '../db.js';
import { mergeScriptResults } from '../excel/merge.js';
import { createFinalSummary } from '../excel/summary.js';
import { annotateEnhancedWorkbook } from '../content/backfill.js';
import { createScriptPerformanceReport } from '../report/script-performance.js';
import { createScriptPerformanceHtmlReport } from '../report/script-performance-html.js';
import { workbookPath } from '../storage/naming.js';
import type { FilterType } from '../types.js';
import {
  coveredResultsFromJsonl,
  isScriptResultFileForAccount,
  mergeReusableResults,
  missingMaterialIds,
  reusableResultsFromJsonl,
} from '../script-results.js';

type RunInput = { start: string; end: string; forceRefresh?: boolean; profile?: string; reuseScripts?: boolean; waitForLogin?: boolean };
type CompletedUnit = { accountAlias: string; filter: FilterType; enhancedPath: string };

async function sha256(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

function resultPath(accountId: string, alias: string, start: string, end: string, filter: FilterType): string {
  const safe = (value: string) => value.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_');
  return join(config.dataDir, 'state', 'script-results', `scripts__${safe(accountId)}__${safe(alias)}__${start}_${end}__${safe(filter)}.jsonl`);
}

async function countRawIds(rawPath: string): Promise<Set<string>> {
  const workbook = new (await import('exceljs')).default.Workbook();
  await workbook.xlsx.readFile(rawPath);
  const sheet = workbook.worksheets[0];
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => headers.set(String(cell.value ?? '').trim(), column));
  const idColumn = headers.get('素材ID') ?? headers.get('视频ID');
  if (!idColumn) throw new Error('原始表缺少素材ID/视频ID列');
  const ids = new Set<string>();
  for (let row = 2; row <= sheet.rowCount; row += 1) {
    const value = String(sheet.getRow(row).getCell(idColumn).value ?? '').trim();
    if (/^\d{6,}$/.test(value)) ids.add(value);
  }
  return ids;
}

async function readReusableResults(path: string) {
  return reusableResultsFromJsonl(await readFile(path, 'utf8'));
}

async function readCoveredResults(path: string) {
  return coveredResultsFromJsonl(await readFile(path, 'utf8'));
}

export function isBrowserContextClosedError(error: unknown): boolean {
  const message = String(error);
  return message.includes('Target page, context or browser has been closed') ||
    message.includes('Browser has been closed') ||
    message.includes('Page closed');
}

export async function replaceClosedBrowserContext<T extends { close(): Promise<void> }>(
  error: unknown,
  current: T,
  launch: () => Promise<T>,
): Promise<T> {
  if (!isBrowserContextClosedError(error)) throw error;
  await current.close().catch(() => undefined);
  return launch();
}

async function historicalReusableResults(accountId: string) {
  const directory = join(config.dataDir, 'state', 'script-results');
  const results = new Map();
  if (!existsSync(directory)) return results;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !isScriptResultFileForAccount(entry.name, accountId)) continue;
    mergeReusableResults(results, (await readReusableResults(join(directory, entry.name))).values());
  }
  return results;
}

async function appendHistoricalResults(path: string, rawIds: Set<string>, accountId: string): Promise<void> {
  const current = existsSync(path) ? await readReusableResults(path) : new Map();
  const history = await historicalReusableResults(accountId);
  const additions = missingMaterialIds(rawIds, current)
    .map(id => history.get(id))
    .filter((result): result is NonNullable<typeof result> => Boolean(result));
  if (additions.length === 0) return;
  await mkdir(join(config.dataDir, 'state', 'script-results'), { recursive: true });
  await appendFile(path, `${additions.map(result => JSON.stringify(result)).join('\n')}\n`, 'utf8');
}

export async function runAnalysis(input: RunInput): Promise<void> {
  const runId = `analysis__${input.start}_${input.end}`;
  const db = openDatabase();
  const now = new Date().toISOString();
  db.prepare('INSERT OR REPLACE INTO tasks (id, status, selection_json, created_at, updated_at) VALUES (?, ?, ?, COALESCE((SELECT created_at FROM tasks WHERE id = ?), ?), ?)')
    .run(runId, 'running', JSON.stringify(input), runId, now, now);
  const completed: CompletedUnit[] = [];
  const failures: Array<{ accountAlias: string; filter: FilterType; error: string }> = [];
  let loginGatePending = input.waitForLogin === true;
  const profile = join(config.dataDir, 'state', 'profiles', input.profile ?? 'recorder');
  const launchContext = () => chromium.launchPersistentContext(profile, {
    headless: config.headless, acceptDownloads: true, viewport: { width: 1440, height: 900 },
  });
  const accountConfigByAlias = new Map(loadAccounts().map(account => [account.alias, account] as const));
  let context = await launchContext();
  try {
    for (const account of loadAccountUrlRegistry()) {
      const credentials = accountConfigByAlias.get(account.alias);
      const storedLogin = credentials?.usernameCredentialKey && credentials.passwordCredentialKey
        ? { usernameCredentialKey: credentials.usernameCredentialKey, passwordCredentialKey: credentials.passwordCredentialKey, acceptTerms: credentials.acceptTerms === true }
        : undefined;
      for (const filter of account.collectFilters) {
        const rawPath = workbookPath(config.dataDir, { stage: 'raw', accountId: account.accountId, accountAlias: account.alias, start: input.start, end: input.end, filter });
        const enhancedPath = workbookPath(config.dataDir, { stage: 'enhanced', accountId: account.accountId, accountAlias: account.alias, start: input.start, end: input.end, filter });
        const scriptsPath = resultPath(account.accountId, account.alias, input.start, input.end, filter);
        let recoveredContext = false;
        while (true) try {
          if (!existsSync(rawPath) || input.forceRefresh) {
            await exportRawWorkbook({ accountAlias: account.alias, targetUrl: account.url, entryUrl: account.url, start: input.start, end: input.end, filter, profileAlias: input.profile ?? 'recorder', storedLogin, context, waitForLogin: loginGatePending });
            loginGatePending = false;
          }
          const rawHash = await sha256(rawPath);
          db.prepare('INSERT OR IGNORE INTO export_snapshots (account_alias, filter_type, start_date, end_date, file_path, sha256, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(account.alias, filter, input.start, input.end, rawPath, rawHash, new Date().toISOString());
          const rawIds = await countRawIds(rawPath);
          if (input.reuseScripts) await appendHistoricalResults(scriptsPath, rawIds, account.accountId);
          const current = existsSync(scriptsPath) ? await readCoveredResults(scriptsPath) : new Map();
          const missing = missingMaterialIds(rawIds, current);
          if (existsSync(enhancedPath) && missing.length === 0) {
            await annotateEnhancedWorkbook(enhancedPath, account.alias);
            completed.push({ accountAlias: account.alias, filter, enhancedPath });
            console.log(JSON.stringify({ event: 'unit_reused', accountAlias: account.alias, filter, stage: 'enhanced' }));
            break;
          }
          if (missing.length === 0) {
            console.log(JSON.stringify({ event: 'scripts_reused', accountAlias: account.alias, filter, scriptsPath, matched: rawIds.size, raw: rawIds.size }));
          } else {
            await collectScripts(rawPath, account.alias, account.url, filter, account.url, undefined, undefined, input.profile ?? 'recorder', storedLogin, scriptsPath, context, loginGatePending, account.accountId);
            loginGatePending = false;
          }
          if (!existsSync(scriptsPath)) throw new Error(`缺少脚本结果: ${account.alias}/${filter}`);
          const scripts = scriptsPath;
          const output = await mergeScriptResults({ rawPath, resultPath: scripts, accountId: account.accountId, accountAlias: account.alias, start: input.start, end: input.end, filter, dataRoot: config.dataDir });
          await annotateEnhancedWorkbook(output, account.alias);
          completed.push({ accountAlias: account.alias, filter, enhancedPath: output });
          console.log(JSON.stringify({ event: 'unit_complete', accountAlias: account.alias, filter, enhancedPath: output }));
          break;
        } catch (error) {
          if (isBrowserContextClosedError(error)) {
            context = await replaceClosedBrowserContext(error, context, launchContext);
            if (!recoveredContext) {
              recoveredContext = true;
              console.log(JSON.stringify({ event: 'browser_context_recovered', accountAlias: account.alias, filter }));
              continue;
            }
          }
          failures.push({ accountAlias: account.alias, filter, error: String(error) });
          console.log(JSON.stringify({ event: 'unit_failed', accountAlias: account.alias, filter, error: String(error) }));
          break;
        }
      }
    }
    const expected = loadAccountUrlRegistry().reduce((count, account) => count + account.collectFilters.length, 0);
    const receiptPath = join(config.dataDir, 'outputs', 'summary', `receipt__${input.start}_${input.end}.json`);
    await mkdir(join(config.dataDir, 'outputs', 'summary'), { recursive: true });
    if (completed.length === expected && failures.length === 0) {
      const summaryPath = join(config.dataDir, 'outputs', 'summary', `final__${loadAccountUrlRegistry().length}accounts__${input.start}_${input.end}.xlsx`);
      await createFinalSummary(completed, summaryPath);
      const reportPath = join(config.dataDir, 'outputs', 'summary', `产品脚本分析报告__${input.start}_${input.end}.xlsx`);
      await createScriptPerformanceReport(summaryPath, reportPath, `${input.start} 至 ${input.end}`);
      await createScriptPerformanceHtmlReport(reportPath, join(config.dataDir, 'outputs', 'summary', `产品脚本分析可视化报告__${input.start}_${input.end}.html`), `${input.start} 至 ${input.end}`);
      await writeFile(receiptPath, JSON.stringify({ runId, status: 'complete', expected, completed: completed.length, failures, summaryPath }, null, 2), 'utf8');
      db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('complete', new Date().toISOString(), runId);
      console.log(JSON.stringify({ event: 'analysis_complete', runId, summaryPath, expected }));
      return;
    }
    await writeFile(receiptPath, JSON.stringify({ runId, status: 'partial', expected, completed: completed.length, failures }, null, 2), 'utf8');
    db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('partial', new Date().toISOString(), runId);
    throw new Error(`全流程未完成: ${completed.length}/${expected} 个账户筛选组合完成，失败 ${failures.length} 个`);
  } finally {
    await context.close();
    db.close();
  }
}
