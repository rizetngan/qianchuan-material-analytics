import { mkdir } from 'node:fs/promises';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { config } from '../config.js';
import type { FilterType } from '../types.js';
import { assertMaterialAnalysisPage, exportMaterials, navigateToMaterialAnalysis, openTargetAccountTab, readDateRange, recordLegacyWorkspaceIfPresent, selectFilter, setDateRange, waitForFilterData } from './qianchuan-driver.js';
import { workbookPath } from '../storage/naming.js';
import { loginWithStoredCredentials } from './login.js';

function accountIdFromPage(page: Page): string {
  return new URL(page.url()).searchParams.get('aavid') ?? 'unknown-account';
}

interface StoredLoginInput {
  usernameCredentialKey: string;
  passwordCredentialKey: string;
  acceptTerms: boolean;
}

async function waitForMaterialPage(page: Page, targetUrl: string, storedLogin?: StoredLoginInput): Promise<Page> {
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
    console.log('请在有头浏览器中完成登录、验证码或扫码，并进入素材分析页后按 Enter。');
    process.stdin.setEncoding('utf8');
    await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
    await navigateToMaterialAnalysis(page, page.url(), targetUrl);
    await assertMaterialAnalysisPage(page);
    return page;
  }
}

export async function exportRawWorkbook(input: {
  accountAlias: string;
  targetUrl: string;
  entryUrl: string;
  filter: FilterType;
  start: string;
  end: string;
  profileAlias?: string;
  storedLogin?: StoredLoginInput;
  context?: BrowserContext;
  waitForLogin?: boolean;
}): Promise<string> {
  // Reuse the recorder profile so its approved login cookies are available.
  // Each account still starts in a fresh direct-URL tab.
  const profile = input.profileAlias ?? 'recorder';
  const ownsContext = !input.context;
  const context = input.context ?? await chromium.launchPersistentContext(`${config.dataDir}/state/profiles/${profile}`, {
    headless: false, acceptDownloads: true, viewport: { width: 1440, height: 900 },
  });
  // A direct account URL must not reuse a stale account tab. Open it in a
  // fresh tab while retaining the persistent context's login cookies.
  let page = await context.newPage();
  try {
    await page.goto(input.entryUrl, { waitUntil: 'domcontentloaded' });
    if (input.waitForLogin) {
      console.log('请在当前采集器浏览器中完成登录/验证码/扫码，进入千川页面后回到当前采集窗口按 Enter。');
      process.stdin.setEncoding('utf8');
      await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
    }
    page = await waitForMaterialPage(page, input.targetUrl, input.storedLogin);
    await setDateRange(page, input.start, input.end);
    await selectFilter(page, input.filter);
    await waitForFilterData(page);
    const actual = await readDateRange(page);
    if (actual.start !== input.start || actual.end !== input.end) {
      throw new Error(`统计周期不匹配: 页面 ${actual.start}~${actual.end}，任务 ${input.start}~${input.end}`);
    }
    const accountId = accountIdFromPage(page);
    const output = workbookPath(config.dataDir, {
      stage: 'raw', accountId, accountAlias: input.accountAlias,
      start: input.start, end: input.end, filter: input.filter,
    });
    await mkdir(`${config.dataDir}/raw/${accountId}`, { recursive: true });
    const download = await exportMaterials(page);
    await download.saveAs(output);
    console.log(JSON.stringify({ event: 'raw_export_complete', accountId, accountAlias: input.accountAlias, filter: input.filter, output }));
    return output;
  } finally {
    await page.close().catch(() => undefined);
    if (ownsContext) await context.close();
  }
}
