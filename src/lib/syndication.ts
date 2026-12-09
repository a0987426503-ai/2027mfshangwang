import { getSiteOrigin } from './site-origin.ts';
import {
  evaluatedCatalog,
  getBoardSlug,
  getComparePairs,
  getSixBoards,
  getTierDefinitions,
} from './evaluation-engine.ts';
import {
  allTwentyFourArticles,
  rawTopics,
  siteConfig,
} from './docs-store.ts';

function escapeXml(str: string): string {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function getAllSitemapPaths(): Array<{
  path: string;
  priority: string;
  changefreq: string;
}> {
  const staticCore: Array<{ path: string; priority: string; changefreq: string }> = [
    { path: '/', priority: '1.0', changefreq: 'daily' },
    { path: '/ranking/', priority: '0.95', changefreq: 'daily' },
    { path: '/providers/', priority: '0.9', changefreq: 'daily' },
    { path: '/tier-list/', priority: '0.9', changefreq: 'weekly' },
    { path: '/database/', priority: '0.85', changefreq: 'weekly' },
    { path: '/compare/', priority: '0.85', changefreq: 'weekly' },
    { path: '/recommend/', priority: '0.85', changefreq: 'weekly' },
    { path: '/guides/', priority: '0.85', changefreq: 'weekly' },
    { path: '/clients/', priority: '0.85', changefreq: 'weekly' },
    { path: '/issues/', priority: '0.85', changefreq: 'weekly' },
    { path: '/methodology/', priority: '0.7', changefreq: 'monthly' },
    { path: '/about/', priority: '0.6', changefreq: 'monthly' },
    { path: '/changelog/', priority: '0.6', changefreq: 'monthly' },
    { path: '/disclaimer/', priority: '0.5', changefreq: 'monthly' },
    { path: '/search/', priority: '0.5', changefreq: 'weekly' },
  ];

  const rankingBoardEntries = getSixBoards().map((b) => ({
    path: `/ranking/${getBoardSlug(b.key)}/`,
    priority: '0.9',
    changefreq: 'daily',
  }));

  const tierEntries = getTierDefinitions().map((t) => ({
    path: `/tier-list/${t.slug}/`,
    priority: '0.85',
    changefreq: 'weekly',
  }));

  const topicEntries = rawTopics.map((t) => ({
    path: `/recommend/${t.slug}/`,
    priority: '0.85',
    changefreq: 'weekly',
  }));

  const reviewEntries = evaluatedCatalog.map((item) => ({
    path: `/reviews/${item.provider.slug}/`,
    priority: item.effectiveRank <= 6 ? '0.9' : '0.8',
    changefreq: 'weekly',
  }));

  const compareEntries = getComparePairs().map((pair) => ({
    path: `/compare/${pair.pairSlug}/`,
    priority: '0.8',
    changefreq: 'weekly',
  }));

  const articleEntries = allTwentyFourArticles.map((art) => ({
    path: art.route,
    priority: art.doc.keyword_level === 'core' ? '0.85' : '0.75',
    changefreq: 'monthly',
  }));

  return [
    ...staticCore,
    ...rankingBoardEntries,
    ...tierEntries,
    ...topicEntries,
    ...reviewEntries,
    ...compareEntries,
    ...articleEntries,
  ];
}

export function buildSitemapXml(): string {
  const origin = getSiteOrigin().replace(/\/$/, '');
  const lastmod = siteConfig.data_updated_at || '2027-01-01';
  const rows = getAllSitemapPaths().map(
    (entry) => `  <url>
    <loc>${escapeXml(`${origin}${entry.path}`)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>${escapeXml(entry.changefreq)}</changefreq>
    <priority>${escapeXml(entry.priority)}</priority>
  </url>`,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rows.join('\n')}
</urlset>
`;
}

export function buildRobotsTxt(): string {
  const origin = getSiteOrigin().replace(/\/$/, '');
  return `User-agent: *
Allow: /

Sitemap: ${origin}/sitemap.xml
`;
}

export function buildFeedXml(): string {
  const origin = getSiteOrigin().replace(/\/$/, '');
  const pubDate = new Date('2027-01-01T00:00:00Z').toUTCString();

  const items = [
    ...evaluatedCatalog.slice(0, 8).map((item) => {
      const link = `${origin}/reviews/${item.provider.slug}/`;
      return `    <item>
      <title>${escapeXml(`#${item.effectiveRank} ${item.provider.name} 2027 深度评测与周期方案解析`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(item.provider.highlight_summary)}</description>
    </item>`;
    }),
    ...allTwentyFourArticles.map((art) => {
      const link = `${origin}${art.route}`;
      return `    <item>
      <title>${escapeXml(art.doc.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(art.doc.summary)}</description>
    </item>`;
    }),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(siteConfig.site_name)}</title>
    <link>${escapeXml(`${origin}/`)}</link>
    <description>${escapeXml(siteConfig.site_tagline)}</description>
    <language>${escapeXml(siteConfig.language)}</language>
    <atom:link href="${escapeXml(`${origin}/feed.xml`)}" rel="self" type="application/rss+xml" />
    <lastBuildDate>${escapeXml(pubDate)}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`;
}
