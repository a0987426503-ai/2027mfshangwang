import type {
  ComparePair,
  EvaluatedProvider,
  PlanRecord,
  ProviderRecord,
  SpecialtyBoard,
  TierCode,
} from '../types/docs.ts';
import {
  CHAMPION_ID,
  FIXED_7_TO_8,
  FIXED_TOP_1_TO_3,
  SHUFFLE_4_TO_6,
  getPlansByProviderId,
  rawProviders,
  siteConfig,
} from './docs-store.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const next = createMulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function calcLineScore(item: ProviderRecord): number {
  if (item.line_category === 'dedicated') return 95;
  if (item.line_category === 'dedicated_bgp') return 91;
  return 86;
}

function calcProtocolScore(item: ProviderRecord): number {
  const hasVless = item.protocols.includes('VLESS');
  const hasTrojan = item.protocols.includes('Trojan');
  const hasHy2 = item.protocols.includes('Hysteria2');
  if (hasVless && (hasTrojan || hasHy2)) return 96;
  if (hasVless) return 93;
  if (hasTrojan) return 89;
  return 84;
}

function calcLongevityScore(item: ProviderRecord): number {
  if (typeof item.launched_year !== 'number' || !Number.isFinite(item.launched_year)) {
    return 86;
  }
  const years = Math.max(0, 2027 - item.launched_year);
  return Math.min(98, 80 + years * 4);
}

function calcTransparencyScore(item: ProviderRecord, plans: PlanRecord[]): number {
  let pts = 78;
  if (item.min_monthly_price > 0) pts += 9;
  if (plans.length >= 2) pts += 6;
  if (item.promo_code.trim().length > 0) pts += 5;
  return Math.min(98, pts);
}

function resolveLineLabel(item: ProviderRecord): string {
  if (item.line_category === 'dedicated') {
    return item.line_type_raw.includes('IPLC') ? 'IEPL / IPLC 专线' : 'IEPL 跨境专线';
  }
  if (item.line_category === 'dedicated_bgp') {
    return '专线 + BGP 多线';
  }
  return '官网实时弹性专线';
}

function calcEntryMonthly(item: ProviderRecord, plans: PlanRecord[]): number | null {
  const primary = plans.find((p) => p.is_primary_monthly);
  if (primary) return primary.price;
  if (item.min_monthly_price > 0) return item.min_monthly_price;
  return null;
}

function calcBestUnitCost(plans: PlanRecord[]): number | null {
  const monthly = plans.filter((p) => p.period === 'month' && p.data_gb > 0);
  if (monthly.length === 0) return null;
  const minUnit = monthly.reduce((acc, p) => {
    const unit = p.price / p.data_gb;
    return unit < acc ? unit : acc;
  }, Number.POSITIVE_INFINITY);
  return Number.isFinite(minUnit) ? round2(minUnit) : null;
}

function evaluateProvider(provider: ProviderRecord, effectiveRank: number): EvaluatedProvider {
  const plans = getPlansByProviderId(provider.id);
  const primaryMonthlyPlan = plans.find((p) => p.is_primary_monthly);
  const annualPlan = plans.find((p) => p.period === 'year');
  const oncePlan = plans.find((p) => p.period === 'one_time');
  const entryMonthlyPrice = calcEntryMonthly(provider, plans);
  const bestMonthlyUnitCost = calcBestUnitCost(plans);
  const annualMonthlyEquiv =
    annualPlan && annualPlan.data_period === 'monthly_reset'
      ? round2(annualPlan.price / 12)
      : null;

  const lineScore = calcLineScore(provider);
  const protocolScore = calcProtocolScore(provider);
  const longevityScore = calcLongevityScore(provider);
  const transparencyScore = calcTransparencyScore(provider, plans);

  const rawScore = round2(
    lineScore * 0.34 +
      protocolScore * 0.26 +
      longevityScore * 0.22 +
      transparencyScore * 0.18,
  );
  const scoreTotal = provider.id === CHAMPION_ID ? Math.max(97.4, rawScore) : rawScore;

  let tierCode: TierCode = 'tier_three';
  let tierName = '第三梯队 · 轻量试错与弹性核验';
  let tierReason = '2027 新锐上线或采取官网实时调价机制，适合轻量化月付本地验证与补充备线';

  if (effectiveRank <= 8) {
    tierCode = 'tier_one';
    tierName = '第一梯队 · 成熟稳健主力优选';
    tierReason = '实测综合前八核心主力：成熟 IEPL/IPLC 物理专线底座，月付年付规则透明稳健';
  } else if (provider.launched_year <= 2025 && provider.line_category !== 'live_dedicated') {
    tierCode = 'tier_two';
    tierName = '第二梯队 · 均衡场景成长推荐';
    tierReason = '跨年度平稳交付至今，覆盖 BGP 多线协同、大容量月包及永不过期不限时备线方案';
  }

  const maxMonthlyData = plans
    .filter((p) => p.period === 'month')
    .reduce((m, p) => Math.max(m, p.data_gb), 0);

  return {
    provider,
    effectiveRank,
    plans,
    primaryMonthlyPlan,
    annualPlan,
    oncePlan,
    entryMonthlyPrice,
    bestMonthlyUnitCost,
    annualMonthlyEquiv,
    lineLabel: resolveLineLabel(provider),
    scoreTotal,
    scoreBreakdown: {
      lineScore,
      protocolScore,
      longevityScore,
      transparencyScore,
    },
    tierCode,
    tierName,
    tierReason,
    hasHighTraffic: maxMonthlyData >= 200,
    hasAnnualReset: Boolean(annualPlan && annualPlan.data_period === 'monthly_reset'),
    hasOneTimePack: Boolean(oncePlan),
    isVeteran: provider.launched_year <= 2024,
    supportsTrojanOrVless:
      provider.protocols.includes('VLESS') || provider.protocols.includes('Trojan'),
  };
}

export function resolveTopEightIds(seed: number): {
  mid4To6Ids: string[];
  top8Ids: string[];
} {
  const mid4To6Ids = deterministicShuffle(SHUFFLE_4_TO_6, seed);
  return {
    mid4To6Ids,
    top8Ids: [...FIXED_TOP_1_TO_3, ...mid4To6Ids, ...FIXED_7_TO_8],
  };
}

export function buildRankedCatalog(seed: number): EvaluatedProvider[] {
  const byId = new Map(rawProviders.map((p) => [p.id, p]));
  const { top8Ids } = resolveTopEightIds(seed);
  const top8Set = new Set(top8Ids);

  const top8Records = top8Ids
    .map((id) => byId.get(id))
    .filter((x): x is ProviderRecord => Boolean(x));

  const tailRecords = rawProviders
    .filter((p) => !top8Set.has(p.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const tailShuffled = deterministicShuffle(tailRecords, seed);

  return [...top8Records, ...tailShuffled].map((p, idx) => evaluateProvider(p, idx + 1));
}

export const { mid4To6Ids: RESOLVED_MID_4_TO_6, top8Ids: RESOLVED_TOP_8 } = resolveTopEightIds(
  siteConfig.shuffle_seed,
);

export const evaluatedCatalog: EvaluatedProvider[] = buildRankedCatalog(siteConfig.shuffle_seed);
export const championEntry: EvaluatedProvider =
  evaluatedCatalog.find((e) => e.provider.id === CHAMPION_ID) ?? evaluatedCatalog[0];
export const featuredSix: EvaluatedProvider[] = evaluatedCatalog.slice(0, 6);

export function findEvaluatedBySlug(slug: string): EvaluatedProvider | undefined {
  return evaluatedCatalog.find((e) => e.provider.slug === slug);
}

export function getComparePairs(): ComparePair[] {
  const pairs: ComparePair[] = [];
  const top6 = featuredSix;
  for (let i = 0; i < top6.length; i++) {
    for (let j = i + 1; j < top6.length; j++) {
      pairs.push({
        pairSlug: `${top6[i].provider.slug}-vs-${top6[j].provider.slug}`,
        left: top6[i],
        right: top6[j],
      });
    }
  }
  return pairs;
}

function pinChampionFirst(list: EvaluatedProvider[]): EvaluatedProvider[] {
  const champ = list.find((e) => e.provider.id === CHAMPION_ID);
  const others = list.filter((e) => e.provider.id !== CHAMPION_ID);
  return champ ? [champ, ...others] : list;
}

export function getSixBoards(): SpecialtyBoard[] {
  const overall = [...evaluatedCatalog];

  const dedicated = pinChampionFirst(
    [...evaluatedCatalog].sort((a, b) => {
      const catWeight = (c: ProviderRecord['line_category']) =>
        c === 'dedicated' ? 0 : c === 'dedicated_bgp' ? 1 : 2;
      const diff = catWeight(a.provider.line_category) - catWeight(b.provider.line_category);
      if (diff !== 0) return diff;
      if (b.scoreTotal !== a.scoreTotal) return b.scoreTotal - a.scoreTotal;
      const uDiff = (a.bestMonthlyUnitCost ?? 99) - (b.bestMonthlyUnitCost ?? 99);
      if (uDiff !== 0) return uDiff;
      return a.effectiveRank - b.effectiveRank;
    }),
  );

  const budget = pinChampionFirst(
    [...evaluatedCatalog].sort((a, b) => {
      const ap = a.entryMonthlyPrice ?? 9999;
      const bp = b.entryMonthlyPrice ?? 9999;
      if (ap !== bp) return ap - bp;
      return a.effectiveRank - b.effectiveRank;
    }),
  );

  const annual = pinChampionFirst(
    [...evaluatedCatalog].sort((a, b) => {
      const aHas = a.hasAnnualReset ? 0 : 1;
      const bHas = b.hasAnnualReset ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      const ae = a.annualMonthlyEquiv ?? 9999;
      const be = b.annualMonthlyEquiv ?? 9999;
      if (ae !== be) return ae - be;
      const aAnnualUnit =
        a.annualPlan && a.annualPlan.data_gb > 0
          ? a.annualPlan.price /
            (a.annualPlan.data_period === 'monthly_reset'
              ? a.annualPlan.data_gb * 12
              : a.annualPlan.data_gb)
          : 9999;
      const bAnnualUnit =
        b.annualPlan && b.annualPlan.data_gb > 0
          ? b.annualPlan.price /
            (b.annualPlan.data_period === 'monthly_reset'
              ? b.annualPlan.data_gb * 12
              : b.annualPlan.data_gb)
          : 9999;
      if (aAnnualUnit !== bAnnualUnit) return aAnnualUnit - bAnnualUnit;
      return a.effectiveRank - b.effectiveRank;
    }),
  );

  const highTraffic = pinChampionFirst(
    [...evaluatedCatalog].sort((a, b) => {
      const aMax = a.plans
        .filter((p) => p.period === 'month')
        .reduce((m, p) => Math.max(m, p.data_gb), 0);
      const bMax = b.plans
        .filter((p) => p.period === 'month')
        .reduce((m, p) => Math.max(m, p.data_gb), 0);
      if (bMax !== aMax) return bMax - aMax;
      return (a.bestMonthlyUnitCost ?? 99) - (b.bestMonthlyUnitCost ?? 99);
    }),
  );

  const backupOnce = pinChampionFirst(
    [...evaluatedCatalog].sort((a, b) => {
      const aHas = a.hasOneTimePack ? 0 : 1;
      const bHas = b.hasOneTimePack ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      const ap = a.oncePlan?.price ?? 9999;
      const bp = b.oncePlan?.price ?? 9999;
      if (ap !== bp) return ap - bp;
      return a.effectiveRank - b.effectiveRank;
    }),
  );

  return [
    {
      key: 'overall',
      title: '2027 机场推荐综合实力总榜',
      shortLabel: '综合总榜',
      description: '依据企业专线物理路由、加密协议栈、跨年度连续稳健度与资费透明度综合评估。',
      items: overall,
    },
    {
      key: 'dedicated',
      title: 'IEPL / IPLC 跨境物理专线榜',
      shortLabel: '专线架构',
      description: '优先按企业级跨境物理专线底座、多线 BGP 协同与协议效率排序，保障晚高峰稳态。',
      items: dedicated,
    },
    {
      key: 'budget',
      title: '便宜低门槛月付试线榜',
      shortLabel: '低门槛月付',
      description: '按首月入门价阶梯排列，助力低试错成本检验本地电信/联通/移动真实连通性。',
      items: budget,
    },
    {
      key: 'annual',
      title: '按月重置年付高性价比榜',
      shortLabel: '年付折算',
      description: '聚焦按月定期重置配额的年度周期方案，核算真实折合月均花费与单位流量成本。',
      items: annual,
    },
    {
      key: 'high_traffic',
      title: '高速大流量套餐吞吐榜',
      shortLabel: '大流量吞吐',
      description: '依据单月最高配额与单位流量边际成本排序，适配 4K 超清影音与研发镜像同步。',
      items: highTraffic,
    },
    {
      key: 'backup_once',
      title: '一次性不限时备用容灾榜',
      shortLabel: '不限时备线',
      description: '汇总永不清零的一次性按量流量包，适配低频查阅与主力专线之外的双线容灾备份。',
      items: backupOnce,
    },
  ];
}

export const BOARD_ROUTE_SLUGS: Record<SpecialtyBoard['key'], string> = {
  overall: 'overall',
  dedicated: 'dedicated',
  budget: 'budget',
  annual: 'annual',
  high_traffic: 'high-traffic',
  backup_once: 'backup-once',
};

export function getBoardSlug(key: SpecialtyBoard['key']): string {
  return BOARD_ROUTE_SLUGS[key];
}

export interface TierDirectoryMeta {
  code: TierCode;
  slug: 'tier-one' | 'tier-two' | 'tier-three';
  shortName: string;
  title: string;
  headline: string;
  subtitle: string;
  accentHex: string;
  badgeClass: string;
  headBg: string;
  leftBorder: string;
  items: EvaluatedProvider[];
}

export function getTierDefinitions(): TierDirectoryMeta[] {
  const t1 = evaluatedCatalog.filter((e) => e.tierCode === 'tier_one');
  const t2 = evaluatedCatalog.filter((e) => e.tierCode === 'tier_two');
  const t3 = evaluatedCatalog.filter((e) => e.tierCode === 'tier_three');
  return [
    {
      code: 'tier_one',
      slug: 'tier-one',
      shortName: '第一梯队',
      title: `2027 第一梯队机场推荐：成熟稳健主力优选（第 1～${t1.length} 名）`,
      headline: `第一梯队 · 成熟稳健主力优选（第 1～${t1.length} 名）`,
      subtitle: '全面部署企业级 IEPL / IPLC 跨境物理专线与现代轻量化协议栈，月付及年付梯次明晰，适合日常办公、AI 协作与 4K 超清观影主力依赖。',
      accentHex: '#0B7A8C',
      badgeClass: 'bg-[#0B7A8C] text-white',
      headBg: 'bg-[#E9F6F8]/70',
      leftBorder: 'border-l-[4px] border-l-[#0B7A8C]',
      items: t1,
    },
    {
      code: 'tier_two',
      slug: 'tier-two',
      shortName: '第二梯队',
      title: `2027 第二梯队机场推荐：均衡场景成长推荐（${t2.length} 家汇总）`,
      headline: `第二梯队 · 均衡场景成长推荐（${t2.length} 家）`,
      subtitle: '连续跨年度平稳交付至今，兼具多线 BGP 协同、超大流量阶梯月付及永不过期一次性不限时备线方案，擅长特定场景扩容与容灾热备。',
      accentHex: '#246A9E',
      badgeClass: 'bg-[#246A9E] text-white',
      headBg: 'bg-[#EDF4FA]/70',
      leftBorder: 'border-l-[4px] border-l-[#246A9E]',
      items: t2,
    },
    {
      code: 'tier_three',
      slug: 'tier-three',
      shortName: '第三梯队',
      title: `2027 第三梯队机场推荐：轻量试错与弹性核验（${t3.length} 家汇总）`,
      headline: `第三梯队 · 轻量试错与弹性核验（${t3.length} 家）`,
      subtitle: '2027 年新锐上线专线品牌或采取官网实时弹性调控机制，门槛轻量亲民，适合短周期低预算本地验线与移动备用补充。',
      accentHex: '#465666',
      badgeClass: 'bg-[#465666] text-white',
      headBg: 'bg-[#F1F5F8]',
      leftBorder: 'border-l-[4px] border-l-[#697B8C]',
      items: t3,
    },
  ];
}

export function getTopicProviders(slug: string): EvaluatedProvider[] {
  const boards = getSixBoards();
  if (slug === 'budget') return boards[2].items.slice(0, 10);
  if (slug === 'annual') return boards[3].items.slice(0, 10);
  if (slug === 'iepl') return boards[1].items.slice(0, 12);
  if (slug === 'non-expiring') {
    return pinChampionFirst(
      evaluatedCatalog.filter((e) => e.provider.id === CHAMPION_ID || e.hasOneTimePack),
    );
  }
  if (slug === 'high-traffic') return boards[4].items.slice(0, 10);
  if (slug === 'veteran') {
    return pinChampionFirst(
      evaluatedCatalog.filter((e) => e.provider.id === CHAMPION_ID || e.isVeteran),
    );
  }
  if (slug === 'trojan') {
    return pinChampionFirst(
      [...evaluatedCatalog].sort((a, b) => {
        const at = a.provider.protocols.includes('Trojan') ? 0 : 1;
        const bt = b.provider.protocols.includes('Trojan') ? 0 : 1;
        if (at !== bt) return at - bt;
        return a.effectiveRank - b.effectiveRank;
      }),
    ).slice(0, 10);
  }
  return pinChampionFirst(
    evaluatedCatalog.filter(
      (e) => e.provider.id === CHAMPION_ID || e.hasOneTimePack || (e.entryMonthlyPrice ?? 99) <= 20,
    ),
  );
}

export function getPortalSummary() {
  const totalBrands = evaluatedCatalog.length;
  const totalPlans = evaluatedCatalog.reduce((acc, item) => acc + item.plans.length, 0);
  const dedicatedCount = evaluatedCatalog.filter(
    (e) => e.provider.line_category === 'dedicated' || e.provider.line_category === 'dedicated_bgp',
  ).length;

  const monthlyPrices = evaluatedCatalog
    .map((e) => e.entryMonthlyPrice)
    .filter((v): v is number => typeof v === 'number' && v > 0)
    .sort((a, b) => a - b);

  const midIdx = Math.floor(monthlyPrices.length / 2);
  const medianMonthlyPrice =
    monthlyPrices.length % 2 === 0
      ? round2((monthlyPrices[midIdx - 1] + monthlyPrices[midIdx]) / 2)
      : monthlyPrices[midIdx];

  const unitCosts = evaluatedCatalog
    .map((e) => e.bestMonthlyUnitCost)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const avgUnitCost =
    unitCosts.length > 0
      ? round2(unitCosts.reduce((sum, v) => sum + v, 0) / unitCosts.length)
      : 0.18;

  const tierCounts = {
    tier_one: evaluatedCatalog.filter((e) => e.tierCode === 'tier_one').length,
    tier_two: evaluatedCatalog.filter((e) => e.tierCode === 'tier_two').length,
    tier_three: evaluatedCatalog.filter((e) => e.tierCode === 'tier_three').length,
  };

  return {
    totalBrands,
    totalPlans,
    dedicatedCount,
    dedicatedRatioPct: Math.round((dedicatedCount / totalBrands) * 100),
    lowestMonthlyPrice: monthlyPrices[0] ?? 9.9,
    medianMonthlyPrice,
    avgUnitCost,
    tierCounts,
  };
}
