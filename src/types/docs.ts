export type TierCode = 'tier_one' | 'tier_two' | 'tier_three';

export interface SiteConfig {
  site_id: string;
  site_name: string;
  site_tagline: string;
  domain: string;
  base_url: string;
  language: string;
  default_year: number;
  edition_label: string;
  data_updated_at: string;
  shuffle_seed: number;
  telegram: {
    handle: string;
    url: string;
    label: string;
  };
  ui_meta: {
    nav_home_label: string;
    nav_ranking_label: string;
    hero_kicker: string;
    champion_heading: string;
    champion_subheading: string;
    disclosure_title: string;
  };
  disclosure: {
    neutrality_statement: string;
    affiliate_disclosure: string;
    risk_warning: string;
    footer_disclaimer: string;
  };
}

export interface ProviderRecord {
  id: string;
  slug: string;
  rank: number;
  name: string;
  featured: boolean;
  featured_order: number | null;
  affiliate_url: string;
  promo_code: string;
  launched_year: number;
  min_monthly_price: number;
  plans_summary: string;
  line_type_raw: string;
  line_category: 'dedicated' | 'dedicated_bgp' | 'live_dedicated';
  protocols_raw: string;
  protocols: string[];
  device_limit_type: string;
  client_support: string;
  refund_policy: string;
  data_updated_at: string;
  highlight_summary: string;
}

export interface PlanRecord {
  id: string;
  brand_id: string;
  name: string;
  period: 'month' | 'year' | 'one_time';
  price: number;
  currency: string;
  data_gb: number;
  data_period: 'monthly_reset' | 'annual_total' | 'lifetime_quota';
  is_primary_monthly: boolean;
  note: string;
}

export interface TopicRecord {
  id: string;
  slug: string;
  title: string;
  keyword_level: 'core' | 'secondary';
  target_keywords: string[];
  summary: string;
  updated_at: string;
}

export interface GuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  codeBlock?: {
    label: string;
    code: string;
  };
}

export interface GuideArticleDoc {
  id: string;
  slug: string;
  title: string;
  keyword_level: 'core' | 'secondary';
  category: string;
  target_keywords: string[];
  status: string;
  summary: string;
  core_takeaway: string;
  sections: GuideSection[];
  comparisonTable: {
    caption: string;
    headers: string[];
    rows: string[][];
  };
  faq: Array<{
    question: string;
    answer: string;
  }>;
  updated_at: string;
}

export interface EvaluatedProvider {
  provider: ProviderRecord;
  effectiveRank: number;
  plans: PlanRecord[];
  primaryMonthlyPlan?: PlanRecord;
  annualPlan?: PlanRecord;
  oncePlan?: PlanRecord;
  entryMonthlyPrice: number | null;
  bestMonthlyUnitCost: number | null;
  annualMonthlyEquiv: number | null;
  lineLabel: string;
  scoreTotal: number;
  scoreBreakdown: {
    lineScore: number;
    protocolScore: number;
    longevityScore: number;
    transparencyScore: number;
  };
  tierCode: TierCode;
  tierName: string;
  tierReason: string;
  hasHighTraffic: boolean;
  hasAnnualReset: boolean;
  hasOneTimePack: boolean;
  isVeteran: boolean;
  supportsTrojanOrVless: boolean;
}

export interface SpecialtyBoard {
  key: 'overall' | 'dedicated' | 'budget' | 'annual' | 'high_traffic' | 'backup_once';
  title: string;
  shortLabel: string;
  description: string;
  items: EvaluatedProvider[];
}

export interface ComparePair {
  pairSlug: string;
  left: EvaluatedProvider;
  right: EvaluatedProvider;
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface SectionAnchor {
  id: string;
  label: string;
}

export type JsonLdRecord = Record<string, unknown>;
