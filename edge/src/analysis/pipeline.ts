import { heuristicAnalyzer } from './heuristic';
import type { ReviewAnalyzer } from './types';

export interface AnalyzeOptions {
  /** 单次最多分析多少条，避免一个 tick 被长评论拖死。 */
  limit?: number;
  /** 默认用本地关键词分析器；接入模型时传入同接口的实现即可。 */
  analyzer?: ReviewAnalyzer;
}

export interface AnalyzeResult {
  analyzed: number;
  remaining: number;
  version: string;
}

interface PendingReviewRow {
  id: number;
  rating: number;
  title: string | null;
  content: string | null;
}

export const DEFAULT_ANALYZE_LIMIT = 40;

/**
 * 补齐还没打标的评论（`analyzed_at IS NULL`）。
 *
 * 采集与通知链路不依赖分析结果，所以这里失败只是让评论晚一轮打标，
 * 不会阻塞入库；换分析器或换模型时改 `analysis_version` 即可批量重跑。
 */
export async function analyzePendingReviews(
  db: D1Database,
  options: AnalyzeOptions = {},
): Promise<AnalyzeResult> {
  const analyzer = options.analyzer ?? heuristicAnalyzer;
  const limit = options.limit ?? DEFAULT_ANALYZE_LIMIT;

  const pending = await db
    .prepare(
      `SELECT id, rating, title, content FROM reviews
        WHERE analyzed_at IS NULL
        ORDER BY id ASC
        LIMIT ?`,
    )
    .bind(limit)
    .all<PendingReviewRow>();

  const rows = pending.results ?? [];
  if (rows.length === 0) {
    return { analyzed: 0, remaining: 0, version: analyzer.version };
  }

  const results = await analyzer.analyze(
    rows.map((row) => ({ rating: row.rating, title: row.title, content: row.content })),
  );
  const now = new Date().toISOString();
  const statements = rows.map((row, index) => {
    const result = results[index] ?? { sentiment: 'neutral', score: 0, topics: [] };
    return db
      .prepare(
        `UPDATE reviews
            SET sentiment = ?, sentiment_score = ?, topics = ?, analysis_version = ?, analyzed_at = ?, updated_at = ?
          WHERE id = ?`,
      )
      .bind(
        result.sentiment,
        result.score,
        JSON.stringify(result.topics),
        analyzer.version,
        now,
        now,
        row.id,
      );
  });
  await db.batch(statements);

  const remaining = await db
    .prepare('SELECT COUNT(*) AS total FROM reviews WHERE analyzed_at IS NULL')
    .first<{ total: number }>();

  return {
    analyzed: rows.length,
    remaining: Number(remaining?.total ?? 0),
    version: analyzer.version,
  };
}
