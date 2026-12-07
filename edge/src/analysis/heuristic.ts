import type {
  AnalyzerInput,
  AnalyzerOutput,
  ReviewAnalyzer,
  ReviewTopic,
  Sentiment,
} from './types';

/**
 * 关键词 + 星级先验的本地情感/主题判定。
 *
 * 不依赖任何外部模型：既能作为默认分析器直接用，也能在接入 Workers AI / Claude
 * 之前作为兜底（外部调用失败时回落到这里，避免整批评论卡在未分析状态）。
 */

const STRONG_NEGATIVE = [
  '崩溃',
  '闪退',
  '卡死',
  '打不开',
  '用不了',
  '不能用',
  '无法使用',
  '垃圾',
  '差评',
  '骗钱',
  '退款',
  '卸载',
  '太难用',
  '难用',
  'bug',
  'bugs',
  'crash',
  'crashes',
  'crashed',
  'freeze',
  'freezes',
  'broken',
  'useless',
  'terrible',
  'worst',
  'scam',
  'unusable',
];

const STRONG_POSITIVE = [
  '好用',
  '很好',
  '很棒',
  '喜欢',
  '优秀',
  '推荐',
  '满意',
  '感谢',
  '完美',
  '流畅',
  '漂亮',
  'great',
  'excellent',
  'awesome',
  'perfect',
  'love',
  'helpful',
  'recommend',
  'fantastic',
];

/** 抱怨但不至于“炸”的词，权重小，单独出现不会把中性评论判成负面。 */
const MILD_NEGATIVE = ['广告', '收费', '订阅', '有点贵', '贵', 'ads', 'advertisement', 'paywall'];

const CONTRAST_MARKERS = ['但是', '但', '不过', '就是', '只是', '然而', 'but', 'however', 'though'];

const TOPIC_KEYWORDS: Record<Exclude<ReviewTopic, 'other'>, string[]> = {
  bugs: [
    '崩溃',
    '闪退',
    '报错',
    '错误',
    '卡死',
    '打不开',
    'bug',
    'bugs',
    'crash',
    'crashes',
    'crashed',
    'freeze',
    'freezes',
    'error',
    'broken',
  ],
  performance: ['卡顿', '很慢', '加载慢', '耗电', '发热', 'lag', 'slow', 'sluggish', 'battery'],
  ui: ['界面', '设计', '布局', '丑', '漂亮', '美观', '好看', 'design', 'interface', 'layout', 'ugly', 'beautiful'],
  features: ['功能', '缺少', '希望增加', '建议增加', '不支持', 'feature', 'features', 'missing', 'wish'],
  pricing: ['订阅', '收费', '价格', '退款', '会员', '太贵', 'subscription', 'refund', 'expensive', 'price', 'paywall'],
  ads: ['广告', 'ads', 'advertisement'],
  support: ['客服', '售后', '没人回复', 'support', 'customer service', 'no reply'],
  account: ['登录', '注册', '账号', '密码', 'login', 'sign in', 'password', 'account'],
  content: ['内容', '资料', '数据', 'content', 'data'],
};

const NEGATIVE_WEIGHT = 0.4;
const POSITIVE_WEIGHT = 0.25;
const MILD_WEIGHT = 0.2;
const NEGATIVE_CAP = 0.8;
const POSITIVE_CAP = 0.5;
const MILD_CAP = 0.4;
const NEGATIVE_THRESHOLD = -0.4;
const POSITIVE_THRESHOLD = 0.4;

function countHits(text: string, words: string[]): number {
  let hits = 0;
  for (const word of words) {
    if (text.includes(word)) hits += 1;
  }
  return hits;
}

function detectTopics(text: string): ReviewTopic[] {
  const scored: Array<{ topic: ReviewTopic; hits: number }> = [];
  for (const [topic, words] of Object.entries(TOPIC_KEYWORDS) as Array<
    [Exclude<ReviewTopic, 'other'>, string[]]
  >) {
    const hits = countHits(text, words);
    if (hits > 0) scored.push({ topic, hits });
  }
  scored.sort((a, b) => b.hits - a.hits);
  return scored.slice(0, 3).map((item) => item.topic);
}

function classify(sentiment: Sentiment, score: number, topics: ReviewTopic[]): AnalyzerOutput {
  return { sentiment, score: Math.round(score * 100) / 100, topics };
}

function analyzeOne(input: AnalyzerInput): AnalyzerOutput {
  const text = `${input.title ?? ''} ${input.content ?? ''}`.toLowerCase().trim();
  if (!text) {
    if (input.rating >= 4) return classify('positive', 0.5, []);
    if (input.rating <= 2) return classify('negative', -0.5, []);
    return classify('neutral', 0, []);
  }

  const ratingPrior = input.rating <= 2 ? -0.6 : input.rating >= 4 ? 0.3 : 0;
  const negatives = Math.min(countHits(text, STRONG_NEGATIVE) * NEGATIVE_WEIGHT, NEGATIVE_CAP);
  const mild = Math.min(countHits(text, MILD_NEGATIVE) * MILD_WEIGHT, MILD_CAP);
  let positives = Math.min(countHits(text, STRONG_POSITIVE) * POSITIVE_WEIGHT, POSITIVE_CAP);
  // “很好用，但是广告太多” 这类转折句里，正面词不足以单独把结论翻成正向。
  if (positives > 0 && CONTRAST_MARKERS.some((marker) => text.includes(marker))) {
    positives = positives / 2;
  }

  const score = ratingPrior + positives - negatives - mild;
  const topics = detectTopics(text);
  if (score <= NEGATIVE_THRESHOLD) return classify('negative', score, topics);
  if (score >= POSITIVE_THRESHOLD) return classify('positive', score, topics);
  return classify('neutral', score, topics);
}

export const heuristicAnalyzer: ReviewAnalyzer = {
  version: 'heuristic-v1',
  async analyze(inputs) {
    return inputs.map(analyzeOne);
  },
};
