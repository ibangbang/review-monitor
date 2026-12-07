const DISABLED = new Set(['false', '0', 'no', 'off', 'disabled']);

/** 公开注册开关，缺省开启；只把明确的否定值当作关闭。 */
export function isRegistrationEnabled(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return true;
  return !DISABLED.has(normalized);
}
