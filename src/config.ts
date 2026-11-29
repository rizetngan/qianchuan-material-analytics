import 'dotenv/config';
import process from 'node:process';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import type { AccountConfig, FilterType } from './types.js';

export interface AccountUrlEntry {
  alias: string;
  accountId: string;
  url: string;
  collectFilters: FilterType[];
}

function intEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const config = {
  baseUrl: process.env.QIANCHUAN_BASE_URL ?? '',
  headless: process.env.QIANCHUAN_HEADLESS === 'true',
  dataDir: resolve(process.env.QIANCHUAN_DATA_DIR ?? './data'),
  refreshDays: intEnv('QIANCHUAN_REFRESH_DAYS', 7),
  maxAccounts: intEnv('QIANCHUAN_MAX_ACCOUNTS', 10),
  maxMaterialsPerAccount: intEnv('QIANCHUAN_MAX_MATERIALS_PER_ACCOUNT', 10_000),
  accountUrlRegistryFile: resolve(process.env.QIANCHUAN_ACCOUNT_URLS_FILE ?? './config/account-urls.json'),
};

function isFilterType(value: unknown): value is FilterType {
  return value === '推直播' || value === '推商品';
}

export function loadAccountUrlRegistry(): AccountUrlEntry[] {
  if (!existsSync(config.accountUrlRegistryFile)) return [];
  const parsed: unknown = JSON.parse(readFileSync(config.accountUrlRegistryFile, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('账户 URL 配置必须是数组');

  return parsed.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`账户 URL 配置第 ${index + 1} 项无效`);
    const entry = item as Record<string, unknown>;
    const alias = typeof entry.alias === 'string' ? entry.alias.trim() : '';
    const accountId = typeof entry.accountId === 'string' ? entry.accountId.trim() : '';
    const url = typeof entry.url === 'string' ? entry.url.trim() : '';
    const filters = Array.isArray(entry.collectFilters) ? entry.collectFilters : [];

    if (!alias || !accountId || !url) throw new Error(`账户 URL 配置第 ${index + 1} 项缺少 alias/accountId/url`);
    if (filters.length === 0 || !filters.every(isFilterType)) {
      throw new Error(`账户 URL 配置第 ${index + 1} 项 collectFilters 必须包含“推商品”或“推直播”`);
    }

    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'qianchuan.jinritemai.com') {
      throw new Error(`账户 URL 必须是 HTTPS 巨量千川素材分析页: ${alias}`);
    }
    if (!parsedUrl.pathname.includes('/dataV2/roi2-material-analysis')) {
      throw new Error(`账户 URL 不是素材分析页: ${alias}`);
    }
    if (parsedUrl.searchParams.get('aavid') !== accountId) {
      throw new Error(`账户 URL 与 accountId 不一致: ${alias}`);
    }

    return { alias, accountId, url, collectFilters: [...new Set(filters)] };
  });
}

export function resolveAccountUrl(reference: string): AccountUrlEntry {
  const entry = loadAccountUrlRegistry().find(item => item.alias === reference || item.accountId === reference);
  if (!entry) throw new Error(`账户 URL 清单中未找到账户: ${reference}`);
  return entry;
}

export function loadAccounts(): AccountConfig[] {
  const file = resolve(process.env.QIANCHUAN_ACCOUNTS_FILE ?? './config/accounts.json');
  if (existsSync(file)) {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('账户配置文件必须是数组');
    return parsed as AccountConfig[];
  }
  const raw = process.env.QIANCHUAN_ACCOUNTS_JSON;
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('QIANCHUAN_ACCOUNTS_JSON must be an array');
  return parsed as AccountConfig[];
}
