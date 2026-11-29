import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentAnalysis, ContentSegment } from '../types.js';

type Product = { name: string; series: string; aliases: string[] };
type ProductMatch = { item: Product; evidence: string; score: number } | undefined;

function loadProductCatalog(): Product[] {
  const configuredPath = resolve(process.env.QIANCHUAN_PRODUCT_CATALOG_FILE ?? './config/products.json');
  const examplePath = resolve('./config/products.example.json');
  const sourcePath = existsSync(configuredPath) ? configuredPath : examplePath;
  if (!existsSync(sourcePath)) return [];

  const parsed: unknown = JSON.parse(readFileSync(sourcePath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('商品词库必须是数组');

  return parsed.map((value, index) => {
    if (!value || typeof value !== 'object') throw new Error(`商品词库第 ${index + 1} 项无效`);
    const item = value as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const series = typeof item.series === 'string' && item.series.trim() ? item.series.trim() : name;
    const aliases = Array.isArray(item.aliases)
      ? item.aliases.filter((alias): alias is string => typeof alias === 'string').map(alias => alias.trim()).filter(Boolean)
      : [];
    if (!name) throw new Error(`商品词库第 ${index + 1} 项缺少 name`);
    return { name, series, aliases };
  });
}

const products = loadProductCatalog();

function compact(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}

function sentence(value: string, max = 90): string {
  return value.split(/[。！？!?\n]/u).find(Boolean)?.trim().slice(0, max) ?? '';
}

function evidence(value: string, pattern: RegExp): string {
  return sentence(value.match(pattern)?.[0] ?? '');
}

function bestProduct(value: string): ProductMatch {
  const normalized = compact(value);
  if (!normalized) return undefined;

  const matches = products.map(item => {
    const matched = [item.name, ...item.aliases].filter(alias => compact(alias) && normalized.includes(compact(alias)));
    return { item, matched, score: matched.reduce((total, alias) => total + compact(alias).length, 0) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);

  const best = matches[0];
  if (!best) return undefined;
  if (matches.filter(item => item.score === best.score).length > 1) return undefined;
  return { item: best.item, evidence: best.matched.join('、'), score: best.score };
}

function product(title: string, script: string): Pick<ContentAnalysis,
  'productName' | 'productSeries' | 'productStatus' | 'confidence' | 'evidence' |
  'titleEvidence' | 'scriptEvidence' | 'recognitionSource' | 'recognitionPolicy' | 'candidates'> {
  const titleMatch = bestProduct(title);
  const scriptMatch = bestProduct(script);
  const titleEvidence = titleMatch?.evidence ?? '';
  const scriptEvidence = scriptMatch?.evidence ?? '';
  const recognitionPolicy = '纯视频脚本优先；素材名称仅作辅助';

  if (scriptMatch) {
    const conflict = Boolean(titleMatch && titleMatch.item.name !== scriptMatch.item.name);
    return {
      productName: scriptMatch.item.name,
      productSeries: scriptMatch.item.series,
      productStatus: 'matched',
      confidence: Math.min(0.99, (conflict ? 0.72 : titleMatch ? 0.84 : 0.7) + scriptMatch.score / 30),
      evidence: titleMatch ? `脚本：${scriptEvidence}；素材名辅助：${titleEvidence}` : `脚本：${scriptEvidence}`,
      titleEvidence,
      scriptEvidence,
      recognitionSource: conflict ? '纯视频脚本（素材名冲突已记录）' : titleMatch ? '纯视频脚本+素材名辅助' : '纯视频脚本',
      recognitionPolicy,
      candidates: conflict ? titleMatch!.item.name : '',
    };
  }

  if (titleMatch) {
    return {
      productName: titleMatch.item.name,
      productSeries: titleMatch.item.series,
      productStatus: 'inferred',
      confidence: Math.min(0.75, 0.55 + titleMatch.score / 30),
      evidence: `素材名辅助：${titleEvidence}`,
      titleEvidence,
      scriptEvidence,
      recognitionSource: '素材名辅助（脚本未命中）',
      recognitionPolicy,
      candidates: '',
    };
  }

  return {
    productName: '',
    productSeries: '',
    productStatus: 'pending_review',
    confidence: 0,
    evidence: '',
    titleEvidence,
    scriptEvidence,
    recognitionSource: '',
    recognitionPolicy,
    candidates: '',
  };
}

export function analyzeContent(title: string, script: string, _accountAlias = ''): ContentAnalysis {
  if (!script.trim()) {
    return {
      productName: '', productSeries: '', productStatus: 'not_applicable', confidence: 0,
      evidence: '', titleEvidence: '', scriptEvidence: '', recognitionSource: '',
      recognitionPolicy: '不适用', candidates: '', framework: '', hookType: '',
      hookEvidence: '', productAnswer: '', sellingPointTypes: '', sellingPointEvidence: '',
      ctaType: '', ctaEvidence: '', relationship: '不适用', segments: [],
    };
  }

  const item = product(title, script);
  const hookEvidence = sentence(script);
  const hookType = /[？?]|是不是|为什么|怎么/u.test(hookEvidence)
    ? '提问钩子'
    : /别再|千万|注意|焦虑|不会|难|慢|盲目/u.test(hookEvidence)
      ? '痛点钩子'
      : /震惊|福利|高频|都在|大家/u.test(hookEvidence)
        ? '信息差钩子'
        : '直给开场';

  const answer = evidence(script, /(这套|这本|这款|这个产品|推荐).{0,100}/u);
  const types = [
    [/真题|高频考点|题型|案例/u, '内容与案例'],
    [/视频|讲解|解析|教程/u, '解析讲解'],
    [/模块|专项|体系|分册/u, '体系设计'],
    [/书写|练习|训练/u, '练习训练'],
    [/素材|范文|规范词/u, '内容积累'],
    [/预测|摸底|诊断/u, '测评预测'],
  ].filter(([pattern]) => (pattern as RegExp).test(script)).map(([, name]) => name as string);

  const ctaEvidence = evidence(script, /(点击头像|进直播间|现在下单|下单|直接冲|安排|带走|入手|购买|立即体验|马上试用).{0,60}/u);
  const ctaType = ctaEvidence
    ? /直播间|点击头像/u.test(ctaEvidence) ? '进入直播间' : '行动转化'
    : '';

  const segments: ContentSegment[] = [{ sequence: 1, role: 'K', type: hookType, evidence: hookEvidence }];
  if (answer) segments.push({ sequence: segments.length + 1, role: 'P', type: types.join('、') || '产品介绍', evidence: answer });
  if (ctaEvidence) segments.push({ sequence: segments.length + 1, role: 'CTA', type: ctaType, evidence: ctaEvidence });

  return {
    ...item,
    framework: [hookType, answer ? '产品承接' : '', ctaType].filter(Boolean).join('→'),
    hookType,
    hookEvidence,
    productAnswer: answer,
    sellingPointTypes: types.join('、'),
    sellingPointEvidence: types.length ? sentence(script.match(/(真题|视频|解析|模块|练习|素材|范文|预测|摸底).{0,100}/u)?.[0] ?? '') : '',
    ctaType,
    ctaEvidence,
    relationship: answer && ctaEvidence ? '连贯' : answer ? '缺少明确 CTA' : '待复核',
    segments,
  };
}
