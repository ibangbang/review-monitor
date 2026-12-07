import { requestBlob, requestData, requestList } from './client';
import type {
  Review,
  ReviewDetail,
  ReviewNote,
  ReviewSentiment,
  ReviewStatus,
  ReviewTopic,
  SentimentAnalytics,
} from '@/types/api';

export type ReviewListParams = {
  applicationId?: string;
  storeType?: string;
  rating?: number;
  status?: ReviewStatus | '';
  country?: string;
  appVersion?: string;
  sentiment?: ReviewSentiment | '';
  topic?: ReviewTopic | '';
  keyword?: string;
  from?: string;
  to?: string;
  sort?: 'newest' | 'oldest' | 'rating_desc' | 'rating_asc' | 'updated';
  page?: number;
  pageSize?: number;
};

export function fetchReviews(params: ReviewListParams, workspaceId: string) {
  return requestList<Review>('/reviews', { workspaceId, ...params });
}

/** 列表筛选项：当前工作区评论里出现过的国家，按数量倒序 */
export function fetchReviewCountries(workspaceId: string) {
  return requestData<{ countries: { countryCode: string; count: number }[] }>('/reviews/countries', { workspaceId });
}

export function fetchReview(id: string, workspaceId: string) {
  return requestData<ReviewDetail>(`/reviews/${id}`, { workspaceId });
}

export function updateReviewStatus(id: string, status: ReviewStatus, workspaceId: string) {
  return requestData<Review>(`/reviews/${id}/status`, { method: 'PATCH', body: { status }, workspaceId });
}

/** 批量改内部状态：一次请求处理列表勾选的评论。 */
export function bulkUpdateReviewStatus(ids: string[], status: ReviewStatus, workspaceId: string) {
  return requestData<{ updated: number; missing: string[] }>('/reviews/bulk-status', {
    method: 'PATCH',
    body: { ids, status },
    workspaceId,
  });
}

/** 按当前筛选导出 CSV，返回浏览器可直接保存的 blob。 */
export function exportReviews(params: ReviewListParams, workspaceId: string) {
  const { page: _page, pageSize: _pageSize, ...query } = params;
  return requestBlob('/reviews/export', { workspaceId, query: query as Record<string, string | number | undefined> });
}

export function fetchReviewNotes(id: string, workspaceId: string) {
  return requestData<{ items: ReviewNote[]; total: number }>(`/reviews/${id}/notes`, { workspaceId });
}

export function createReviewNote(id: string, content: string, workspaceId: string) {
  return requestData<ReviewNote>(`/reviews/${id}/notes`, { method: 'POST', body: { content }, workspaceId });
}

/** 发布开发者回复到商店（App Store / Google Play），成功后会同步写入本地评论。 */
export function replyToReview(id: string, body: string, workspaceId: string) {
  return requestData<ReviewDetail>(`/reviews/${id}/reply`, { method: 'POST', body: { body }, workspaceId });
}

/** 情感分布 + 主题 Top（/analytics/sentiment） */
export function fetchSentimentAnalytics(
  params: { days?: number; applicationId?: string },
  workspaceId: string,
) {
  return requestData<SentimentAnalytics>('/analytics/sentiment', { workspaceId, ...params });
}
