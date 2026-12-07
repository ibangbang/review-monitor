import type { StoreType } from '@/types/api';

export type CredentialField = { key: string; label: string; hint?: string; placeholder?: string; multiline?: boolean };

export const CREDENTIAL_FIELDS: Record<Exclude<StoreType, 'mock'>, CredentialField[]> = {
  apple: [
    { key: 'issuerId', label: 'Issuer ID', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' },
    { key: 'keyId', label: 'Key ID', placeholder: 'ABC123DEFG' },
    {
      key: 'privateKey',
      label: '私钥（.p8 内容）',
      hint: '包含 BEGIN PRIVATE KEY 行',
      placeholder: '-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----',
      multiline: true,
    },
  ],
  google: [
    { key: 'clientEmail', label: 'client_email', placeholder: 'xxx@xxx.iam.gserviceaccount.com' },
    {
      key: 'privateKey',
      label: 'private_key',
      hint: '服务账号 JSON 中的 private_key',
      placeholder: '-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----',
      multiline: true,
    },
  ],
  huawei: [
    { key: 'clientId', label: 'Client ID', placeholder: '100000000' },
    { key: 'clientSecret', label: 'Client Secret', placeholder: '••••••••', multiline: false },
  ],
  xiaomi: [],
  oppo: [],
  vivo: [],
} as Record<Exclude<StoreType, 'mock'>, CredentialField[]>;
