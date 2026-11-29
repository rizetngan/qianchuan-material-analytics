import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { config } from '../config.js';
import type { FilterType, ScriptResult } from '../types.js';
import { assertMaterialAnalysisPage, enterAccountFromEngine, navigateToMaterialAnalysis, openTargetAccountTab, readScript, recordLegacyWorkspaceIfPresent, selectFilter, setDateRange, waitForFilterData } from './qianchuan-driver.js';
import { loginWithStoredCredentials } from './login.js';
import { isCoveredScriptResult, materialId, prioritizeUnattemptedMaterialIds } from '../script-results.js';

function isPageLevelFailure(error: unknown): boolean {
  const message = String(error);
  return message.includes('page_unavailable:') ||
    message.includes('Target page, context or browser has been closed') ||
    message.includes('Page closed');
}

function isFirstFrameCaptureFailure(result: ScriptResult): boolean {
  return result.status === 'failed' && (result.failureType ?? '').startsWith('video_first_frame_failed:');
}

async function rawMaterialIds(rawPath: string): Promise<string[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(rawPath);
  const sheet = workbook.worksheets[0];
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => headers.set(String(cell.value ?? '').trim(), column));
  const idColumn = headers.get('素材ID');
  if (!idColumn) throw new Error('原始表缺少素材ID列');
  const ids = new Set<string>();
  for (let row = 2; row <= sheet.rowCount; row += 1) {
    const id = String(sheet.getRow(row).getCell(idColumn).value ?? '').trim();
    if (/^\d{6,}$/.test(id)) ids.add(id);
  }
  return [...ids];
}

export function dateRangeFromRawPath(rawPath: string): [string, string] | null {
  const dates = rawPath.match(/20\d{2}-\d{2}-\d{2}/g) ?? [];
  return dates.length >= 2 ? [dates[0]!, dates[1]!] : null;
}

async function submitMaterialSearch(search: ReturnType<Page['getByRole']>): Promise<void> {
  const panel = search.locator('xpath=ancestor::*[contains(@class, "search-panel")]').first();
  const searchButton = panel.locator('.icon-btn:has(iconpark-icon[name="oc-icon-search"])').first();
  if (await searchButton.count() === 1 && await searchButton.isVisible().catch(() => false)) {
    await searchButton.click();
    return;
  }
  const clicked = await search.evaluate((input) => {
    let root: HTMLElement | null = input.parentElement;
    for (let level = 0; root && level < 5; level += 1, root = root.parentElement) {
      const candidates = [...root.querySelectorAll<HTMLElement>('button, [role="button"]')]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
        })
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const inputRect = input.getBoundingClientRect();
      const button = candidates.find((element) => element.getBoundingClientRect().left >= inputRect.right - 8);
      if (button) {
        button.click();
        return true;
      }
    }
    return false;
  }).catch(() => false);
  if (!clicked) await search.press('Enter');
}

interface StoredLoginInput {
  usernameCredentialKey: string;
  passwordCredentialKey: string;
  acceptTerms: boolean;
}

async function waitForManualPage(page: Page, targetUrl: string, storedLogin?: StoredLoginInput): Promise<Page> {
  try {
    await navigateToMaterialAnalysis(page, page.url(), targetUrl);
    await assertMaterialAnalysisPage(page);
    return page;
  } catch {
    if (storedLogin && await loginWithStoredCredentials({ page, ...storedLogin })) {
      await recordLegacyWorkspaceIfPresent(page);
      const targetPage = await openTargetAccountTab(page, targetUrl);
      await navigateToMaterialAnalysis(targetPage, targetPage.url(), targetUrl);
      await assertMaterialAnalysisPage(targetPage);
      return targetPage;
    }
    console.log('请在有头浏览器中完成登录/验证码/扫码，并进入巨量千川素材分析页；完成后按 Enter。');
    process.stdin.setEncoding('utf8');
    await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await assertMaterialAnalysisPage(page);
    return page;
  }
}

export async function collectScripts(rawPath: string, accountAlias: string, url: string, filter: FilterType = '推商品', entryUrl = url, limit?: number, engineAccountName?: string, profileAlias?: string, storedLogin?: StoredLoginInput, resultPath?: string, sharedContext?: BrowserContext, waitForLogin = false, evidenceAccountId = accountAlias): Promise<string> {
  const allIds = await rawMaterialIds(rawPath);
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const output = resultPath ?? join(config.dataDir, 'state', 'script-results', `${accountAlias}__${filter}__${runId}.jsonl`);
  await mkdir(join(config.dataDir, 'state', 'script-results'), { recursive: true });
  const completed = new Set<string>();
  const attempted = new Set<string>();
  if (existsSync(output)) {
    for (const line of (await readFile(output, 'utf8')).split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line) as ScriptResult;
        const id = materialId(item.materialId);
        if (id) attempted.add(id);
        if (id && isCoveredScriptResult(item)) completed.add(id);
      } catch {
        // Preserve earlier records when a process left a partial trailing line.
      }
    }
  }
  const selected = limit && limit > 0 ? allIds.slice(0, limit) : allIds;
  const ids = prioritizeUnattemptedMaterialIds(selected, completed, attempted);
  if (ids.length === 0) {
    if (!existsSync(output)) await writeFile(output, '', 'utf8');
    console.log(JSON.stringify({
      event: 'script_collection_skipped',
      accountAlias,
      filter,
      reason: 'platform_no_material_data',
      action: 'skip_script',
    }));
    return output;
  }
  // Reuse the recorder profile so its approved login cookies are available.
  // Each account still starts in a fresh direct-URL tab.
  const profileName = profileAlias ?? 'recorder';
  const profile = join(config.dataDir, 'state', 'profiles', profileName);
  const ownsContext = !sharedContext;
  const context = sharedContext ?? await chromium.launchPersistentContext(profile, { headless: config.headless, acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  // Start each collection in a fresh tab; persistent context state still
  // supplies the approved cookies without inheriting a prior account page.
  let page = await context.newPage();
  try {
    await page.goto(entryUrl, { waitUntil: 'domcontentloaded' });
    if (waitForLogin) {
      console.log('请在当前采集器浏览器中完成登录/验证码/扫码，进入千川页面后回到当前采集窗口按 Enter。');
      process.stdin.setEncoding('utf8');
      await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
    }
    if (engineAccountName) page = await enterAccountFromEngine(page, engineAccountName, url);
    else page = await waitForManualPage(page, url, storedLogin);
    const dateRange = dateRangeFromRawPath(rawPath);
    if (!dateRange) throw new Error(`无法从原始表路径识别日期范围: ${rawPath}`);
    await setDateRange(page, dateRange[0], dateRange[1]);
    await selectFilter(page, filter);
    await waitForFilterData(page);
    const search = page.getByRole('textbox', { name: '输入素材名称或ID' });
    if (await search.count() !== 1) throw new Error('未找到素材 ID 搜索框');
    for (let index = 0; index < ids.length; index += 1) {
    const materialId = ids[index];
    let result: ScriptResult = { materialId, script: null, contentFormula: null, status: 'failed', action: 'retry' };
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        // @workflow-action PW-09
        await search.click();
        await search.press('Control+A');
        await page.keyboard.insertText(materialId);
        await submitMaterialSearch(search);
        result = await readScript(page, materialId, evidenceAccountId);
      } catch (error) {
        if (isPageLevelFailure(error)) throw error;
        result = { materialId, script: null, contentFormula: null, status: 'failed', action: 'retry', failureType: String(error) };
      } finally {
        await search.fill('').catch(() => undefined);
      }
      if (result.status !== 'failed') break;
      if (isFirstFrameCaptureFailure(result)) break;
      if (attempt < 3) await page.waitForTimeout(500);
    }
    if (result.status === 'failed' && !isFirstFrameCaptureFailure(result)) result = { ...result, action: 'manual' };
    const completedCount = selected.length - ids.length + index + 1;
    await appendFile(output, `${JSON.stringify({ accountId: evidenceAccountId, accountAlias, filter, ...result, index: completedCount, total: selected.length, updatedAt: new Date().toISOString() })}\n`, 'utf8');
    console.log(JSON.stringify({ event: 'script_progress', accountAlias, filter, materialId, index: completedCount, total: selected.length, status: result.status }));
    }
    return output;
  } finally {
    await page.close().catch(() => undefined);
    if (ownsContext) await context.close();
  }
}
