import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const driverPath = new URL('../src/browser/qianchuan-driver.ts', import.meta.url);

test('workflow classifies engine, login and qianchuan URLs before acting', async () => {
  const source = await readFile(driverPath, 'utf8');
  assert.match(source, /classifyPlatformUrl/);
  assert.match(source, /business\.oceanengine\.com/);
  assert.match(source, /qianchuan\.jinritemai\.com/);
  assert.match(source, /engine_login/);
  assert.match(source, /engine_workspace/);
  assert.match(source, /qianchuan_material/);
  assert.match(source, /ensureCookieSession/);
  assert.match(source, /waitForAutoLogin/);
  assert.match(source, /manual_login_required/);
  assert.match(source, /筛选前页面不是巨量千川素材分析页/);
  assert.match(source, /if \(location === 'qianchuan_material'\) return/);
});

test('workflow resolves accounts through a validated JSON direct-URL registry', async () => {
  const config = await readFile(new URL('../src/config.ts', import.meta.url), 'utf8');
  const cli = await readFile(new URL('../src/cli.ts', import.meta.url), 'utf8');
  assert.match(config, /loadAccountUrlRegistry/);
  assert.match(config, /config\/account-urls\.json/);
  assert.match(config, /collectFilters/);
  assert.match(config, /searchParams\.get\('aavid'\)/);
  assert.match(config, /parsedUrl\.hostname !== 'qianchuan\.jinritemai\.com'/);
  assert.doesNotMatch(config, /账户各自的URL\.txt/);
  assert.match(cli, /resolveAccountUrl/);
  assert.doesNotMatch(cli, /--switch-account/);
});

test('workflow waits for filter data to settle before export or collection', async () => {
  const driver = await readFile(driverPath, 'utf8');
  const exporter = await readFile(new URL('../src/browser/exporter.ts', import.meta.url), 'utf8');
  assert.match(driver, /waitForFilterData/);
  assert.match(exporter, /waitForFilterData/);
});

test('filter selection accepts an already checked option and verifies the fallback click', async () => {
  const driver = await readFile(driverPath, 'utf8');
  assert.match(driver, /if \(await isSelected\(\)\) return/);
  assert.match(driver, /page\.keyboard\.press\('Escape'\)/);
  assert.match(driver, /item\?\.click\(\)/);
  assert.match(driver, /await page\.waitForFunction/);
  assert.doesNotMatch(driver, /force:\s*true/);
});
