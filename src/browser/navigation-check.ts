import { join } from 'node:path';
import { chromium } from 'playwright';
import { config } from '../config.js';
import type { FilterType } from '../types.js';
import { assertMaterialAnalysisPage, navigateToMaterialAnalysis, selectFilter } from './qianchuan-driver.js';

export async function checkNavigation(entryUrl: string, targetUrl: string, accountAlias: string, filter: FilterType): Promise<void> {
  const profile = join(config.dataDir, 'state', 'profiles', `${accountAlias}-collector`);
  const context = await chromium.launchPersistentContext(profile, { headless: false, acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page = context.pages()[0] ?? await context.newPage();
  try {
    await navigateToMaterialAnalysis(page, entryUrl, targetUrl);
  } catch {
    console.log('导航遇到登录/验证码/扫码或权限页面，请在有头浏览器中处理后按 Enter。');
    process.stdin.setEncoding('utf8');
    await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
    await navigateToMaterialAnalysis(page, entryUrl, targetUrl);
  }
  await assertMaterialAnalysisPage(page);
  await selectFilter(page, filter);
  console.log(JSON.stringify({ event: 'navigation_check_passed', url: page.url().split('?')[0], filter, directAccountUrl: true }));
  await context.close();
}
