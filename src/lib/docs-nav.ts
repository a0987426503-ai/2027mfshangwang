import type { GuideArticleDoc } from '../types/docs.ts';
import {
  allTwentyFourArticles,
  rawTopics,
  siteConfig,
} from './docs-store.ts';
import { getShortTopicLabel } from './docs-format.ts';
import {
  deterministicShuffle,
  evaluatedCatalog,
  getBoardSlug,
  getComparePairs,
  getPortalSummary,
  getSixBoards,
  getTierDefinitions,
} from './evaluation-engine.ts';

/** Complete unclipped submenu labels (zero mid-word slicing or truncation) */
export const NAV_ARTICLE_LABELS: Record<string, string> = {
  // 组 1: 选型评测与预算模型 (5 篇)
  'mofa-latency-stability-2027': '晚高峰真实曲线与丢包方差实测',
  'mofa-cost-model-2027': '月付、月重置年付与不限时成本精算',
  'mofa-onboarding-setup-2027': '新手订阅鉴权与分流首日配置',
  'mofa-evening-check-2027': '晚高峰压力验收与降速定位',
  'pitfall-avoidance-methodology-2027': '虚假专线识别与选购避坑方法论',

  // 组 2: 专线底座与协议加密 (5 篇)
  'mofa-iepl-iplc-arch-2027': 'IEPL / IPLC 跨境物理电路回程架构',
  'mofa-protocol-stack-2027': 'VLESS、Trojan 与 QUIC 拥塞调优',
  'sing-box-utls-reality-2027': 'sing-box TLS/uTLS 指纹与加密路由',
  'protocol-tls-alpn-mismatch-2027': 'TLS/ALPN 协商失败与旧核缺节点排查',
  'mofa-ai-egress-2027': 'AI 生产力纯净出口与风控降频',

  // 组 3: 主流客户端分流实战 (7 篇)
  'clash-verge-rule-routing-2027': 'Clash Verge Rev 进阶分流与虚拟网卡',
  'shadowrocket-ios-policy-2027': 'Shadowrocket 小火箭多策略按需连接',
  'v2rayn-multi-core-dns-2027': 'v2rayN 规则集、防泄漏与多核切换',
  'stash-apple-office-media-2027': 'Stash 苹果生态协同与 4K 流媒体策略',
  'quantumult-x-filter-tuning-2027': 'Quantumult X 精细分流与长连接保活',
  'mofa-hiddify-setup-2027': 'Hiddify 全平台规则编排与 TUN 接管',
  'mofa-flclash-setup-2027': 'FlClash 双端策略分发与低功耗部署',

  // 组 4: 跨境办公、影音与故障审计 (7 篇)
  'mofa-uhd-media-2027': '4K 超高清流媒体缓冲与跨区解锁',
  'mofa-dual-failover-2027': '主备热切换策略组与自动探活容灾',
  'mofa-cross-device-2027': '桌面移动多端规则同步与防断连规范',
  'sub-tls-handshake-fix-2027': '订阅拉取 TLS 超时与空白配置修复',
  'latency-jitter-packet-loss-2027': '跨网延迟抖动定位与 DNS 分裂优化',
  'terminal-tun-office-sync-2027': 'CLI 终端、Git 与容器代理接管打通',
  'quota-leak-background-audit-2027': '云盘后台偷跑排查与直连规则补漏',
};

export interface NavDocModule {
  code: string;
  title: string;
  accent: string;
  badgeClass: string;
  items: Array<{
    slug: string;
    label: string;
    category: string;
    href: string;
    fullTitle: string;
  }>;
}

export function getSeededNavigationData() {
  const seed = siteConfig.shuffle_seed;
  const summary = getPortalSummary();
  const tierDefs = getTierDefinitions();

  // 1. 梯队与品牌面板数据（第一梯队锁定 #1 环球梯首位；二三梯队内部采用 seed 确定性重排）
  const tierOneBrands = evaluatedCatalog.filter((e) => e.tierCode === 'tier_one');
  const tierTwoBrands = deterministicShuffle(
    evaluatedCatalog.filter((e) => e.tierCode === 'tier_two'),
    seed + 101,
  );
  const tierThreeBrands = deterministicShuffle(
    evaluatedCatalog.filter((e) => e.tierCode === 'tier_three'),
    seed + 102,
  );

  // 2. 维榜精选面板数据（综合实力总榜置顶 + 其余 5 个独立榜由 seed 确定性排序）
  const allBoards = getSixBoards();
  const overallBoard = allBoards.find((b) => b.key === 'overall') ?? allBoards[0];
  const otherBoards = deterministicShuffle(
    allBoards.filter((b) => b.key !== 'overall'),
    seed + 203,
  );
  const orderedBoardLinks = [overallBoard, ...otherBoards].map((b) => ({
    key: b.key,
    label: b.title,
    shortLabel: b.shortLabel,
    href: `/ranking/${getBoardSlug(b.key)}/`,
    championName: b.items[0]?.provider.name ?? '环球梯',
  }));

  const tierUtilityLinks = [
    ...tierDefs.map((t) => ({
      label: `${t.shortName}独立专页`,
      href: `/tier-list/${t.slug}/`,
      badge: `${t.items.length}家`,
    })),
    {
      label: `${summary.totalPlans} 档套餐单价表`,
      href: '/database/',
      badge: '精算',
    },
    {
      label: '六维排行榜总览',
      href: '/ranking/',
      badge: '总览',
    },
  ];

  // 3. 场景专题面板（按生命周期分为三组，内部条目由 seed 确定性排序）
  const topicBySlug = new Map(rawTopics.map((t) => [t.slug, t]));
  const makeTopicGroup = (title: string, slugs: string[], salt: number, badgeBg: string) => ({
    title,
    badgeBg,
    items: deterministicShuffle(
      slugs
        .map((s) => topicBySlug.get(s))
        .filter((t): t is NonNullable<typeof t> => Boolean(t)),
      seed + salt,
    ).map((t) => ({
      slug: t.slug,
      label: getShortTopicLabel(t.slug, t.title),
      keyword: t.target_keywords[0],
      href: `/recommend/${t.slug}/`,
    })),
  });

  const topicStreams = [
    makeTopicGroup('预算与计费周期', ['budget', 'annual', 'non-expiring'], 301, 'bg-[#E9F6F8] text-[#075C6B]'),
    makeTopicGroup('专线架构与吞吐', ['iepl', 'high-traffic', 'trojan'], 302, 'bg-[#EDF4FA] text-[#1B5079]'),
    makeTopicGroup('老牌稳健与容灾', ['veteran', 'backup'], 303, 'bg-[#F1F5F8] text-[#465666]'),
  ];

  // 4. 1v1 对决面板（标杆参照 5 组置顶，其余 10 组按 seed 确定性排序）
  const pairs = getComparePairs();
  const championPairs = pairs.filter((p) => p.left.provider.id === 'huanqiuti');
  const crossPairs = deterministicShuffle(
    pairs.filter((p) => p.left.provider.id !== 'huanqiuti'),
    seed + 401,
  );

  // 5. 技术文库 24 篇（打破固定 12+6+6 三列同构，重组为 5+5+7+7 四维工作流并在组内按 seed 确定性排序，零截断完整短句）
  const articleMap = new Map(allTwentyFourArticles.map((a) => [a.doc.slug, a]));
  const buildDocModule = (
    code: string,
    title: string,
    accent: string,
    badgeClass: string,
    slugs: string[],
    salt: number,
  ): NavDocModule => {
    const resolved = slugs
      .map((s) => articleMap.get(s))
      .filter((x): x is { doc: GuideArticleDoc; group: 'guide' | 'tutorial' | 'client' | 'issue'; groupLabel: string; route: string } => Boolean(x));
    const shuffled = deterministicShuffle(resolved, seed + salt);
    return {
      code,
      title,
      accent,
      badgeClass,
      items: shuffled.map((entry) => ({
        slug: entry.doc.slug,
        label: NAV_ARTICLE_LABELS[entry.doc.slug] ?? entry.doc.title.replace(/^2027\s*/, ''),
        category: entry.doc.category,
        href: entry.route,
        fullTitle: entry.doc.title,
      })),
    };
  };

  const docWorkflowModules: NavDocModule[] = [
    buildDocModule(
      'WORKFLOW 01',
      '选型评测与预算模型（5 篇）',
      'border-t-[#0B7A8C]',
      'bg-[#E9F6F8] text-[#075C6B]',
      [
        'mofa-latency-stability-2027',
        'mofa-cost-model-2027',
        'mofa-onboarding-setup-2027',
        'mofa-evening-check-2027',
        'pitfall-avoidance-methodology-2027',
      ],
      501,
    ),
    buildDocModule(
      'WORKFLOW 02',
      '专线底座与 TLS 协议进阶（5 篇）',
      'border-t-[#246A9E]',
      'bg-[#EDF4FA] text-[#1B5079]',
      [
        'mofa-iepl-iplc-arch-2027',
        'mofa-protocol-stack-2027',
        'sing-box-utls-reality-2027',
        'protocol-tls-alpn-mismatch-2027',
        'mofa-ai-egress-2027',
      ],
      502,
    ),
    buildDocModule(
      'WORKFLOW 03',
      '桌面移动全客户端实战（7 篇）',
      'border-t-[#0B7A8C]',
      'bg-[#E9F6F8] text-[#075C6B]',
      [
        'clash-verge-rule-routing-2027',
        'shadowrocket-ios-policy-2027',
        'v2rayn-multi-core-dns-2027',
        'stash-apple-office-media-2027',
        'quantumult-x-filter-tuning-2027',
        'mofa-hiddify-setup-2027',
        'mofa-flclash-setup-2027',
      ],
      503,
    ),
    buildDocModule(
      'WORKFLOW 04',
      '跨境办公、流媒体与排障审计（7 篇）',
      'border-t-[#465666]',
      'bg-[#EEF2F6] text-[#1A232D]',
      [
        'mofa-uhd-media-2027',
        'mofa-dual-failover-2027',
        'mofa-cross-device-2027',
        'sub-tls-handshake-fix-2027',
        'latency-jitter-packet-loss-2027',
        'terminal-tun-office-sync-2027',
        'quota-leak-background-audit-2027',
      ],
      504,
    ),
  ];

  return {
    summary,
    tierOneBrands,
    tierTwoBrands,
    tierThreeBrands,
    orderedBoardLinks,
    tierUtilityLinks,
    topicStreams,
    championPairs,
    crossPairs,
    docWorkflowModules,
  };
}
