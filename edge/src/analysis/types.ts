/** 评论分析：情感与主题。供应商无关的契约，具体实现见同目录下的 analyzer。 */
export const SENTIMENTS = ['positive', 'neutral', 'negative'] as const;
export type Sentiment = (typeof SENTIMENTS)[number];

export const REVIEW_TOPICS = [
  'bugs',
  'performance',
  'ui',
  'features',
  'pricing',
  'ads',
  'support',
  'account',
  'content',
  'other',
] as const;
export type ReviewTopic = (typeof REVIEW_TOPICS)[number];

export const TOPIC_LABELS: Record<ReviewTopic, string> = {
  bugs: '崩溃与报错',
  performance: '卡顿与性能',
  ui: '界面与设计',
  features: '功能需求',
  pricing: '价格与订阅',
  ads: '广告',
  support: '客服与售后',
  account: '账号与登录',
  content: '内容与数据',
  other: '其他',
};

export interface AnalyzerInput {
  rating: number;
  title?: string | null;
  content?: string | null;
}

export interface AnalyzerOutput {
  sentiment: Sentiment;
  /** -1（极负面）… 1（极正面）。 */
  score: number;
  topics: ReviewTopic[];
}

export interface ReviewAnalyzer {
  /** 落库到 `reviews.analysis_version`，换算法或换模型时必须变。 */
  readonly version: string;
  analyze(inputs: AnalyzerInput[]): Promise<AnalyzerOutput[]>;
}
