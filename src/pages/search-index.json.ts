import type { APIRoute } from 'astro';
import { allTwentyFourArticles, rawTopics } from '../lib/docs-store.ts';
import { evaluatedCatalog } from '../lib/evaluation-engine.ts';
import { formatYuan } from '../lib/docs-format.ts';

export const GET: APIRoute = () => {
  const items = [
    ...evaluatedCatalog.map((e) => ({
      type: '服务商评测',
      title: `#${e.effectiveRank} ${e.provider.name}（${e.lineLabel}）`,
      url: `/reviews/${e.provider.slug}/`,
      summary: `${e.tierName} · ${e.provider.protocols.join('/')} · 月付 ${formatYuan(e.entryMonthlyPrice)}${e.provider.promo_code ? ` · 优惠码 ${e.provider.promo_code}` : ''}`,
      keywords: [e.provider.name, e.lineLabel, ...e.provider.protocols, e.provider.promo_code].filter(Boolean).join(' '),
    })),
    ...rawTopics.map((t) => ({
      type: '选型专题',
      title: t.title,
      url: `/recommend/${t.slug}/`,
      summary: t.summary,
      keywords: t.target_keywords.join(' '),
    })),
    ...allTwentyFourArticles.map((art) => ({
      type: art.groupLabel,
      title: art.doc.title,
      url: art.route,
      summary: art.doc.summary,
      keywords: `${art.doc.category} ${art.doc.target_keywords.join(' ')}`,
    })),
  ];

  return new Response(JSON.stringify(items, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
