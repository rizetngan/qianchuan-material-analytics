import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Request } from 'playwright';
import { config } from '../config.js';
import { assertMaterialAnalysisPage, listVisibleMaterials, readDateRange } from './qianchuan-driver.js';

function requestSummary(request: Request, materialIds: string[]) {
  const raw = `${request.url()}\n${request.postData() ?? ''}`;
  const matchedMaterialIds = materialIds.filter(id => raw.includes(id));
  let payloadKeys: string[] = [];
  try {
    let payload: unknown = JSON.parse(request.postData() ?? '{}');
    // The platform sometimes serializes the JSON payload twice.
    if (typeof payload === 'string') payload = JSON.parse(payload);
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      payloadKeys = Object.keys(payload).filter(key => !/(token|cookie|password|secret|sign|auth)/i.test(key));
    }
  } catch {
    // Some platform requests use form data or an empty body; the endpoint and
    // matching material ID are still sufficient for this diagnostic trace.
  }
  const parsed = new URL(request.url());
  return {
    kind: 'request',
    method: request.method(),
    path: parsed.pathname,
    queryKeys: [...parsed.searchParams.keys()].filter(key => !/(token|cookie|sign|auth)/i.test(key)),
    payloadKeys,
    matchedMaterialIds,
    at: new Date().toISOString(),
  };
}

export async function discoverPage(url = config.baseUrl, accountAlias = 'discovery', materialIds: string[] = []): Promise<void> {
  if (!url) throw new Error('缺少 QIANCHUAN_BASE_URL；首次录制需要提供巨量千川页面地址');
  const profile = join(config.dataDir, 'state', 'profiles', accountAlias);
  const evidence = join(config.dataDir, 'evidence', 'discovery');
  await mkdir(evidence, { recursive: true });
  const networkTrace: object[] = [];
  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    acceptDownloads: true,
    viewport: { width: 1440, height: 900 },
  });
  const instrumentedPages = new WeakSet();
  const instrumentPage = (candidate: typeof page) => {
    if (instrumentedPages.has(candidate)) return;
    instrumentedPages.add(candidate);
    candidate.on('request', request => {
      const type = request.resourceType();
      if (type === 'xhr' || type === 'fetch') {
        networkTrace.push({ pageUrl: candidate.url().split('?')[0], ...requestSummary(request, materialIds) });
      }
    });
    candidate.on('response', response => {
      const type = response.request().resourceType();
      if (type === 'xhr' || type === 'fetch') {
        const parsed = new URL(response.url());
        const event = { kind: 'response', status: response.status(), path: parsed.pathname, pageUrl: candidate.url().split('?')[0], at: new Date().toISOString() };
        networkTrace.push(event);
        console.log(JSON.stringify({ event: 'response', ...event }));
      }
    });
  };
  for (const candidate of context.pages()) instrumentPage(candidate);
  context.on('page', instrumentPage);
  const page = await context.newPage();
  instrumentPage(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  try {
    await assertMaterialAnalysisPage(page);
  } catch {
    console.log('需要人工完成登录/验证码/扫码。请在打开的浏览器中进入巨量千川素材分析页，完成后回到终端按 Enter。');
    process.stdin.setEncoding('utf8');
    await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await assertMaterialAnalysisPage(page);
  }
  const dateRange = await readDateRange(page);
  const visibleMaterials = await listVisibleMaterials(page);
  console.log(JSON.stringify({ event: 'page_ready', url: page.url().split('?')[0], dateRange, visibleMaterialCount: visibleMaterials.length, sampleMaterialIds: visibleMaterials.slice(0, 3).map(row => row.materialId) }));
  console.log('页面已确认是巨量千川素材分析页。请手动搜索一条指定素材 ID，并在结果出现后回到终端按 Enter。');
  process.stdin.setEncoding('utf8');
  await new Promise<void>(resolve => process.stdin.once('data', () => resolve()));
  await page.screenshot({ path: join(evidence, 'discovery-final.png'), fullPage: true });
  const tracePath = join(evidence, `manual-search-trace-${Date.now()}.json`);
  await writeFile(tracePath, JSON.stringify({ accountAlias, materialIds, networkTrace }, null, 2), 'utf8');
  console.log(JSON.stringify({ event: 'manual_search_trace_saved', tracePath, events: networkTrace.length }));
  await context.close();
}
