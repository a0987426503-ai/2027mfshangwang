import brandsJson from '../data/brands.json' with { type: 'json' };
import clientsJson from '../data/clients.json' with { type: 'json' };
import issuesJson from '../data/issues.json' with { type: 'json' };
import plansJson from '../data/plans.json' with { type: 'json' };
import postsJson from '../data/posts.json' with { type: 'json' };
import siteJson from '../data/site.json' with { type: 'json' };
import topicsJson from '../data/topics.json' with { type: 'json' };
import tutorialsJson from '../data/tutorials.json' with { type: 'json' };
import type {
  GuideArticleDoc,
  PlanRecord,
  ProviderRecord,
  SiteConfig,
  TopicRecord,
} from '../types/docs.ts';

export const siteConfig = siteJson as SiteConfig;
export const rawProviders = brandsJson as ProviderRecord[];
export const rawPlans = plansJson as PlanRecord[];
export const rawTopics = topicsJson as TopicRecord[];

export const deepGuides = postsJson as GuideArticleDoc[];
export const practiceTutorials = tutorialsJson as GuideArticleDoc[];
export const combinedGuides: GuideArticleDoc[] = [...deepGuides, ...practiceTutorials];
export const clientManuals = clientsJson as GuideArticleDoc[];
export const issueManuals = issuesJson as GuideArticleDoc[];

export const CHAMPION_ID = 'huanqiuti';
export const FIXED_TOP_1_TO_3 = ['huanqiuti', 'dalaoyun', 'yunjixiexian'] as const;
export const SHUFFLE_4_TO_6 = ['shenxingjiasu', 'liulianyuan', 'shandianshu'] as const;
export const FIXED_7_TO_8 = ['jilian', 'guangsuyun'] as const;

export interface IndexedArticleItem {
  group: 'guide' | 'tutorial' | 'client' | 'issue';
  groupLabel: string;
  route: string;
  doc: GuideArticleDoc;
}

export const allTwentyFourArticles: IndexedArticleItem[] = [
  ...deepGuides.map((doc) => ({
    group: 'guide' as const,
    groupLabel: '架构深度评测',
    route: `/guides/${doc.slug}/`,
    doc,
  })),
  ...practiceTutorials.map((doc) => ({
    group: 'tutorial' as const,
    groupLabel: '实操配置文档',
    route: `/guides/${doc.slug}/`,
    doc,
  })),
  ...clientManuals.map((doc) => ({
    group: 'client' as const,
    groupLabel: '客户端调优文档',
    route: `/clients/${doc.slug}/`,
    doc,
  })),
  ...issueManuals.map((doc) => ({
    group: 'issue' as const,
    groupLabel: '故障排查手册',
    route: `/issues/${doc.slug}/`,
    doc,
  })),
];

export function getPlansByProviderId(providerId: string): PlanRecord[] {
  return rawPlans.filter((p) => p.brand_id === providerId);
}
