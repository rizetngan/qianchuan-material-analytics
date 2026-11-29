import process from 'node:process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { discoverPage } from './browser/discovery.js';
import { config, loadAccountUrlRegistry, loadAccounts, resolveAccountUrl } from './config.js';
import { openDatabase } from './db.js';
import { parseConfirmedDateRange } from './dates.js';
import { startControlServer } from './control/server.js';
import { collectScripts } from './browser/collector.js';
import { mergeScriptResults } from './excel/merge.js';
import { checkNavigation } from './browser/navigation-check.js';
import { exportRawWorkbook } from './browser/exporter.js';
import { runAnalysis } from './workflow/controller.js';
import { annotateEnhancedWorkbook } from './content/backfill.js';
import { createFinalSummary } from './excel/summary.js';
import { workbookPath } from './storage/naming.js';
import { createScriptPerformanceReport } from './report/script-performance.js';
import { createScriptPerformanceHtmlReport } from './report/script-performance-html.js';
import { mergeManualReviewWorkbook } from './excel/manual-merge.js';
import { createVideoFirstFrameSummary } from './excel/video-first-frame-summary.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'preflight';
  // Keep JSON workflow output on stdout unchanged; release notices are advisory.
  try {
    const helper = fileURLToPath(new URL('../scripts/release-update.mjs', import.meta.url));
    const { stdout } = await promisify(execFile)(process.execPath, [helper, '--check'], { timeout: 6500, windowsHide: true });
    const update = JSON.parse(stdout);
    if (update.status === 'available') process.stderr.write('Update available: ' + update.latest + '. Approve and run npm run update -- ' + update.latest + ' before the next workflow.\n');
  } catch { /* Offline or unavailable checks never block analysis. */ }
  if (command === 'discover') {
    const materialIds = (arg('--material-ids') ?? '').split(',').map(value => value.trim()).filter(Boolean);
    await discoverPage(arg('--url'), arg('--account') ?? 'discovery', materialIds);
    return;
  }
  if (command === 'collect') {
    const raw = arg('--raw');
    const accountReference = arg('--account');
    const resolved = accountReference && !arg('--url') ? resolveAccountUrl(accountReference) : undefined;
    const url = arg('--url') ?? resolved?.url ?? config.baseUrl;
    const entryUrl = arg('--entry') ?? url;
    if (!raw || !url) throw new Error('collect 需要 --raw 和 --url');
    const filter = (arg('--filter') ?? '推商品') as '推直播' | '推商品';
    if (filter !== '推直播' && filter !== '推商品') throw new Error('--filter 只能是推直播或推商品');
    const limitValue = arg('--limit');
    const limit = limitValue ? Number(limitValue) : undefined;
    const engineAccountName = arg('--engine-account');
    const usernameCredentialKey = arg('--username-credential');
    const passwordCredentialKey = arg('--password-credential');
    const resultPath = arg('--results');
    if (limitValue && (!Number.isInteger(limit) || (limit ?? 0) < 1)) throw new Error('--limit 必须是正整数');
    const storedLogin = usernameCredentialKey && passwordCredentialKey ? {
      usernameCredentialKey, passwordCredentialKey, acceptTerms: process.argv.includes('--accept-terms'),
    } : undefined;
    await collectScripts(raw, resolved?.accountId ?? accountReference ?? 'default', url, filter, entryUrl, limit, engineAccountName, arg('--profile'), storedLogin, resultPath, undefined, process.argv.includes('--wait-for-login'));
    return;
  }
  if (command === 'merge') {
    const raw = arg('--raw');
    const resultPath = arg('--results');
    const accountId = arg('--account');
    const accountAlias = arg('--alias') ?? accountId;
    const start = arg('--start');
    const end = arg('--end');
    const filter = (arg('--filter') ?? '推商品') as '推直播' | '推商品';
    if (!raw || !resultPath || !accountId || !accountAlias || !start || !end) {
      throw new Error('merge 需要 --raw --results --account --alias --start --end');
    }
    if (filter !== '推直播' && filter !== '推商品') throw new Error('--filter 只能是推直播或推商品');
    const output = await mergeScriptResults({ rawPath: raw, resultPath, accountId, accountAlias, start, end, filter, dataRoot: config.dataDir, allowPartial: process.argv.includes('--allow-partial') });
    console.log(JSON.stringify({ event: 'merge_complete', output }));
    return;
  }
  if (command === 'merge-manual') {
    const input = arg('--input');
    const start = arg('--start');
    const end = arg('--end');
    if (!input || !start || !end) throw new Error('merge-manual 需要 --input --start --end');
    const result = await mergeManualReviewWorkbook({ input, start, end });
    console.log(JSON.stringify({ event: 'merge_manual_complete', ...result }));
    return;
  }
  if (command === 'summarize-video-first-frames') {
    const output = arg('--output') ?? resolve(config.dataDir, 'outputs', 'summary', '待用户处理__视频首帧汇总.xlsx');
    const result = await createVideoFirstFrameSummary(output, { evidenceRoot: arg('--evidence-root'), resultsDir: arg('--results-dir') });
    console.log(JSON.stringify({ event: 'video_first_frame_summary_complete', ...result }));
    return;
  }
  if (command === 'navigate') {
    const entry = arg('--entry') ?? config.baseUrl;
    const accountReference = arg('--account');
    const resolved = accountReference && !arg('--url') ? resolveAccountUrl(accountReference) : undefined;
    const target = arg('--url') ?? resolved?.url ?? config.baseUrl;
    const account = resolved?.accountId ?? accountReference ?? 'navigation-check';
    const filter = (arg('--filter') ?? '推商品') as '推直播' | '推商品';
    if (!entry || !target) throw new Error('navigate 需要 --entry 和 --url');
    if (filter !== '推直播' && filter !== '推商品') throw new Error('--filter 只能是推直播或推商品');
    await checkNavigation(entry, target, account, filter);
    return;
  }
  if (command === 'export') {
    const alias = arg('--alias');
    const resolved = alias && !arg('--url') ? resolveAccountUrl(alias) : undefined;
    const url = arg('--url') ?? resolved?.url ?? config.baseUrl;
    const entry = arg('--entry') ?? url;
    const start = arg('--start');
    const end = arg('--end');
    const usernameCredentialKey = arg('--username-credential');
    const passwordCredentialKey = arg('--password-credential');
    const filter = (arg('--filter') ?? '推商品') as '推直播' | '推商品';
    if (!alias || !url || !start || !end) throw new Error('export 需要 --alias --url --start --end');
    if (filter !== '推直播' && filter !== '推商品') throw new Error('--filter 只能是推直播或推商品');
    const storedLogin = usernameCredentialKey && passwordCredentialKey ? {
      usernameCredentialKey, passwordCredentialKey, acceptTerms: process.argv.includes('--accept-terms'),
    } : undefined;
    await exportRawWorkbook({ accountAlias: alias, targetUrl: url, entryUrl: entry, start, end, filter, profileAlias: arg('--profile'), storedLogin });
    return;
  }
  if (command === 'run-analysis') {
    const start = arg('--start');
    const end = arg('--end');
    if (!start || !end) throw new Error('run-analysis 需要 --start 和 --end');
    parseConfirmedDateRange(start, end);
    await runAnalysis({
      start,
      end,
      forceRefresh: process.argv.includes('--force-refresh'),
      reuseScripts: !process.argv.includes('--no-reuse-scripts'),
      profile: arg('--profile'),
      waitForLogin: process.argv.includes('--wait-for-login'),
    });
    return;
  }
  if (command === 'backfill-content') {
    const start = arg('--start');
    const end = arg('--end');
    if (!start || !end) throw new Error('backfill-content 需要 --start 和 --end');
    const entries = loadAccountUrlRegistry();
    const inputs = [];
    for (const account of entries) for (const filter of account.collectFilters) {
      const enhancedPath = workbookPath(config.dataDir, { stage: 'enhanced', accountId: account.accountId, accountAlias: account.alias, start, end, filter });
      if (!existsSync(enhancedPath)) throw new Error(`缺少增强表: ${account.alias}/${filter}`);
      await annotateEnhancedWorkbook(enhancedPath, account.alias);
      inputs.push({ accountAlias: account.alias, filter, enhancedPath });
    }
    const output = resolve(config.dataDir, 'outputs', 'summary', `final__${entries.length}accounts__${start}_${end}.xlsx`);
    await createFinalSummary(inputs, output);
    console.log(JSON.stringify({ event: 'content_backfill_complete', output, units: inputs.length }));
    return;
  }
  if (command === 'report-script-performance') {
    const start = arg('--start');
    const end = arg('--end');
    if (!start || !end) throw new Error('report-script-performance 需要 --start 和 --end');
    const summaryPath = resolve(config.dataDir, 'outputs', 'summary', `final__${loadAccountUrlRegistry().length}accounts__${start}_${end}.xlsx`);
    const output = resolve(config.dataDir, 'outputs', 'summary', `产品脚本分析报告__${start}_${end}.xlsx`);
    await createScriptPerformanceReport(summaryPath, output, `${start} 至 ${end}`);
    console.log(JSON.stringify({ event: 'script_performance_report_complete', output }));
    return;
  }
  if (command === 'report-script-performance-html') {
    const start = arg('--start');
    const end = arg('--end');
    if (!start || !end) throw new Error('report-script-performance-html 需要 --start 和 --end');
    const source = resolve(config.dataDir, 'outputs', 'summary', `产品脚本分析报告__${start}_${end}.xlsx`);
    const output = resolve(config.dataDir, 'outputs', 'summary', `产品脚本分析可视化报告__${start}_${end}.html`);
    await createScriptPerformanceHtmlReport(source, output, `${start} 至 ${end}`);
    console.log(JSON.stringify({ event: 'script_performance_html_report_complete', output }));
    return;
  }
  if (command === 'preflight') {
    const db = openDatabase();
    const server = startControlServer();
    const accounts = loadAccounts();
    console.log(JSON.stringify({
      stage: 'preflight',
      baseUrlConfigured: Boolean(config.baseUrl),
      accountsConfigured: accounts.length,
      accountUrlsConfigured: loadAccountUrlRegistry().length,
      maxAccounts: config.maxAccounts,
      maxMaterialsPerAccount: config.maxMaterialsPerAccount,
      controlUrl: 'http://127.0.0.1:4173',
      dateExample: parseConfirmedDateRange('2026-01-01', '2026-01-07'),
    }));
    db.close();
    server.close();
    return;
  }
  throw new Error(`未知命令: ${command}`);
}

main().catch(error => { console.error(JSON.stringify({ error: String(error) })); process.exitCode = 1; });
