import type { GuideArticleDoc, PlanRecord } from '../types/docs.ts';

export function formatYuan(value: number | null | undefined, fallback = '以官网实时定价为准'): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Number.isInteger(value) ? `${value} 元` : `${value.toFixed(2).replace(/0$/, '')} 元`;
}

export function formatUnitYuan(value: number | null | undefined, fallback = '以官网为准'): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return `${value.toFixed(2)} 元/GB`;
}

export function formatPlanCycleLabel(plan: PlanRecord): string {
  if (plan.period === 'month') return '按月周期';
  if (plan.period === 'year') {
    return plan.data_period === 'monthly_reset' ? '月重置年付' : '整年总量年付';
  }
  return '一次性不限时';
}

export function formatPlanDataLabel(plan: PlanRecord): string {
  if (plan.data_period === 'monthly_reset') return `${plan.data_gb} GB / 月`;
  if (plan.data_period === 'annual_total') return `${plan.data_gb} GB / 年`;
  return `${plan.data_gb} GB 不限时`;
}

export function getShortTopicLabel(slug: string, fallbackTitle: string): string {
  const map: Record<string, string> = {
    budget: '便宜月付验线',
    annual: '年付长持降本',
    iepl: 'IEPL/IPLC 专线',
    'non-expiring': '不限时流量包',
    'high-traffic': '4K 大流量吞吐',
    veteran: '老牌稳健运营',
    trojan: 'VLESS/Trojan 兼容',
    backup: '主备双线容灾',
  };
  return map[slug] ?? fallbackTitle.replace(/^2027\s*/, '').slice(0, 10);
}

export function getShortArticleLabel(title: string): string {
  return title
    .replace(/^2027\s*/, '')
    .replace(/机场推荐/, '')
    .replace(/技术解析|选型指南|配置攻略|排障手册|入门实操/, '')
    .trim();
}

export function flattenFullArticleText(doc: GuideArticleDoc): string {
  const chunks: string[] = [doc.title, doc.summary, doc.core_takeaway];
  for (const s of doc.sections) {
    chunks.push(s.heading, ...s.paragraphs);
    if (s.bullets) chunks.push(...s.bullets);
    if (s.codeBlock) chunks.push(s.codeBlock.label, s.codeBlock.code);
  }
  if (doc.comparisonTable) {
    chunks.push(
      doc.comparisonTable.caption,
      ...doc.comparisonTable.headers,
      ...doc.comparisonTable.rows.flat(),
    );
  }
  if (doc.faq) {
    for (const f of doc.faq) chunks.push(f.question, f.answer);
  }
  return chunks.join('\n');
}

export function countPureBodyHanzi(doc: GuideArticleDoc): number {
  const parts: string[] = [];
  for (const s of doc.sections) {
    parts.push(...s.paragraphs);
    if (s.bullets) parts.push(...s.bullets);
  }
  if (doc.comparisonTable) {
    parts.push(...doc.comparisonTable.rows.flat());
  }
  if (doc.faq) {
    for (const f of doc.faq) parts.push(f.question, f.answer);
  }
  return (parts.join('\n').match(/[\u4e00-\u9fff]/g) || []).length;
}

export function countAllHanzi(doc: GuideArticleDoc): number {
  return (flattenFullArticleText(doc).match(/[\u4e00-\u9fff]/g) || []).length;
}
