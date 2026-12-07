import type {
  AppMetaInput,
  AppMetaResult,
  DecryptedCredential,
  FetchReviewsInput,
  FetchReviewsResult,
  NormalizedReview,
  StoreReviewAdapter,
  ValidationResult,
} from './types';

const TEMPLATES = [
  { rating: 5, title: '非常好用', language: 'zh', author: '晨光' },
  { rating: 4, title: '整体不错', language: 'zh', author: '小林' },
  { rating: 2, title: '经常闪退', language: 'zh', author: 'Alex' },
  { rating: 1, title: '登录不上', language: 'zh', author: 'Tina' },
  { rating: 5, title: 'Great app', language: 'en', author: 'Chris' },
  { rating: 3, title: '一般', language: 'zh', author: '老王' },
  { rating: 4, title: 'Good', language: 'en', author: 'Dana' },
  { rating: 2, title: '广告太多', language: 'zh', author: '阿强' },
];
const VERSIONS = ['2.4.0', '2.3.2', '2.3.0', '2.2.1'];
const DEVICES = ['iPhone 15', 'Pixel 8', 'HUAWEI Mate60', 'iPhone 13'];
const COUNTRIES = ['US', 'CN', 'JP', 'DE'];
const OS_VERSIONS = ['17.4', '14', '4.2.0', '16.6'];
const TOTAL = 24;
const DAY_MS = 24 * 60 * 60 * 1000;

/** FNV-1a 32-bit — deterministic seed per store app. */
export function mockHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export class MockAdapter implements StoreReviewAdapter {
  readonly storeType = 'mock' as const;
  readonly version = '1.0.0';

  validateCredentialShape(_credential: DecryptedCredential): ValidationResult {
    return { ok: true };
  }

  async validateConnection(_credential: DecryptedCredential): Promise<ValidationResult> {
    return { ok: true };
  }

  async fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult> {
    const seed = mockHash(
      `${input.storeApp.storeType}:${input.storeApp.externalAppId}:${input.storeApp.countryCode}`,
    );
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 100));
    const start = Math.max(0, Number(input.pageToken ?? input.cursor ?? 0) || 0);
    const end = Math.min(TOTAL, start + pageSize);
    const now = Date.now();
    const reviews: NormalizedReview[] = [];

    for (let index = start; index < end; index += 1) {
      const template = TEMPLATES[index % TEMPLATES.length] as (typeof TEMPLATES)[number];
      const daysAgo = (index * 7 + (seed % 5)) % 60;
      const createdAt = new Date(now - daysAgo * DAY_MS - (seed % 3600) * 1000);
      if (input.since && createdAt.getTime() < input.since.getTime()) continue;
      const hasReply = index % 5 === 0;
      const edited = index % 6 === 0;
      reviews.push({
        externalReviewId: `mock-${input.storeApp.externalAppId}-${index}`,
        rating: template.rating,
        title: template.title,
        content: `${template.title}。这是演示商店生成的第 ${index + 1} 条评论，用于验证采集、去重与通知链路。`,
        authorName: template.author,
        countryCode: COUNTRIES[index % COUNTRIES.length] ?? 'US',
        languageCode: template.language,
        appVersion: VERSIONS[index % VERSIONS.length] ?? '2.4.0',
        device: DEVICES[index % DEVICES.length] ?? 'iPhone 15',
        osVersion: OS_VERSIONS[index % OS_VERSIONS.length] ?? '17.4',
        sourceCreatedAt: createdAt,
        sourceUpdatedAt: edited ? new Date(createdAt.getTime() + 60 * 60 * 1000) : null,
        developerReply: hasReply ? '感谢反馈，我们会在下个版本改进。' : null,
        developerReplyAt: hasReply ? new Date(createdAt.getTime() + 2 * 60 * 60 * 1000) : null,
        raw: { mock: true, index, seed },
      });
    }

    const hasMore = end < TOTAL;
    return {
      reviews,
      pageToken: hasMore ? String(end) : null,
      nextCursor: hasMore ? String(end) : null,
      hasMore,
      sourceSyncedAt: reviews[0]?.sourceCreatedAt ?? null,
    };
  }

  async fetchAppMeta(input: AppMetaInput): Promise<AppMetaResult | null> {
    const seed = mockHash(
      `${input.storeApp.storeType}:${input.storeApp.externalAppId}:${input.storeApp.countryCode}`,
    );
    return {
      rating: Number((3.9 + (seed % 11) / 10).toFixed(2)),
      ratingCount: 1200 + (seed % 84_000),
      source: 'mock',
    };
  }
}
