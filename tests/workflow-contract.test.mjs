import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const driverPath = new URL('../src/browser/qianchuan-driver.ts', import.meta.url);
const collectorPath = new URL('../src/browser/collector.ts', import.meta.url);
const controllerPath = new URL('../src/workflow/controller.ts', import.meta.url);

test('workflow starts each account in a new direct-url tab', async () => {
  const [driver, collector] = await Promise.all([readFile(driverPath, 'utf8'), readFile(collectorPath, 'utf8')]);
  assert.match(driver, /navigateToMaterialAnalysis/);
  assert.match(driver, /page\.goto\(targetUrl/);
  assert.match(collector, /context\.newPage\(\)/);
  assert.match(collector, /limit/);
  assert.doesNotMatch(driver, /navigator\.clipboard/);
  assert.doesNotMatch(collector, /clipboard-(read|write)|clip\.exe|Control\+V|node:child_process/);
  assert.match(collector, /page\.keyboard\.insertText\(materialId\)/);
  assert.match(collector, /await submitMaterialSearch\(search\)/);
  assert.match(driver, /dom_fallback/);
  assert.match(driver, /LOADING_TIMEOUT_MS = 3_000/);
});

test('workflow distinguishes an empty platform export from a script collection error', async () => {
  const collector = await readFile(collectorPath, 'utf8');
  assert.match(collector, /platform_no_material_data/);
  assert.match(collector, /skip_script/);
  assert.match(collector, /export function dateRangeFromRawPath/);
  assert.match(collector, /const dateRange = dateRangeFromRawPath\(rawPath\)/);
  assert.match(collector, /await setDateRange\(page, dateRange\[0\], dateRange\[1\]\)/);
  assert.ok(collector.indexOf('await setDateRange(page, dateRange[0], dateRange[1])') < collector.indexOf('await selectFilter(page, filter)'));
  assert.ok(collector.indexOf('await selectFilter(page, filter)') < collector.indexOf("getByRole('textbox', { name: '输入素材名称或ID' })"));
  const driver = await readFile(driverPath, 'utf8');
  assert.match(driver, /await row\.waitFor\(\{ state: 'visible', timeout: LOADING_TIMEOUT_MS \}\)/);
});

test('collector prioritizes never-attempted gaps and only stops on page-level failures', async () => {
  const collector = await readFile(collectorPath, 'utf8');
  assert.match(collector, /prioritizeUnattemptedMaterialIds/);
  assert.match(collector, /isPageLevelFailure/);
  assert.doesNotMatch(collector, /consecutiveFailures/);
});

test('content drawer close is confirmed before the next material search', async () => {
  const driver = await readFile(driverPath, 'utf8');
  assert.match(driver, /drawerMarker\.waitFor\(\{ state: 'hidden'/);
  assert.match(driver, /page_unavailable:content_drawer_did_not_close/);
});

test('run-analysis chains export, collection, merge and final summary', async () => {
  const [controller, collector] = await Promise.all([
    readFile(controllerPath, 'utf8'),
    readFile(collectorPath, 'utf8'),
  ]);
  assert.match(controller, /exportRawWorkbook/);
  assert.match(controller, /collectScripts/);
  assert.match(controller, /mergeScriptResults/);
  assert.match(controller, /createFinalSummary/);
  assert.match(controller, /createScriptPerformanceReport/);
  assert.match(controller, /createScriptPerformanceHtmlReport/);
  assert.match(controller, /annotateEnhancedWorkbook/);
  assert.match(controller, /analysis_complete/);
  assert.match(controller, /status: 'partial'/);
  assert.match(controller, /waitForLogin/);
  assert.match(controller, /loadAccounts/);
  assert.match(controller, /accountConfigByAlias/);
  assert.match(controller, /storedLogin/);
  assert.match(collector, /waitForLogin/);
  assert.match(controller, /replaceClosedBrowserContext/);
  assert.match(controller, /browser_context_recovered/);
  assert.match(controller, /continue;/);
  const enhancedReuse = controller.indexOf("existsSync(enhancedPath) && missing.length === 0");
  const missing = controller.indexOf('const missing = missingMaterialIds(rawIds, current);');
  assert.ok(missing >= 0);
  assert.ok(enhancedReuse > missing);
  assert.match(controller.slice(enhancedReuse), /unit_reused[\s\S]{0,240}break;/);
});

test('a closed browser context is replaced before the current unit continues', async () => {
  const { replaceClosedBrowserContext } = await import('../src/workflow/controller.ts');
  let closed = 0;
  let launched = 0;
  const replacement = { close: async () => undefined, name: 'replacement' };
  const actual = await replaceClosedBrowserContext(
    new Error('Target page, context or browser has been closed'),
    { close: async () => { closed += 1; }, name: 'dead' },
    async () => { launched += 1; return replacement; },
  );
  assert.equal(closed, 1);
  assert.equal(launched, 1);
  assert.equal(actual, replacement);
  await assert.rejects(
    replaceClosedBrowserContext(new Error('login_required'), replacement, async () => replacement),
    /login_required/,
  );
});

test('content analysis is catalog-driven and keeps uncertain matches reviewable', async () => {
  const [analysis, summary, report] = await Promise.all([
    readFile(new URL('../src/content/analysis.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/excel/summary.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/report/script-performance.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(analysis, /loadProductCatalog/);
  assert.match(analysis, /scriptMatch/);
  assert.match(analysis, /titleMatch/);
  assert.match(analysis, /pending_review/);
  assert.match(analysis, /素材名冲突已记录/);
  assert.doesNotMatch(analysis, /accountFallback|materialOverride|hardcodedProductCatalog/i);
  assert.match(summary, /脚本产品明细/);
  assert.match(summary, /文案结构明细/);
  assert.match(report, /period =/);
  assert.doesNotMatch(report, /20\d{2}-\d{2}-\d{2} 至 20\d{2}-\d{2}-\d{2}/);
});
