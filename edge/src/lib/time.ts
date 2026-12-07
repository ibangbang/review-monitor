/** ISO-8601 UTC timestamps stored as TEXT; lexicographic order == chronological. */
export function nowIso(): string {
  return new Date().toISOString();
}

export function isoPlusSeconds(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export function isExpired(iso: string | null, at: number = Date.now()): boolean {
  if (!iso) return true;
  const value = Date.parse(iso);
  return Number.isNaN(value) || value <= at;
}

export function toIso(value: Date | string): string {
  return typeof value === 'string' ? value : value.toISOString();
}
