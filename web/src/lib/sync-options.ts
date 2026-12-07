/** 采集频率可选值（分钟），与 API 的 intervalMinutes 范围 5–1440 对齐。 */
export const INTERVAL_OPTIONS = [15, 30, 60, 180, 360, 720];

export function formatInterval(minutes: number): string {
  if (minutes < 60) return `每 ${minutes} 分钟`;
  if (minutes % 60 === 0 && minutes < 1440) return `每 ${minutes / 60} 小时`;
  return `每 ${Math.round(minutes / 60)} 分钟`;
}
