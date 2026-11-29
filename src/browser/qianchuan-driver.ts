import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, Locator, Download } from 'playwright';
import { config } from '../config.js';
import type { DateRange, FilterType, ScriptResult } from '../types.js';
import { captureVideoFirstFrame, videoFirstFrameExtractionVersion } from './video-first-frame.js';

export interface MaterialRow {
  materialId: string;
  name: string;
  rowText: string;
}

const MATERIAL_URL = 'qianchuan.jinritemai.com/dataV2/roi2-material-analysis';
const LOADING_TIMEOUT_MS = 3_000;

export type PlatformLocation = 'engine_login' | 'engine_workspace' | 'qianchuan_material' | 'qianchuan_other' | 'unknown';

// @workflow-action PW-01
export function classifyPlatformUrl(value: string): PlatformLocation {
  const url = new URL(value);
  if (url.hostname === 'business.oceanengine.com') {
    return url.pathname.includes('/login') ? 'engine_login' : 'engine_workspace';
  }
  if (url.hostname === 'qianchuan.jinritemai.com') {
    return url.pathname.includes('/dataV2/roi2-material-analysis') ? 'qianchuan_material' : 'qianchuan_other';
  }
  return 'unknown';
}

// @workflow-action PW-03
export async function openTargetAccountTab(page: Page, targetUrl: string): Promise<Page> {
  const targetPage = await page.context().newPage();
  await targetPage.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  return targetPage;
}

export async function recordLegacyWorkspaceIfPresent(page: Page): Promise<void> {
  if (classifyPlatformUrl(page.url()) !== 'engine_workspace') return;
  const legacy = page.getByRole('button', { name: '返回旧版' }).or(page.getByText('返回旧版', { exact: true })).first();
  if (!await legacy.isVisible().catch(() => false)) return;
  const evidence = join(config.dataDir, 'evidence', 'legacy-navigation');
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  await mkdir(evidence, { recursive: true });
  await page.context().tracing.start({ screenshots: true, snapshots: true, sources: true }).catch(() => undefined);
  await page.evaluate(() => {
    const key = '__qianchuanLegacyNavigationActions';
    const windowWithActions = window as unknown as { [key: string]: unknown[] };
    windowWithActions[key] = [];
    document.addEventListener('click', (event) => {
      const element = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('button, a, [role="button"], [role="tab"], [role="menuitem"]') : null;
      if (!element) return;
      const actions = windowWithActions[key];
      actions.push({
        at: new Date().toISOString(),
        text: element.innerText.trim().slice(0, 120),
        role: element.getAttribute('role'),
        tag: element.tagName,
        href: element instanceof HTMLAnchorElement ? element.href : undefined,
      });
    }, true);
  });
  console.log(JSON.stringify({ event: 'legacy_navigation_recording_started', action: '请在浏览器中完成一次进入素材分析页的操作，完成后回终端按 Enter' }));
  process.stdin.setEncoding('utf8');
  await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
  const actions = await page.evaluate(() => (window as Window & { __qianchuanLegacyNavigationActions?: unknown[] }).__qianchuanLegacyNavigationActions ?? []);
  await writeFile(join(evidence, `${runId}.actions.json`), JSON.stringify({ startedAt: runId, finalUrl: page.url(), actions }, null, 2), 'utf8');
  await page.context().tracing.stop({ path: join(evidence, `${runId}.trace.zip`) }).catch(() => undefined);
  console.log(JSON.stringify({ event: 'legacy_navigation_recording_saved', actionCount: actions.length, finalUrl: page.url().split('?')[0] }));
}

export async function waitForAutoLogin(page: Page, timeoutMs = LOADING_TIMEOUT_MS): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const location = classifyPlatformUrl(page.url());
    if (location === 'engine_workspace' || location === 'qianchuan_material' || location === 'qianchuan_other') {
      return true;
    }
    await page.waitForTimeout(500);
  }
  return false;
}

// @workflow-action PW-02
export async function ensureCookieSession(page: Page, targetUrl: string): Promise<boolean> {
  if (classifyPlatformUrl(page.url()) !== 'engine_login') return true;
  // A persistent context automatically attaches any surviving login cookies.
  // Let an automatic redirect settle, then try the authorized target once.
  if (await waitForAutoLogin(page)) return true;
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  const restored = await waitForAutoLogin(page);
  if (!restored) {
    await page.screenshot({ path: 'data/evidence/login-check-failed.png' }).catch(() => undefined);
    console.log(JSON.stringify({ event: 'manual_login_required', reason: 'cookie_session_unavailable' }));
  }
  return restored;
}

// @workflow-action PW-04
export async function navigateToMaterialAnalysis(page: Page, entryUrl: string, targetUrl: string): Promise<void> {
  await page.goto(entryUrl, { waitUntil: 'domcontentloaded' });
  let location = classifyPlatformUrl(page.url());
  if (location === 'engine_login') {
    if (!await ensureCookieSession(page, targetUrl)) throw new Error('当前为巨量引擎登录页，Cookie 登录失败，需要人工登录后再继续');
    location = classifyPlatformUrl(page.url());
  }
  if (location === 'engine_workspace') location = classifyPlatformUrl(page.url());
  if (location === 'qianchuan_material') return;
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await assertMaterialAnalysisPage(page);
}

export async function enterAccountFromEngine(
  page: Page,
  accountName: string,
  targetUrl: string,
): Promise<Page> {
  const popup = page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
  const account = page.getByText(accountName, { exact: true });
  if (await account.count()) await account.click();
  const accountPage = await popup;
  if (accountPage) {
    await accountPage.waitForLoadState('domcontentloaded');
    await navigateToMaterialAnalysis(accountPage, accountPage.url(), targetUrl);
    return accountPage;
  }
  // The engine can omit an account card for an otherwise authorized account.
  // Reuse the current context's cookies in a fresh tab and enter its direct URL.
  const directPage = await page.context().newPage();
  await directPage.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await assertMaterialAnalysisPage(directPage);
  return directPage;
}

function idFromText(text: string): string | null {
  const match = text.match(/ID[:：]\s*(\d{6,})/);
  return match?.[1] ?? null;
}

export function materialRowLocator(page: Page, materialId: string): Locator {
  return page.getByRole('row', { name: new RegExp(`ID[:：]\\s*${materialId}`) });
}

export async function assertMaterialAnalysisPage(page: Page): Promise<void> {
  const url = new URL(page.url());
  if (url.hostname !== 'qianchuan.jinritemai.com' || !url.pathname.includes('/dataV2/roi2-material-analysis')) {
    throw new Error(`当前不是巨量千川素材分析页: ${page.url()}`);
  }
  await page.getByText('素材分析', { exact: true }).waitFor({ state: 'visible', timeout: LOADING_TIMEOUT_MS });
  await page.getByText('视频素材', { exact: true }).waitFor({ state: 'visible', timeout: LOADING_TIMEOUT_MS });
  await page.waitForFunction(() => {
    const text = document.body.innerText;
    const search = document.querySelector('input[placeholder*="素材名称"], input[placeholder*="素材ID"]');
    return text.includes('素材分析') && text.includes('视频列表') && text.includes('推商品') &&
      Boolean(search) && !text.includes('加载中');
  }, undefined, { timeout: LOADING_TIMEOUT_MS });
  await page.waitForTimeout(1_000);
  await page.waitForFunction(() => !document.body.innerText.includes('加载中'), undefined, { timeout: LOADING_TIMEOUT_MS });
}

export async function readDateRange(page: Page): Promise<DateRange> {
  const starts = page.getByRole('textbox', { name: '开始日期' });
  const ends = page.getByRole('textbox', { name: '结束日期' });
  if (await starts.count() < 1 || await ends.count() < 1) throw new Error('未找到统计周期输入框');
  return { start: await starts.first().inputValue(), end: await ends.first().inputValue(), timezone: 'Asia/Shanghai' };
}

// @workflow-action PW-05
export async function setDateRange(page: Page, start: string, end: string): Promise<void> {
  const starts = page.getByRole('textbox', { name: '开始日期' }).first();
  const ends = page.getByRole('textbox', { name: '结束日期' }).first();
  if (await starts.count() < 1 || await ends.count() < 1) throw new Error('未找到统计周期输入框');

  // 只读日期框无法通过注入 value 改变组件查询状态（已知根因）。必须打开
  // 日历弹层、点击真实日期单元格提交。单元格带稳定 title="YYYY-MM-DD"。
  const parseYm = (iso: string): { y: number; m: number } => {
    const m = iso.match(/^(\d{4})-(\d{2})-\d{2}$/);
    if (!m) throw new Error(`日期格式应为 YYYY-MM-DD: ${iso}`);
    return { y: Number(m[1]), m: Number(m[2]) };
  };
  const readPanelYm = async (): Promise<{ y: number; m: number } | null> => {
    const label = page.locator('.ovui-date__header-label').first();
    if (await label.count() < 1) return null;
    const txt = (await label.innerText()).replace(/\s+/g, '');
    const mm = txt.match(/(\d{4})年(\d{1,2})月/);
    return mm ? { y: Number(mm[1]), m: Number(mm[2]) } : null;
  };
  const pickDate = async (iso: string) => {
    const target = parseYm(iso);
    for (let i = 0; i < 24; i += 1) {
      const panel = await readPanelYm();
      if (panel && panel.y === target.y && panel.m === target.m) break;
      const isLater = panel ? target.y > panel.y || (target.y === panel.y && target.m > panel.m) : false;
      const nav = isLater
        ? page.locator('.ovui-date__header-next-month').first()
        : page.locator('.ovui-date__header-prev-month').first();
      if (await nav.count() < 1 || !(await nav.isVisible().catch(() => false))) {
        throw new Error(`日历无法导航到目标月份 ${iso}（当前面板 ${JSON.stringify(panel)}）`);
      }
      await nav.click();
      await page.waitForTimeout(250);
    }
    const cell = page.locator(`td.ovui-date__cell[title="${iso}"]`).first();
    await cell.waitFor({ state: 'visible', timeout: 5000 });
    // 偶发浮层（如页面右侧 qc-pro-data-report-fe-app 的 single-image）会拦截指针
    // 事件，导致 playwright 真实点击超时；但日历选中逻辑由 DOM click handler 驱动，
    // 故先尝试真实点击，失败回退到直接派发 el.click() 绕过遮挡。
    try {
      await cell.click({ timeout: 4000 });
    } catch {
      await cell.evaluate((el: HTMLElement) => el.click());
    }
    await page.waitForTimeout(200);
  };

  await starts.click();
  await page.waitForSelector('.ovui-date__header', { timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(300);
  await pickDate(start);
  await page.waitForTimeout(300);
  await pickDate(end);
  // Esc 仅收起弹层、不取消已选（已验证）
  await page.keyboard.press('Escape').catch(() => undefined);
  // 等待查询真正生效（替代固定等待）
  await page.waitForResponse(r => r.url().includes('/ad/api/data/v1/common/statQuery'), { timeout: 10_000 }).catch(() => undefined);
  await waitForFilterData(page).catch(() => undefined);

  const actual = await readDateRange(page);
  if (actual.start !== start || actual.end !== end) {
    throw new Error(`日期设置未生效: 页面 ${actual.start}~${actual.end}，任务 ${start}~${end}`);
  }
}

// @workflow-action PW-06
export async function selectFilter(page: Page, filter: FilterType): Promise<void> {
  if (classifyPlatformUrl(page.url()) !== 'qianchuan_material') {
    throw new Error(`筛选前页面不是巨量千川素材分析页: ${page.url()}`);
  }
  const isSelected = () => page.evaluate((label) => {
    const labels = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter(node => String(node.innerText ?? '').trim() === label);
    return labels.some((labelNode) => {
      const item = labelNode.closest<HTMLElement>('[role="radio"], .ovui-radio-item') ?? labelNode.parentElement;
      return item?.getAttribute('aria-checked') === 'true' || item?.classList.contains('ovui-radio-item--checked') ||
        Boolean(item?.querySelector('input:checked'));
    });
  }, filter);
  if (await isSelected()) return;

  const loc = page.getByText(filter, { exact: true }).or(page.getByText(new RegExp(`^\\s*${filter}\\s*$`))).first();
  const visible: number[] = [];
  for (let i = 0; i < await loc.count(); i++) if (await loc.nth(i).isVisible().catch(() => false)) visible.push(i);
  if (visible.length >= 1) {
    await page.keyboard.press('Escape').catch(() => undefined);
    await loc.nth(visible[0]).click({ timeout: LOADING_TIMEOUT_MS }).catch(() => undefined);
  }
  if (!await isSelected()) {
    const clicked = await page.evaluate((label) => {
    const nodes = [...document.querySelectorAll<HTMLElement>('button, [role="tab"], [role="button"], div, span')];
    const matches = nodes.filter((node) => {
      const rect = node.getBoundingClientRect();
      const style = window.getComputedStyle(node);
      return String(node.innerText ?? '').trim() === label && rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }).sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height);
      const item = matches[0]?.closest<HTMLElement>('[role="radio"], .ovui-radio-item') ?? matches[0];
      item?.click();
      return Boolean(item);
    }, filter);
    if (!clicked) throw new Error(`未找到筛选入口: ${filter}`);
  }
  await page.waitForFunction((label) => {
    const labels = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter(node => String(node.innerText ?? '').trim() === label);
    return labels.some((labelNode) => {
      const item = labelNode.closest<HTMLElement>('[role="radio"], .ovui-radio-item') ?? labelNode.parentElement;
      return item?.getAttribute('aria-checked') === 'true' || item?.classList.contains('ovui-radio-item--checked') ||
        Boolean(item?.querySelector('input:checked'));
    });
  }, filter, { timeout: LOADING_TIMEOUT_MS });
}

// @workflow-action PW-07
export async function waitForFilterData(page: Page): Promise<void> {
  // Filter changes trigger an asynchronous table refresh. Give the platform
  // a stable window before reading rows or starting an export.
  await page.waitForTimeout(LOADING_TIMEOUT_MS);
  await page.waitForFunction(() => !document.body.innerText.includes('加载中'), undefined, { timeout: LOADING_TIMEOUT_MS });
}

export async function listVisibleMaterials(page: Page): Promise<MaterialRow[]> {
  const rows = page.getByRole('row');
  const count = await rows.count();
  const result: MaterialRow[] = [];
  for (let i = 1; i < count; i += 1) {
    const row = rows.nth(i);
    const text = (await row.innerText()).trim();
    const materialId = idFromText(text);
    if (!materialId) continue;
    result.push({ materialId, name: text.split(/\s+ID[:：]/)[0], rowText: text });
  }
  return result;
}

export async function readTotalRecords(page: Page): Promise<number | null> {
  const body = await page.locator('body').innerText();
  const match = body.match(/共\s*([\d,]+)\s*条记录/);
  return match ? Number(match[1].replace(/,/g, '')) : null;
}

// @workflow-action PW-08
export async function exportMaterials(page: Page): Promise<Download> {
  const button = page.locator('button:has(iconpark-icon[name="oc-icon-download"])');
  if (await button.count() !== 1) throw new Error('素材列表导出按钮数量异常');
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await button.click();
  return download;
}

// @workflow-action PW-12
async function closeContentDialog(page: Page): Promise<void> {
  const drawerMarker = page.getByText('内容分析', { exact: true }).last();
  // The content-analysis drawer has a blue close button at its top-left corner.
  // Prefer the site's close icon; the geometric fallback is only used when the
  // icon has no stable accessible name.
  const candidates = page.locator([
    '[aria-label*="关闭"]', '[title*="关闭"]', '[class*="close" i]',
    'button:has(iconpark-icon[name*="close" i])', 'button:has-text("×")',
  ].join(','));
  const candidateCount = await candidates.count();
  for (let i = candidateCount - 1; i >= 0; i -= 1) {
    const box = await candidates.nth(i).boundingBox().catch(() => null);
    if (box && box.width > 0 && box.height > 0 && box.y < 220 && box.x < 450) {
      await candidates.nth(i).click({ timeout: 3_000 }).catch(() => undefined);
      await drawerMarker.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => undefined);
      if (!await drawerMarker.isVisible().catch(() => false)) return;
      break;
    }
  }
  // Last DOM-driven fallback: the screenshot-confirmed close control is at
  // the drawer's top-left. Find the visible clickable element in that zone.
  const clicked = await page.evaluate(() => {
    const elements = [...document.querySelectorAll<HTMLElement>('body *')];
    const target = elements.reverse().find((element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && rect.top >= 70 && rect.top < 180 && rect.left >= 250 &&
        rect.left < 450 && style.visibility !== 'hidden' && style.display !== 'none' &&
        (style.cursor === 'pointer' || element.tagName === 'BUTTON' || String(element.innerText ?? '').trim() === '×');
    });
    if (!target) return false;
    target.click();
    return true;
  });
  if (!clicked) await page.keyboard.press('Escape').catch(() => undefined);
  await drawerMarker.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => undefined);
  if (await drawerMarker.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape').catch(() => undefined);
    await drawerMarker.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => undefined);
  }
  if (await drawerMarker.isVisible().catch(() => false)) {
    throw new Error('page_unavailable:content_drawer_did_not_close');
  }
}

export async function readScript(page: Page, materialId: string, accountId = 'unknown-account'): Promise<ScriptResult> {
  const row = materialRowLocator(page, materialId);
  await row.waitFor({ state: 'visible', timeout: LOADING_TIMEOUT_MS }).catch(() => undefined);
  if (await row.count() !== 1) return { materialId, script: null, contentFormula: null, status: 'failed', action: 'retry', failureType: 'material_row_not_found' };
  const content = row.getByText('内容', { exact: true });
  if (await content.count() !== 1) return { materialId, script: null, contentFormula: null, status: 'failed', action: 'retry', failureType: 'content_entry_not_found' };
  // @workflow-action PW-10
  await content.click();
  try {
    const analysis = page.getByText('内容分析', { exact: true });
    if (await analysis.count() !== 1) return { materialId, script: null, contentFormula: null, status: 'failed', action: 'retry', failureType: 'content_analysis_tab_not_found' };
    // @workflow-action PW-11
    await analysis.click();
    const noAnalysis = page.getByText('AI暂未识别出内容公式与脚本', { exact: true });
    const scriptBody = page.locator('.oc-report-script-analysis-script-body');
    // 内容分析接口带分页/懒加载：首页可能为空、脚本在后续请求/页才返回，平台会在
    // 首页空时即渲染“AI暂未识别”提示。绝不能一见提示就定性无脚本——必须给足刷新
    // 时间，在整个等待预算内持续轮询脚本正文是否刷出，刷出则视为有脚本；仅在等待
    // 预算耗尽、且“无脚本”提示已稳定出现一段时间、页面不再加载、脚本仍为空时，
    // 才最终判定 platform_no_data（避免把“有脚本但刷新慢/分页未到”误判成无脚本）。
    const SCRIPT_WAIT_BUDGET_MS = 10_000; // 给脚本刷新和提示稳定确认各留出最多 5s
    const NO_DATA_CONFIRM_MS = 5_000;     // “无脚本”提示稳定出现 5s 后定论无脚本
    const startedAt = Date.now();
    let scriptText = '';
    let noAnalysisSince = 0;
    let noAnalysisConfirmed = false;
    while (Date.now() - startedAt < SCRIPT_WAIT_BUDGET_MS) {
      if (await scriptBody.count() === 1) {
        const t = (await scriptBody.innerText()).trim();
        if (t) { scriptText = t; break; }
      }
      const loading = await page.evaluate(() => document.body.innerText.includes('加载中')).catch(() => false);
      if (await noAnalysis.count() === 1) {
        if (noAnalysisSince === 0) noAnalysisSince = Date.now();
        // 提示已稳定出现足够久、且页面不再加载、脚本仍为空 → 确认无脚本，结束等待。
        if (!loading && Date.now() - noAnalysisSince >= NO_DATA_CONFIRM_MS) {
          noAnalysisConfirmed = true;
          break;
        }
      } else {
        noAnalysisSince = 0;
      }
      await page.waitForTimeout(1_000);
    }
    if (!scriptText) {
      if (noAnalysisConfirmed) {
        const firstFrame = await captureVideoFirstFrame(page, accountId, materialId);
        if (firstFrame.technicalFailure) {
          return {
            materialId,
            script: null,
            pureScript: null,
            contentFormula: null,
            status: 'failed',
            action: 'retry',
            failureType: `video_first_frame_failed:${firstFrame.failureType ?? 'unknown'}`,
            extractionVersion: videoFirstFrameExtractionVersion,
          };
        }
        if (!firstFrame.playable) {
          return {
            materialId,
            script: null,
            pureScript: null,
            contentFormula: null,
            status: 'platform_no_data',
            action: 'skip_script',
            failureType: 'ai_script_formula_not_identified',
            extractionVersion: videoFirstFrameExtractionVersion,
          };
        }
        return {
          materialId,
          script: null,
          pureScript: null,
          contentFormula: null,
          status: 'user_skipped',
          action: 'manual',
          pendingUserReview: true,
          firstFrameTimestamp: firstFrame.timestamp,
          firstFrameCaptureMode: firstFrame.captureMode,
          firstFrameWidth: firstFrame.width,
          firstFrameHeight: firstFrame.height,
          videoDurationSeconds: firstFrame.durationSeconds,
          evidencePath: firstFrame.evidencePath,
          extractionVersion: videoFirstFrameExtractionVersion,
          failureType: 'video_first_frame_pending_user',
        };
      }
      return { materialId, script: null, contentFormula: null, status: 'failed', action: 'retry', failureType: 'script_body_not_available' };
    }
    const formulaBody = page.locator('.oc-report-script-analysis-formula-body');
    const formula = await formulaBody.count() ? (await formulaBody.innerText()).replace(/\s+/g, ' ').trim() : '';
    // Never click the platform copy controls: they overwrite the user's
    // system clipboard. Keep all extraction inside the visible DOM instead.
    return {
      materialId,
      script: scriptText,
      scriptSource: 'dom',
      pureScript: scriptText,
      pureScriptSource: 'dom_fallback',
      contentFormula: formula || null,
      contentFormulaSource: 'dom_fallback',
      contentFormulaCopyAvailable: false,
      status: 'success',
      action: 'none',
    };
  } finally {
    await closeContentDialog(page);
  }
}

export const qianchuanMaterialUrl = MATERIAL_URL;
