import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSiteHost, getSiteOrigin } from '../src/lib/site-origin.ts';
import { countAllHanzi, countPureBodyHanzi, flattenFullArticleText } from '../src/lib/docs-format.ts';
import {
  RESOLVED_MID_4_TO_6,
  RESOLVED_TOP_8,
  buildRankedCatalog,
  evaluatedCatalog,
  getComparePairs,
  getSixBoards,
  getTopicProviders,
} from '../src/lib/evaluation-engine.ts';
import {
  CHAMPION_ID,
  FIXED_7_TO_8,
  FIXED_TOP_1_TO_3,
  SHUFFLE_4_TO_6,
  allTwentyFourArticles,
  clientManuals,
  deepGuides,
  issueManuals,
  practiceTutorials,
  rawProviders,
  rawTopics,
  siteConfig,
} from '../src/lib/docs-store.ts';
import { getSeededNavigationData } from '../src/lib/docs-nav.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const FORBIDDEN_YEAR = ['20', '26'].join('');
const SUBDOMAIN_RE = /https?:\/\/(?:www|blog|go|m|cdn)\.[a-z0-9.-]+/gi;
const XML_NS_ALLOWED = new Set([
  'https://www.w3.org',
  'http://www.w3.org',
  'http://www.sitemaps.org',
  'https://www.sitemaps.org',
]);

const CODE_TERMS = [
  '未公开',
  '未实测',
  '未检测',
  '暂不建议',
  '信息严重',
  '扣分',
  '(null)',
  '（null）',
  'per_month',
  'per_year',
  'non_expiring',
  'unknown',
  'not_tested',
  'undefined',
  'NaN',
];
const LEDGER_TERMS = ['台账', '名录', '清单', '规格', '参数档案库', '全库', 'SSOT'];
const PLACEHOLDER_TERMS = [
  '此处' + '省略',
  '//' + ' ...',
  'TO' + 'DO',
  'TB' + 'D',
  '待' + '补充',
  '同' + '上',
  '保持' + '原样',
];

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function resolveDistTarget(hrefPath) {
  const clean = hrefPath.split('#')[0].split('?')[0];
  if (!clean || clean === '/') return path.join(DIST_DIR, 'index.html');
  const trimmed = clean.replace(/^\/+/, '');
  const asDirect = path.join(DIST_DIR, trimmed);
  const asIndex = path.join(DIST_DIR, trimmed, 'index.html');
  return fs.existsSync(asDirect) && fs.statSync(asDirect).isFile() ? asDirect : asIndex;
}

const errors = [];
const fail = (msg) => errors.push(msg);

if (!fs.existsSync(DIST_DIR)) {
  fail('dist 目录不存在，请先执行 astro build。');
}

const distFiles = walkFiles(DIST_DIR);
const htmlFiles = distFiles.filter((f) => f.endsWith('.html'));
const expectedOrigin = getSiteOrigin().replace(/\/$/, '');
const expectedHost = getSiteHost();

// 1. 唯一 /sitemap.xml、robots.txt、feed.xml 核检
const sitemapXmlFiles = distFiles
  .filter((f) => /sitemap/i.test(path.basename(f)) && f.endsWith('.xml'))
  .map((f) => path.relative(DIST_DIR, f).replace(/\\/g, '/'));

if (sitemapXmlFiles.length !== 1 || sitemapXmlFiles[0] !== 'sitemap.xml') {
  fail(`dist/ 仅允许唯一 sitemap.xml，当前: ${sitemapXmlFiles.join(', ')}`);
}

const sitemapPath = path.join(DIST_DIR, 'sitemap.xml');
const sitemapLocs = [];
if (!fs.existsSync(sitemapPath)) {
  fail('缺少 dist/sitemap.xml');
} else {
  const smXml = fs.readFileSync(sitemapPath, 'utf8');
  if (/<sitemapindex\b/i.test(smXml)) fail('sitemap.xml 禁止包含 <sitemapindex>');
  for (const m of smXml.matchAll(/<loc>(.*?)<\/loc>/gi)) {
    const loc = m[1].trim();
    sitemapLocs.push(loc);
    const u = new URL(loc);
    if (u.host !== expectedHost) fail(`sitemap.xml 存在非主域名 URL: ${loc}`);
  }
  const smSet = new Set(sitemapLocs);
  for (const hf of htmlFiles) {
    const rel = path.relative(DIST_DIR, hf).replace(/\\/g, '/');
    const urlPath = rel === 'index.html' ? '/' : `/${rel.replace(/\/index\.html$/, '/')}`;
    const fullUrl = `${expectedOrigin}${urlPath}`;
    if (!smSet.has(fullUrl)) fail(`页面未收录进 sitemap.xml: ${fullUrl}`);
  }
  for (const art of allTwentyFourArticles) {
    if (!smSet.has(`${expectedOrigin}${art.route}`)) {
      fail(`sitemap.xml 缺少文章: ${art.route}`);
    }
  }
}

const robotsPath = path.join(DIST_DIR, 'robots.txt');
if (!fs.existsSync(robotsPath)) {
  fail('缺少 dist/robots.txt');
} else {
  const robotsTxt = fs.readFileSync(robotsPath, 'utf8');
  const expectedLine = `Sitemap: ${expectedOrigin}/sitemap.xml`;
  if (!robotsTxt.includes(expectedLine) || /sitemap-index|sitemap-0/i.test(robotsTxt)) {
    fail(`robots.txt 必须仅声明唯一 Sitemap: ${expectedLine}`);
  }
}

const feedPath = path.join(DIST_DIR, 'feed.xml');
if (!fs.existsSync(feedPath)) {
  fail('缺少 dist/feed.xml');
} else {
  const feedXml = fs.readFileSync(feedPath, 'utf8');
  if (!feedXml.includes(`${expectedOrigin}/feed.xml`)) {
    fail(`feed.xml 未使用主域名 ${expectedOrigin}/feed.xml`);
  }
}

// 2. 年份 2027 / 零旧年份 / 零子域名 / 零重定向 / Telegram @swbl1100 检查
if (siteConfig.default_year !== 2027 || siteConfig.data_updated_at !== '2027-01-01') {
  fail(`site.json 年份异常: ${siteConfig.default_year} / ${siteConfig.data_updated_at}`);
}
if (siteConfig.site_name !== '2027魔法上网') {
  fail(`site.json 站点名称必须为 2027魔法上网（当前: ${siteConfig.site_name}）`);
}

for (const assetRel of ['favicon.svg', 'images/mofashangwang-mark.svg']) {
  if (!fs.existsSync(path.join(DIST_DIR, assetRel))) {
    fail(`缺少静态品牌图形资源: dist/${assetRel}`);
  }
}

let subdomainHits = 0;
let legacyYearHits = 0;
let redirectHits = 0;
let codeTermHits = 0;
let ledgerTermHits = 0;
let placeholderHits = 0;

for (const file of distFiles.filter((f) => /\.(html|xml|txt|json|js|css|svg)$/i.test(f))) {
  const rel = path.relative(DIST_DIR, file);
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes(FORBIDDEN_YEAR)) {
    legacyYearHits += 1;
    fail(`输出含禁止年份 ${FORBIDDEN_YEAR}: ${rel}`);
  }
  for (const hit of content.matchAll(SUBDOMAIN_RE)) {
    const orig = new URL(hit[0]).origin.toLowerCase();
    if (!XML_NS_ALLOWED.has(orig)) {
      subdomainHits += 1;
      fail(`输出含禁止子域名 (${hit[0]}): ${rel}`);
    }
  }
}

if (fs.existsSync(path.join(DIST_DIR, 'go')) || fs.existsSync(path.join(SRC_DIR, 'pages/go'))) {
  redirectHits += 1;
  fail('禁止存在 /go/ 跳转路由');
}
if (fs.existsSync(path.join(DIST_DIR, '_redirects')) || fs.existsSync(path.join(ROOT_DIR, 'public/_redirects'))) {
  redirectHits += 1;
  fail('禁止存在 _redirects');
}

for (const cfgName of ['astro.config.mjs', 'wrangler.toml', 'package.json', 'tsconfig.json', 'preview.bat', '.gitignore']) {
  const cfgPath = path.join(ROOT_DIR, cfgName);
  if (!fs.existsSync(cfgPath)) {
    fail(`缺少根目录必备文件: ${cfgName}`);
    continue;
  }
  const cfgTxt = fs.readFileSync(cfgPath, 'utf8');
  if (cfgTxt.includes(FORBIDDEN_YEAR)) {
    legacyYearHits += 1;
    fail(`根配置含禁止年份 ${FORBIDDEN_YEAR}: ${cfgName}`);
  }
  for (const ph of PLACEHOLDER_TERMS) {
    if (cfgTxt.includes(ph)) {
      placeholderHits += 1;
      fail(`根配置含占位符「${ph}」: ${cfgName}`);
    }
  }
}

const previewBatPath = path.join(ROOT_DIR, 'preview.bat');
const localPreviewPath = path.join(ROOT_DIR, 'scripts/local-preview.mjs');
if (!fs.existsSync(localPreviewPath)) {
  fail('缺少本地预览脚本 scripts/local-preview.mjs');
} else {
  const lpTxt = fs.readFileSync(localPreviewPath, 'utf8');
  if (!lpTxt.includes('http://localhost:') || !lpTxt.includes('EADDRINUSE')) {
    fail('scripts/local-preview.mjs 缺少 localhost 输出或端口占用自动切换逻辑');
  }
}
if (!fs.existsSync(previewBatPath)) {
  fail('缺少根目录预览脚本 preview.bat');
} else {
  const pbTxt = fs.readFileSync(previewBatPath, 'utf8');
  if (!pbTxt.includes('local-preview.mjs --open')) {
    fail('preview.bat 未调用 scripts/local-preview.mjs --open');
  }
}
const gitignoreTxt = fs.existsSync(path.join(ROOT_DIR, '.gitignore'))
  ? fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8')
  : '';
for (const igRule of ['dist/', 'node_modules/', '.astro/', '.preview/', 'local-preview.html']) {
  if (!gitignoreTxt.includes(igRule)) fail(`.gitignore 缺少 ${igRule}`);
}

for (const extraDir of ['scripts', 'public']) {
  for (const ef of walkFiles(path.join(ROOT_DIR, extraDir))) {
    if (!/\.(js|mjs|ts|txt|svg)$/i.test(ef)) continue;
    const rel = path.relative(ROOT_DIR, ef);
    const txt = fs.readFileSync(ef, 'utf8');
    if (txt.includes(FORBIDDEN_YEAR)) {
      legacyYearHits += 1;
      fail(`脚本/静态文件含禁止年份 ${FORBIDDEN_YEAR}: ${rel}`);
    }
    if (ef !== __filename) {
      for (const ph of PLACEHOLDER_TERMS) {
        if (txt.includes(ph)) {
          placeholderHits += 1;
          fail(`脚本/静态文件含占位符「${ph}」: ${rel}`);
        }
      }
    }
  }
}

for (const sf of walkFiles(SRC_DIR)) {
  if (!/\.(astro|ts|js|mjs|css|json)$/i.test(sf)) continue;
  const rel = path.relative(ROOT_DIR, sf);
  const code = fs.readFileSync(sf, 'utf8');
  if (code.includes(FORBIDDEN_YEAR)) {
    legacyYearHits += 1;
    fail(`源码含禁止年份 ${FORBIDDEN_YEAR}: ${rel}`);
  }
  if (/Response\.redirect\(/i.test(code)) {
    redirectHits += 1;
    fail(`源码含 Response.redirect: ${rel}`);
  }
  for (const ph of PLACEHOLDER_TERMS) {
    if (code.includes(ph)) {
      placeholderHits += 1;
      fail(`源码含占位符「${ph}」: ${rel}`);
    }
  }
  if (sf.endsWith('.astro') && !sf.endsWith('AffiliateLink.astro')) {
    if (/<a\b[^>]*href\s*=\s*["']https?:\/\/(?!(?:t\.me\/swbl1100))/i.test(code) || /<a\b[^>]*affiliate_url/i.test(code)) {
      fail(`Astro 页面绕过 AffiliateLink.astro 输出外链: ${rel}`);
    }
  }
}

// 3. HTML 全量检查
const rawAffiliateUrls = new Set(rawProviders.map((p) => p.affiliate_url));
const allowedTelegramUrl = 'https://t.me/swbl1100';
let affiliateTagCount = 0;
let checkedInternalLinks = 0;
let deadLinkCount = 0;
const pageHeadings = [];
const sampledAffiliateAnchors = new Map();
let verifiedTopEntries = [];
let verifiedDropdownLinkCount = 0;
let verifiedNavRoutes = new Set();
let duplicateTableHeaderCount = 0;

const seededNav = getSeededNavigationData();
if (seededNav.docWorkflowModules.length !== 4) {
  fail(`导航第5组结构非 4 模块工作流 (实际 ${seededNav.docWorkflowModules.length})`);
}
const wfCounts = seededNav.docWorkflowModules.map((m) => m.items.length);
if (wfCounts.join('+') !== '5+5+7+7') {
  fail(`导航第5组分布非 5+5+7+7 非同构网格 (实际 ${wfCounts.join('+')})`);
}
const wfUniqueSlugs = new Set(seededNav.docWorkflowModules.flatMap((m) => m.items.map((i) => i.slug)));
if (wfUniqueSlugs.size !== 24) {
  fail(`导航第5组未覆盖 24 篇独立文章 (实际 ${wfUniqueSlugs.size})`);
}
if (
  seededNav.tierOneBrands.length + seededNav.tierTwoBrands.length + seededNav.tierThreeBrands.length !==
  rawProviders.length
) {
  fail('导航第1组梯队品牌覆盖数量与评测库不一致');
}
if (new Set(seededNav.orderedBoardLinks.map((b) => b.href)).size !== 6) {
  fail('导航第2组 6 大榜单独立路由数异常');
}
if (seededNav.topicStreams.length !== 3 || seededNav.topicStreams.flatMap((s) => s.items).length !== 8) {
  fail('导航第3组 3 分流专题总数应为 8 项');
}
if (seededNav.championPairs.length !== 5 || seededNav.crossPairs.length !== 10) {
  fail('导航第4组对比对决数量异常');
}

const docShellPath = path.join(SRC_DIR, 'layouts/DocShell.astro');
const docShellCode = fs.readFileSync(docShellPath, 'utf8');
if (/\.slice\(0,/.test(docShellCode)) {
  fail('DocShell.astro 仍存在硬截断 .slice(0,');
}

let navTruncationHits = 0;
let headerHashLinkHits = 0;
let verifiedWorkflowBlocks = 0;

for (const hf of htmlFiles) {
  const rel = path.relative(DIST_DIR, hf).replace(/\\/g, '/');
  const html = fs.readFileSync(hf, 'utf8');
  const route = rel === 'index.html' ? '/' : `/${rel.replace(/\/index\.html$/, '/')}`;

  const titleHit = /<title>([\s\S]*?)<\/title>/i.exec(html);
  const h1Hit = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const descHit = /<meta\b[^>]*name="description"[^>]*content="([^"]*)"/i.exec(html);
  const clean = (s) => (s ? s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : '');
  const titleClean = clean(titleHit?.[1]);
  const h1Clean = clean(h1Hit?.[1]);
  const descClean = clean(descHit?.[1]);
  if (!titleClean) fail(`缺少 <title>: ${rel}`);
  if (!h1Clean) fail(`缺少 <h1>: ${rel}`);
  pageHeadings.push({ route, title: titleClean, h1: h1Clean });

  for (const fieldText of [titleClean, descClean, h1Clean]) {
    for (const term of LEDGER_TERMS) {
      if (fieldText.includes(term)) {
        ledgerTermHits += 1;
        fail(`Meta/标题含台账词「${term}」: ${rel}`);
      }
    }
    for (const term of CODE_TERMS) {
      if (fieldText.includes(term)) {
        codeTermHits += 1;
        fail(`Meta/标题含代码词「${term}」: ${rel}`);
      }
    }
  }

  const navMatch = /<nav\b[^>]*aria-label="全站主导航"[^>]*>([\s\S]*?)<\/nav>/i.exec(html);
  if (!navMatch) {
    fail(`缺少主导航 <nav aria-label="全站主导航">: ${rel}`);
  } else {
    const navXml = navMatch[1];
    const topEntries = [];
    for (const tm of navXml.matchAll(/<(a|button)\b[^>]*data-top-nav-entry="true"[^>]*>([\s\S]*?)<\/\1>/gi)) {
      const label = clean(tm[2]).replace(/\s*▾\s*$/, '').trim();
      const hrefHit = /href="([^"]+)"/i.exec(tm[0]);
      topEntries.push({ tag: tm[1], href: hrefHit?.[1] || '', label });
    }
    if (topEntries.length < 6 || topEntries.length > 8) {
      fail(`主导航顶层入口必须为 6~8 项（当前 ${topEntries.length} 项）: ${rel}`);
    }
    if (!topEntries.some((x) => x.label === '首页索引' && x.href === '/')) {
      fail(`主导航未直接平铺外露“首页索引”: ${rel}`);
    }
    if (!topEntries.some((x) => x.label === '2027 排行' && x.href === '/ranking/')) {
      fail(`主导航未直接平铺外露“2027 排行”: ${rel}`);
    }
    if (!navMatch[0].includes('justify-center') || !navMatch[0].includes('mx-auto')) {
      fail(`主导航未居中对齐: ${rel}`);
    }
    const ddPanelMatches = [...navXml.matchAll(/<div\b[^>]*data-dd-panel[^>]*>/gi)];
    const ddPanelCount = ddPanelMatches.length;
    if (ddPanelCount < 5) {
      fail(`主导航下拉面板数量不足（当前 ${ddPanelCount} 组）: ${rel}`);
    }
    for (const dp of ddPanelMatches) {
      if (!/\bhidden\b/.test(dp[0])) {
        fail(`下拉面板默认未隐藏（应悬停/点击按需展开）: ${rel}`);
      }
    }
    for (const navAnchor of navXml.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const nHref = navAnchor[1].trim();
      const nText = clean(navAnchor[2]);
      if (/\.\.\.|…/.test(nText)) {
        navTruncationHits += 1;
        fail(`主导航/下拉菜单存在截断省略号 (${nText}): ${rel}`);
      }
      if (!nHref || nHref.includes('#')) {
        fail(`主导航或下拉菜单存在同页 #锚点或空链接 (${nHref || 'empty'}): ${rel}`);
        continue;
      }
      if (nHref.startsWith('/')) {
        const resolvedNav = resolveDistTarget(nHref);
        if (!fs.existsSync(resolvedNav)) {
          fail(`导航菜单指向缺失页面 ${nHref}: ${rel}`);
        } else if (route === '/') {
          verifiedNavRoutes.add(nHref);
        }
      }
    }
    const headerMatch = /<header\b[^>]*>([\s\S]*?)<\/header>/i.exec(html);
    if (headerMatch) {
      for (const ha of headerMatch[1].matchAll(/<a\b[^>]*href="([^"]*)"/gi)) {
        const hHref = ha[1].trim();
        if (hHref === allowedTelegramUrl || hHref.startsWith('/search/?q=')) continue;
        if (!hHref || hHref.includes('#')) {
          headerHashLinkHits += 1;
          fail(`页眉 <header> 存在同页 #锚点或空链接 (${hHref}): ${rel}`);
        } else if (hHref.startsWith('/') && !fs.existsSync(resolveDistTarget(hHref))) {
          fail(`页眉 <header> 指向缺失页面 ${hHref}: ${rel}`);
        }
      }
    }
    const drawerMatch = /<div\b[^>]*id="td-mobile-drawer"[^>]*>([\s\S]*?)<\/div>\s*<\/header>/i.exec(html);
    if (drawerMatch) {
      for (const da of drawerMatch[1].matchAll(/<a\b[^>]*href="([^"]*)"/gi)) {
        const dHref = da[1].trim();
        if (!dHref || dHref.includes('#')) {
          fail(`移动端抽屉导航存在空链接或同页 #锚点 (${dHref}): ${rel}`);
        } else if (dHref.startsWith('/') && !fs.existsSync(resolveDistTarget(dHref))) {
          fail(`移动端抽屉导航指向缺失页面 ${dHref}: ${rel}`);
        }
      }
    }
    if (route === '/') {
      verifiedTopEntries = topEntries;
      const totalNavAnchors = [...navXml.matchAll(/<a\b[^>]*href="/gi)].length;
      const topAnchorCount = topEntries.filter((x) => x.tag === 'a').length;
      verifiedDropdownLinkCount = Math.max(0, totalNavAnchors - topAnchorCount);
      verifiedWorkflowBlocks = [...navXml.matchAll(/data-nav-doc-group="/gi)].length;
      if (verifiedWorkflowBlocks !== 4) {
        fail(`技术文库下拉未渲染 4 组工作流区块 (实际 ${verifiedWorkflowBlocks}): ${rel}`);
      }
    }
  }

  for (const theadM of html.matchAll(/<thead\b[^>]*>([\s\S]*?)<\/thead>/gi)) {
    const thTexts = [...theadM[1].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => clean(m[1]));
    if (new Set(thTexts).size !== thTexts.length) {
      duplicateTableHeaderCount += 1;
      fail(`表格存在重复列标题 (${thTexts.join(' | ')}): ${rel}`);
    }
  }

  if (!html.includes('whitespace-nowrap')) fail(`缺少 whitespace-nowrap: ${rel}`);
  if (!html.includes('@swbl1100') || !html.includes(allowedTelegramUrl)) {
    fail(`缺少 Telegram @swbl1100 接入: ${rel}`);
  }
  if (!html.includes('/images/mofashangwang-mark.svg') || !html.includes('/favicon.svg')) {
    fail(`页面缺少品牌 Logo 或 favicon 引用: ${rel}`);
  }
  if (!html.includes(`rel="canonical" href="${expectedOrigin}/`)) fail(`canonical 未统一: ${rel}`);
  if (!html.includes(`property="og:url" content="${expectedOrigin}/`)) fail(`og:url 未统一: ${rel}`);
  if (/http-equiv="refresh"/i.test(html) || /href="\/go\//i.test(html)) {
    redirectHits += 1;
    fail(`含禁止跳转标签: ${rel}`);
  }

  if (route === '/' || route === '/tier-list/') {
    for (const tLabel of ['第一梯队', '第二梯队', '第三梯队']) {
      if (!html.includes(tLabel)) fail(`页面 ${route} 缺少三梯队分组: ${tLabel}`);
    }
  }

  const htmlNoScripts = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  for (const hm of htmlNoScripts.matchAll(/\b(?:href|src)="(\/[^"]*)"/gi)) {
    const targetHref = hm[1];
    if (targetHref.startsWith('/search/?q=')) continue;
    checkedInternalLinks += 1;
    const resolved = resolveDistTarget(targetHref);
    if (!fs.existsSync(resolved)) {
      deadLinkCount += 1;
      fail(`死链/缺失资源 ${targetHref} 位于 ${rel}`);
    }
  }

  for (const extMatch of htmlNoScripts.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>/gi)) {
    const extUrl = extMatch[1].replaceAll('&amp;', '&');
    if (
      !extUrl.startsWith(expectedOrigin) &&
      !rawAffiliateUrls.has(extUrl) &&
      extUrl !== allowedTelegramUrl
    ) {
      fail(`发现未列白名单外链 (${extUrl}): ${rel}`);
    }
  }

  for (const term of CODE_TERMS) {
    if (htmlNoScripts.includes(term)) {
      codeTermHits += 1;
      fail(`含代码/负面词「${term}」: ${rel}`);
    }
  }
  if (/\bnull\b/i.test(htmlNoScripts)) {
    codeTermHits += 1;
    fail(`含代码词 null: ${rel}`);
  }
  for (const term of LEDGER_TERMS) {
    if (htmlNoScripts.includes(term)) {
      ledgerTermHits += 1;
      fail(`含生硬台账词「${term}」: ${rel}`);
    }
  }
  for (const ph of PLACEHOLDER_TERMS) {
    if (htmlNoScripts.includes(ph)) {
      placeholderHits += 1;
      fail(`含占位符「${ph}」: ${rel}`);
    }
  }

  for (const m of html.matchAll(/<a\b[^>]*data-affiliate-direct="true"[^>]*>[\s\S]*?<\/a>/gi)) {
    affiliateTagCount += 1;
    const fullAnchor = m[0];
    const openTag = fullAnchor.slice(0, fullAnchor.indexOf('>') + 1);
    const hrefHit = /href="([^"]+)"/i.exec(openTag);
    if (!hrefHit) {
      fail(`推广链接缺少 href: ${rel}`);
      continue;
    }
    const decoded = hrefHit[1].replaceAll('&amp;', '&');
    if (!rawAffiliateUrls.has(decoded)) fail(`推广链接被篡改 (${decoded}): ${rel}`);
    if (!/target="_blank"/i.test(openTag) || !/rel="nofollow sponsored noopener noreferrer"/i.test(openTag)) {
      fail(`推广链接缺少安全 rel/target: ${rel}`);
    }
    if (!sampledAffiliateAnchors.has(decoded)) {
      sampledAffiliateAnchors.set(decoded, {
        route,
        html: fullAnchor.replace(/\s+/g, ' ').trim(),
      });
    }
  }
}

if (affiliateTagCount === 0) fail('未检测到任何 data-affiliate-direct="true" 标签');
if (fs.existsSync(path.join(DIST_DIR, '_redirects')) || fs.existsSync(path.join(ROOT_DIR, 'public', '_redirects'))) {
  redirectHits += 1;
  fail('检测到禁止的 _redirects 文件');
}
if (fs.existsSync(path.join(DIST_DIR, 'go'))) {
  redirectHits += 1;
  fail('检测到禁止的 /go/ 跳转目录');
}

// 4. 排名确定性、无重复与正向表达核验
const replay = buildRankedCatalog(siteConfig.shuffle_seed);
if (JSON.stringify(replay.map((x) => x.provider.id)) !== JSON.stringify(evaluatedCatalog.map((x) => x.provider.id))) {
  fail('shuffle_seed 确定性排序不可复现');
}

const altReplay = buildRankedCatalog(siteConfig.shuffle_seed + 1);
if (JSON.stringify(altReplay.slice(0, 3).map((x) => x.provider.id)) !== JSON.stringify([...FIXED_TOP_1_TO_3])) {
  fail('切换 seed 后第 1~3 名未能保持固定');
}
if (JSON.stringify(altReplay.slice(6, 8).map((x) => x.provider.id)) !== JSON.stringify([...FIXED_7_TO_8])) {
  fail('切换 seed 后第 7~8 名未能保持固定');
}
const currentIds = evaluatedCatalog.map((p) => p.provider.id);
const altIds = altReplay.map((p) => p.provider.id);
if (
  JSON.stringify(altIds.slice(3, 6)) === JSON.stringify(currentIds.slice(3, 6)) &&
  JSON.stringify(altIds.slice(8)) === JSON.stringify(currentIds.slice(8))
) {
  fail('切换 shuffle_seed 后第 4~6 名与第 9+ 名未发生确定性重排');
}

const allIds = currentIds;
if (new Set(allIds).size !== allIds.length) {
  fail('总表排序存在重复服务商 ID');
}
if (JSON.stringify(allIds.slice(0, 3)) !== JSON.stringify([...FIXED_TOP_1_TO_3])) {
  fail(`第 1~3 名固定顺位异常: ${allIds.slice(0, 3).join(', ')}`);
}
const actualMid = allIds.slice(3, 6);
if (
  JSON.stringify(actualMid) !== JSON.stringify(RESOLVED_MID_4_TO_6) ||
  JSON.stringify([...actualMid].sort()) !== JSON.stringify([...SHUFFLE_4_TO_6].sort())
) {
  fail(`第 4~6 名确定性随机校验失败: ${actualMid.join(', ')}`);
}
if (JSON.stringify(allIds.slice(6, 8)) !== JSON.stringify([...FIXED_7_TO_8])) {
  fail(`第 7~8 名固定顺位异常: ${allIds.slice(6, 8).join(', ')}`);
}
if (JSON.stringify(allIds.slice(0, 8)) !== JSON.stringify(RESOLVED_TOP_8)) {
  fail('前 8 名序列异常');
}

const gntItem = evaluatedCatalog.find((p) => p.provider.id === 'guangnianti');
if (!gntItem || gntItem.effectiveRank < 9) {
  fail(`光年梯必须排第 9 名及以后（当前 #${gntItem?.effectiveRank}）`);
}

const NEGATIVE_COPY_TERMS = ['略高', '偏贵', '不稳定', '缺失', '尚未', '暂未', '谨慎', '不推荐', '差评', '劣势', '短板', '不支持', '未公开'];
let negativeCopyHits = 0;
for (const p of rawProviders) {
  const fields = [
    p.name,
    p.plans_summary,
    p.line_type_raw,
    p.protocols_raw,
    p.device_limit_type,
    p.client_support,
    p.refund_policy,
    p.highlight_summary,
  ].join(' ');
  for (const neg of NEGATIVE_COPY_TERMS) {
    if (fields.includes(neg)) {
      negativeCopyHits += 1;
      fail(`品牌 ${p.id} 文案包含非正向/负面词汇「${neg}」`);
    }
  }
}

const sixBoards = getSixBoards();
const boardFingerprints = new Set();
const boardRankAudit = [];
for (const b of sixBoards) {
  const champPos = b.items.findIndex((x) => x.provider.id === CHAMPION_ID) + 1;
  if (champPos !== 1) fail(`榜单 [${b.key}] 首名未锁定环球梯 (实际 #${champPos})`);
  if (new Set(b.items.map((x) => x.provider.id)).size !== b.items.length) {
    fail(`榜单 [${b.key}] 存在重复品牌条目`);
  }
  const fp = b.items.map((x) => x.provider.id).join(',');
  if (boardFingerprints.has(fp)) fail(`榜单 [${b.key}] 与其他榜单重复`);
  boardFingerprints.add(fp);
  boardRankAudit.push({
    key: b.key,
    title: b.title,
    champPos,
    topNames: b.items.slice(0, 6).map((x) => x.provider.name),
  });
}

const topicRankAudit = [];
for (const t of rawTopics) {
  const list = getTopicProviders(t.slug);
  const champPos = list.findIndex((x) => x.provider.id === CHAMPION_ID) + 1;
  if (champPos !== 1) fail(`专题 [${t.slug}] 首名未锁定环球梯 (实际 #${champPos})`);
  if (new Set(list.map((x) => x.provider.id)).size !== list.length) {
    fail(`专题 [${t.slug}] 存在重复品牌条目`);
  }
  topicRankAudit.push({
    slug: t.slug,
    count: list.length,
    champPos,
    topNames: list.slice(0, 4).map((x) => x.provider.name),
  });
}

const pairs = getComparePairs();
if (pairs.length === 0 || pairs[0].left.provider.id !== CHAMPION_ID) {
  fail('对比页首组未锁定环球梯');
}

// 5. 24 篇纯干货核检
if (allTwentyFourArticles.length !== 24) {
  fail(`文章总数应为 24 篇，当前 ${allTwentyFourArticles.length}`);
}

const brandNames = rawProviders.map((p) => p.name);
const promoCodes = rawProviders.map((p) => p.promo_code.trim()).filter((c) => c.length >= 2);
const priceRe = /\d+(?:\.\d+)?\s*(?:元|块|USD|美元)|[¥￥$]\s*\d+/i;
const trafficRe = /\d+(?:\.\d+)?\s*(?:GB|TB|MB)\b/i;

const guidesListHtml = fs.existsSync(path.join(DIST_DIR, 'guides/index.html'))
  ? fs.readFileSync(path.join(DIST_DIR, 'guides/index.html'), 'utf8')
  : '';
const clientsListHtml = fs.existsSync(path.join(DIST_DIR, 'clients/index.html'))
  ? fs.readFileSync(path.join(DIST_DIR, 'clients/index.html'), 'utf8')
  : '';
const issuesListHtml = fs.existsSync(path.join(DIST_DIR, 'issues/index.html'))
  ? fs.readFileSync(path.join(DIST_DIR, 'issues/index.html'), 'utf8')
  : '';

if (new Set(allTwentyFourArticles.map((a) => a.doc.slug)).size !== allTwentyFourArticles.length) {
  fail('全站 24 篇文章存在重复 slug');
}

let totalBodyHanzi = 0;
let totalAllHanzi = 0;
let artLeaks = 0;
const articleAuditRows = [];

for (const art of allTwentyFourArticles) {
  const secOnlyParaHanzi = (art.doc.sections.flatMap((s) => s.paragraphs).join('\n').match(/[\u4e00-\u9fff]/g) || []).length;
  const bodyHanzi = countPureBodyHanzi(art.doc);
  const allHanzi = countAllHanzi(art.doc);
  const paraOnlyParts = [];
  for (const s of art.doc.sections) {
    paraOnlyParts.push(...s.paragraphs);
    if (s.bullets) paraOnlyParts.push(...s.bullets);
  }
  if (art.doc.faq) {
    for (const f of art.doc.faq) paraOnlyParts.push(f.question, f.answer);
  }
  const paraOnlyHanzi = (paraOnlyParts.join('\n').match(/[\u4e00-\u9fff]/g) || []).length;
  totalBodyHanzi += bodyHanzi;
  totalAllHanzi += allHanzi;
  if (bodyHanzi < 1000) fail(`文章 ${art.route} 正文纯汉字仅 ${bodyHanzi} 字 (<1000)`);
  if (paraOnlyHanzi < 1000) fail(`文章 ${art.route} 段落+要点+FAQ 纯汉字仅 ${paraOnlyHanzi} 字 (<1000)`);
  if (secOnlyParaHanzi < 1000) fail(`文章 ${art.route} 纯段落正文仅 ${secOnlyParaHanzi} 字 (<1000)`);
  if (art.route.startsWith('/guides/') && !guidesListHtml.includes(art.route)) {
    fail(`/guides/ 列表页未接入文章 ${art.route}`);
  }
  if (art.route.startsWith('/clients/') && !clientsListHtml.includes(art.route)) {
    fail(`/clients/ 列表页未接入文章 ${art.route}`);
  }
  if (art.route.startsWith('/issues/') && !issuesListHtml.includes(art.route)) {
    fail(`/issues/ 列表页未接入文章 ${art.route}`);
  }
  const artHtml = fs.readFileSync(resolveDistTarget(art.route), 'utf8');
  if (!artHtml.includes('href="/recommend/"') || !artHtml.includes('href="/ranking/"')) {
    fail(`文章 ${art.route} 末尾 NextActionBox 缺少专题或榜单承接内链`);
  }
  if (art.doc.sections.some((s) => s.paragraphs.some((p) => p.includes('**')))) {
    fail(`文章 ${art.route} 段落中残留原始 Markdown ** 符号`);
  }
  if (!art.doc.comparisonTable || art.doc.comparisonTable.rows.length < 2) {
    fail(`文章 ${art.route} 缺少结构化对照表`);
  }
  if (art.doc.updated_at !== '2027-01-01') fail(`文章 ${art.route} 日期非 2027-01-01`);
  const fullText = flattenFullArticleText(art.doc);
  let brandHits = 0;
  let promoHits = 0;
  let priceHits = 0;
  let trafficHits = 0;
  let yearHits = 0;
  let ledgerArtHits = 0;
  for (const bn of brandNames) {
    if (fullText.includes(bn)) {
      brandHits += 1;
      artLeaks += 1;
      fail(`文章 ${art.route} 泄露品牌名: ${bn}`);
    }
  }
  for (const pc of promoCodes) {
    if (fullText.includes(pc)) {
      promoHits += 1;
      artLeaks += 1;
      fail(`文章 ${art.route} 泄露优惠码: ${pc}`);
    }
  }
  if (priceRe.test(fullText)) {
    priceHits += 1;
    artLeaks += 1;
    fail(`文章 ${art.route} 泄露价格数字`);
  }
  if (trafficRe.test(fullText)) {
    trafficHits += 1;
    artLeaks += 1;
    fail(`文章 ${art.route} 泄露流量单位数字`);
  }
  if (fullText.includes(FORBIDDEN_YEAR)) {
    yearHits += 1;
    artLeaks += 1;
    fail(`文章 ${art.route} 含 ${FORBIDDEN_YEAR}`);
  }
  for (const lt of LEDGER_TERMS) {
    if (fullText.includes(lt)) {
      ledgerArtHits += 1;
      artLeaks += 1;
      fail(`文章 ${art.route} 含禁止词: ${lt}`);
    }
  }
  articleAuditRows.push({
    slug: art.doc.slug,
    route: art.route,
    title: art.doc.title,
    updatedAt: art.doc.updated_at,
    group: art.group,
    secOnlyParaHanzi,
    paraOnlyHanzi,
    bodyHanzi,
    allHanzi,
    brandHits,
    priceHits,
    trafficHits,
    promoHits,
    yearHits,
    ledgerArtHits,
  });
}

if (errors.length > 0) {
  console.error(`\n[seo-gate] 校验失败 (共 ${errors.length} 项错误):`);
  for (const e of errors.slice(0, 30)) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('\n[seo-gate] === 2027魔法上网 构建与全站校验全部通过 ===');
console.log(`  - 工作区路径: ${ROOT_DIR}`);
console.log(`  - 顶部居中主导航 (${verifiedTopEntries.length} 项): ${verifiedTopEntries.map((n) => (n.href ? `${n.label}(${n.href})` : `${n.label}[下拉菜单]`)).join(' | ')} | 下拉子项 ${verifiedDropdownLinkCount} 处`);
console.log(`  - 静态页面与唯一地图: ${htmlFiles.length} 页 | /sitemap.xml (${sitemapLocs.length} URL, sitemap文件数=${sitemapXmlFiles.length}) | 内链 ${checkedInternalLinks} 条 (死链=${deadLinkCount}) | 重复表头=${duplicateTableHeaderCount}`);
console.log(`  - Telegram 接入: ${siteConfig.telegram.handle} (${allowedTelegramUrl}) | 推广直连: ${affiliateTagCount} 处 (100% 经 AffiliateLink.astro)`);
console.log(`  - 合规排查计数: 代码词=${codeTermHits} | 台账词=${ledgerTermHits} | 非正向表达=${negativeCopyHits} | 占位符=${placeholderHits} | ${FORBIDDEN_YEAR}=${legacyYearHits} | 子域名=${subdomainHits} | 重定向跳转=${redirectHits}`);
console.log(`  - 24 篇纯干货: ${deepGuides.length}+${practiceTutorials.length}+${clientManuals.length}+${issueManuals.length} = ${allTwentyFourArticles.length} 篇（正文纯汉字 ${totalBodyHanzi} / 全文 ${totalAllHanzi}, 泄露=${artLeaks}）`);

console.log('\n[1. 排名固定顺位与确定性随机重排核验]');
console.log(`  - shuffle_seed = ${siteConfig.shuffle_seed}`);
console.log(`  - #1~3 固定榜首: ${evaluatedCatalog.slice(0, 3).map((x) => `#${x.effectiveRank} ${x.provider.name}(${x.provider.id})`).join(' | ')}`);
console.log(`  - #4~6 确定性随机: ${evaluatedCatalog.slice(3, 6).map((x) => `#${x.effectiveRank} ${x.provider.name}(${x.provider.id})`).join(' | ')}`);
console.log(`  - #7~8 固定席位: ${evaluatedCatalog.slice(6, 8).map((x) => `#${x.effectiveRank} ${x.provider.name}(${x.provider.id})`).join(' | ')}`);
console.log(`  - 光年梯实际名次: #${gntItem.effectiveRank} ${gntItem.provider.name}(${gntItem.provider.id}) [处于第 9 名及以后池]`);
console.log(`  - 第 9~20 名完整排序预览: ${evaluatedCatalog.slice(8).map((x) => `#${x.effectiveRank} ${x.provider.name}`).join(' > ')}`);
console.log(`  - 对照测试 (seed=${siteConfig.shuffle_seed + 1}): #1~3=${altReplay.slice(0, 3).map((x) => x.provider.name).join('>')} | #4~6=${altReplay.slice(3, 6).map((x) => x.provider.name).join('>')} | #7~8=${altReplay.slice(6, 8).map((x) => x.provider.name).join('>')}`);

console.log('\n[2. 环球梯在各榜单、专题、对比与总表的实际名次]');
console.log(`  - 首页总览与 20 家总表: #${evaluatedCatalog.findIndex((x) => x.provider.id === CHAMPION_ID) + 1} (${evaluatedCatalog[0].provider.name})`);
for (const b of boardRankAudit) {
  console.log(`  - 榜单 [${b.key}] ${b.title}: 环球梯=#${b.champPos} | 前六=${b.topNames.join(' > ')}`);
}
for (const t of topicRankAudit) {
  console.log(`  - 专题 [${t.slug}] (${t.count}家): 环球梯=#${t.champPos} | 前四=${t.topNames.join(' > ')}`);
}
console.log(`  - 1v1 横向对比首组: #${pairs[0].left.effectiveRank} ${pairs[0].left.provider.name} vs #${pairs[0].right.effectiveRank} ${pairs[0].right.provider.name} (/compare/${pairs[0].pairSlug}/, 含环球梯对决共 ${pairs.filter((p) => p.left.provider.id === CHAMPION_ID).length} 组)`);

console.log('\n[3. 主要页面与详情页高权重 <title> 及 <h1> 对照]');
const routesToReport = [
  '/',
  '/ranking/',
  '/providers/',
  '/tier-list/',
  '/database/',
  '/compare/',
  '/compare/huanqiuti-vs-dalaoyun/',
  '/recommend/',
  '/recommend/iepl/',
  '/recommend/budget/',
  '/recommend/annual-reset/',
  '/recommend/onetime/',
  '/reviews/huanqiuti/',
  '/reviews/dalaoyun/',
  '/reviews/yunjixiexian/',
  '/reviews/shandianshu/',
  '/reviews/jilian/',
  '/reviews/guangnianti/',
  '/reviews/shanyue/',
  '/guides/',
  '/clients/',
  '/issues/',
  '/about/',
  '/methodology/',
];
for (const r of routesToReport) {
  const found = pageHeadings.find((p) => p.route === r);
  if (found) {
    console.log(`  ${found.route}`);
    console.log(`    <title>: ${found.title}`);
    console.log(`    <h1>:    ${found.h1}`);
  }
}

console.log('\n[4. 构建产物 dist/ 真实渲染推广 <a> 标签完整 HTML 抽样 (共 8 条)]');
const priorityBrands = ['huanqiuti', 'dalaoyun', 'yunjixiexian', 'shandianshu', 'jilian', 'guangsuyun', 'guangnianti', 'kuaili'];
const printedAnchorUrls = new Set();
for (const pid of priorityBrands) {
  const provider = rawProviders.find((p) => p.id === pid);
  if (!provider) continue;
  const hit = sampledAffiliateAnchors.get(provider.affiliate_url);
  if (hit) {
    printedAnchorUrls.add(provider.affiliate_url);
    console.log(`  - [${provider.name}] (${hit.route}): ${hit.html}`);
  }
}
for (const [url, hit] of sampledAffiliateAnchors.entries()) {
  if (printedAnchorUrls.size >= 8) break;
  if (printedAnchorUrls.has(url)) continue;
  printedAnchorUrls.add(url);
  console.log(`  - (${hit.route}): ${hit.html}`);
}

const firstTwelveRows = articleAuditRows.slice(0, 12);
console.log('\n[5. 首批 12 篇 2027 高权重纯干货逐篇核验清单]');
firstTwelveRows.forEach((row, idx) => {
  console.log(
    `  ${String(idx + 1).padStart(2, '0')}. ${row.route} (${row.updatedAt}) | 纯段落=${row.secOnlyParaHanzi}字 / 段落+要点+FAQ=${row.paraOnlyHanzi}字 / 正文含表=${row.bodyHanzi}字 | 违规(品牌=${row.brandHits}, 价格=${row.priceHits}, 流量=${row.trafficHits}, 优惠码=${row.promoHits}, ${FORBIDDEN_YEAR}=${row.yearHits}) | ${row.title}`,
  );
});

const secondTwelveRows = articleAuditRows.slice(12, 24);
console.log('\n[6. 第 13~24 篇 2027 高权重纯干货逐篇核验清单]');
secondTwelveRows.forEach((row, idx) => {
  console.log(
    `  ${String(idx + 13).padStart(2, '0')}. ${row.route} (${row.updatedAt}) | 纯段落=${row.secOnlyParaHanzi}字 / 段落+要点+FAQ=${row.paraOnlyHanzi}字 / 正文含表=${row.bodyHanzi}字 | 违规(品牌=${row.brandHits}, 价格=${row.priceHits}, 流量=${row.trafficHits}, 优惠码=${row.promoHits}, ${FORBIDDEN_YEAR}=${row.yearHits}) | ${row.title}`,
  );
});

const sitemapArticleHits = allTwentyFourArticles.filter((a) => sitemapLocs.includes(`${expectedOrigin}${a.route}`)).length;
console.log('\n[全站 24 篇纯干货汇总确认]');
console.log(
  `  - 篇数汇总: ${articleAuditRows.length} 篇 (${deepGuides.length}+${practiceTutorials.length}+${clientManuals.length}+${issueManuals.length}) | 唯一 slug=${new Set(articleAuditRows.map((x) => x.slug)).size} | 全员日期=2027-01-01 (${articleAuditRows.every((x) => x.updatedAt === '2027-01-01') ? '是' : '否'}) | 唯一 /sitemap.xml 收录=${sitemapArticleHits}/24 (sitemap文件数=${sitemapXmlFiles.length}) | 正文纯汉字=${totalBodyHanzi} | 全篇违规泄露=${artLeaks} | 全站 ${FORBIDDEN_YEAR}=${legacyYearHits}`,
);

const navRoutesArr = [...verifiedNavRoutes].sort();
console.log(`\n[7. 顶栏及 5 组非同构下拉菜单独立路由与防截断核验 (共 ${navRoutesArr.length} 条去重真实路由, 零 #锚点=${headerHashLinkHits}, 零截断=${navTruncationHits})]`);
console.log(`  - 下拉1 [梯队品牌]: 顶栏3快捷入口 + 第一梯队8家 (#1 环球梯置顶) + 第二/三梯队双卡片 (${seededNav.tierTwoBrands.length}+${seededNav.tierThreeBrands.length}家, 基于 seed+${101}/${102} 重排)`);
console.log(`  - 下拉2 [维榜精选]: 非对称 7+5 分栏 | 综合总榜置顶 + 5 专项分榜 (${seededNav.orderedBoardLinks.slice(1).map((b) => b.shortLabel).join(' > ')}) + 3 个独立梯队页`);
console.log(`  - 下拉3 [场景专题]: 3 组场景分流 (${seededNav.topicStreams.map((s) => `${s.title}[${s.items.length}]`).join(' | ')})`);
console.log(`  - 下拉4 [同档对决]: 上层 #1 环球梯基准 (${seededNav.championPairs.length}组) + 下层主力交叉对照 (${seededNav.crossPairs.length}组, seed+401 重排)`);
console.log(`  - 下拉5 [技术文库]: 2x2 独立工作流卡片 (${wfCounts.join('+')} = 24篇, 破除 12+6+6 同构, 渲染区块=${verifiedWorkflowBlocks})`);
for (const sampleRoute of [
  '/',
  '/ranking/',
  '/ranking/overall/',
  '/ranking/dedicated/',
  '/ranking/budget/',
  '/ranking/annual/',
  '/ranking/high-traffic/',
  '/ranking/backup-once/',
  '/tier-list/',
  '/tier-list/tier-one/',
  '/tier-list/tier-two/',
  '/tier-list/tier-three/',
  '/providers/',
  '/database/',
  '/compare/',
  '/compare/huanqiuti-vs-dalaoyun/',
  '/recommend/',
  '/recommend/iepl/',
  '/reviews/huanqiuti/',
  '/guides/',
  '/guides/mofa-latency-stability-2027/',
  '/clients/',
  '/clients/clash-verge-rule-routing-2027/',
  '/issues/',
  '/issues/pitfall-avoidance-methodology-2027/',
  '/about/',
  '/methodology/',
  '/search/',
]) {
  const relHtml = path.relative(ROOT_DIR, resolveDistTarget(sampleRoute)).replace(/\\/g, '/');
  console.log(`  - ${sampleRoute.padEnd(42)} -> ${relHtml} (存在=${fs.existsSync(resolveDistTarget(sampleRoute))})`);
}
