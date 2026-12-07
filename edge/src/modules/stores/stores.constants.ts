/** Store registry shared by the stores and applications modules. */

export const STORE_TYPES = [
  'apple',
  'google',
  'huawei',
  'xiaomi',
  'oppo',
  'vivo',
  'mock',
] as const;

export type StoreType = (typeof STORE_TYPES)[number];

/** Store names used in application / policy user-facing messages. */
export const STORE_LABELS: Record<StoreType, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: '华为应用市场',
  xiaomi: '小米应用商店',
  oppo: 'OPPO 软件商店',
  vivo: 'vivo 应用商店',
  mock: '演示商店',
};

/** Store names used when defaulting a store connection name (api adapter labels). */
export const CONNECTION_STORE_LABELS: Record<StoreType, string> = {
  apple: 'App Store',
  google: 'Google Play',
  huawei: 'AppGallery',
  xiaomi: 'Xiaomi GetApps',
  oppo: 'OPPO App Market',
  vivo: 'vivo App Store',
  mock: 'Demo Store (mock)',
};

export const STORE_APP_ID_HINTS: Partial<Record<StoreType, string>> = {
  apple: 'App Store 数字 ID',
  google: 'Package Name',
  huawei: '华为 App ID',
};

export const SUPPORTED_STORE_TYPES: StoreType[] = ['apple', 'google', 'huawei', 'mock'];

export function isStoreType(value: string): value is StoreType {
  return (STORE_TYPES as readonly string[]).includes(value);
}
