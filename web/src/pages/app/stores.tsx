import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, Plus, ShieldCheck } from 'lucide-react';
import { useActiveWorkspace, useCanManage } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import { createStoreConnection, fetchStoreConnections, STORE_LABELS, SUPPORTED_STORES } from '@/lib/api/stores';
import type { StoreType } from '@/types/api';
import { PageHeader, SectionCard, LoadingBlock, ErrorBlock } from '@/components/common/page';
import { ConnectionStatusBadge } from '@/components/common/status';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { SegmentedGroup, SegmentedItem } from '@/components/ui/segmented';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { cn, formatRelative } from '@/lib/utils';
import { CREDENTIAL_FIELDS } from '@/lib/store-credentials';

const STORE_HINTS: Record<string, string> = {
  apple: 'App Store Connect API Key（Issuer ID / Key ID / .p8 私钥）',
  google: 'Google Play 服务账号 JSON（client_email / private_key）',
  huawei: '华为 AGC OAuth 客户端（Client ID / Client Secret）',
  mock: '本地模拟数据，用于体验完整采集流程',
};

const STORE_MARKS: Record<string, { mark: string; tone: string }> = {
  apple: { mark: 'A', tone: 'bg-stone-900 text-white' },
  google: { mark: 'G', tone: 'bg-blue-600 text-white' },
  huawei: { mark: 'H', tone: 'bg-red-600 text-white' },
  mock: { mark: '演', tone: 'bg-muted text-muted-foreground' },
};

const STORE_DOCS: Record<string, string> = {
  apple: '需要 App Store Connect → 用户和访问 → 集成 → App Store Connect API 生成的密钥。',
  google: '需要 Google Cloud 服务账号并在 Play Console 授予「查看应用信息」与「查看财务数据」以外的评论读取权限。',
  huawei: '需要 AGC 项目中的 OAuth 2.0 客户端凭据，账号需具备应用信息读取权限。',
  mock: '演示商店在服务端生成确定性模拟评论，不发起任何外部请求。',
};

export function StoresPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const canManage = useCanManage();
  const [createOpen, setCreateOpen] = useState(false);
  const [preset, setPreset] = useState<StoreType>('apple');

  const listQuery = useQuery({
    queryKey: qk.connections(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchStoreConnections({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const grouped = (storeType: StoreType) => listQuery.data?.items.filter((item) => item.storeType === storeType) ?? [];

  return (
    <div>
      <PageHeader
        title="商店"
        description="保存各市场的官方 API 凭据。凭据加密存储，仅在采集时解密使用。"
        meta="仅使用官方接口；不支持的小米 / OPPO / vivo 暂未开放"
        actions={
          canManage ? (
            <Button
              size="sm"
              onClick={() => {
                setPreset('apple');
                setCreateOpen(true);
              }}
            >
              <Plus /> 添加凭据
            </Button>
          ) : null
        }
      />

      {listQuery.isError ? (
        <ErrorBlock message="商店加载失败" onRetry={() => listQuery.refetch()} />
      ) : listQuery.isLoading ? (
        <LoadingBlock rows={3} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {SUPPORTED_STORES.map((storeType) => {
            const items = grouped(storeType);
            return (
              <div key={storeType} className="flex flex-col rounded-xl border bg-card p-5 shadow-card">
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-md text-[13px] font-semibold',
                      STORE_MARKS[storeType]?.tone,
                    )}
                  >
                    {STORE_MARKS[storeType]?.mark ?? '?'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[14px] font-semibold tracking-[-0.01em]">{STORE_LABELS[storeType] ?? storeType}</h3>
                    <p className="mt-0.5 text-[11.5px] leading-5 text-muted-foreground">{STORE_HINTS[storeType]}</p>
                  </div>
                  {canManage ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        setPreset(storeType);
                        setCreateOpen(true);
                      }}
                    >
                      <Plus className="size-3.5" /> 添加
                    </Button>
                  ) : null}
                </div>
                <div className="mt-4 flex-1">
                {items.length ? (
                  <ul className="space-y-2">
                    {items.map((item) => (
                      <li key={item.id}>
                        <Link
                          to={`/app/stores/${item.id}`}
                          className="flex items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5 transition-colors hover:border-foreground/15 hover:bg-muted/40"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium">{item.name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {item.storeAppCount} 个绑定
                              {item.lastValidatedAt ? ` · 校验于 ${formatRelative(item.lastValidatedAt)}` : ' · 未校验'}
                            </p>
                          </div>
                          <ConnectionStatusBadge status={item.status} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5">
                    <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
                      <PlugZap className="size-3.5 text-muted-foreground/70" />
                      尚未配置凭据
                    </span>
                    {canManage ? (
                      <button
                        type="button"
                        className="text-[11.5px] font-medium text-foreground/70 underline-offset-2 hover:text-foreground hover:underline"
                        onClick={() => {
                          setPreset(storeType);
                          setCreateOpen(true);
                        }}
                      >
                        配置
                      </button>
                    ) : null}
                  </div>
                )}
                <p className="mt-3 border-t border-border/60 pt-3 text-[11px] leading-relaxed text-muted-foreground">
                  {STORE_DOCS[storeType]}
                </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SectionCard title="凭据安全" className="mt-5">
        <ul className="space-y-1.5 text-[12px] text-muted-foreground">
          <li className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> 凭据使用 AES-256-GCM 加密存储，接口只返回掩码预览。
          </li>
          <li className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> 采集工作进程仅通过任务 ID 获取凭据，凭据不会出现在任务负载或日志中。
          </li>
          <li className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> 校验失败时连接会被标记为「异常」，相关采集暂停直到重新校验成功。
          </li>
        </ul>
      </SectionCard>

      <CreateConnectionDialog open={createOpen} onClose={() => setCreateOpen(false)} preset={preset} workspaceId={workspaceId as string} />
    </div>
  );
}

function CreateConnectionDialog({
  open,
  onClose,
  preset,
  workspaceId,
}: {
  open: boolean;
  onClose: () => void;
  preset: StoreType;
  workspaceId: string;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [storeType, setStoreType] = useState<StoreType>(preset);
  const [name, setName] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // keep dialog in sync with preset when reopened
  const [lastPreset, setLastPreset] = useState<StoreType | null>(null);
  if (preset !== lastPreset && open) {
    setLastPreset(preset);
    setStoreType(preset);
    setFields({});
    setError(null);
  }

  const mutation = useMutation({
    mutationFn: () =>
      createStoreConnection(
        {
          storeType,
          name: name.trim() || STORE_LABELS[storeType],
          credentials: storeType === 'mock' ? { kind: 'mock' } : fields,
        },
        workspaceId,
      ),
    onSuccess: () => {
      toast.push('success', '凭据已保存');
      queryClient.invalidateQueries({ queryKey: ['store-connections'] });
      onClose();
      setName('');
      setFields({});
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : '保存失败'),
  });

  function submit() {
    if (!name.trim()) {
      setError('请填写凭据名称');
      return;
    }
    if (storeType !== 'mock') {
      const required = CREDENTIAL_FIELDS[storeType];
      const missing = required.find((field) => !fields[field.key]?.trim());
      if (missing) {
        setError(`请填写 ${missing.label}`);
        return;
      }
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog open={open} onClose={onClose} title="添加市场凭据" description="凭据只用于调用官方接口，保存后将以密文形式存储。">
      <div className="space-y-4">
        <div>
          <Label>市场</Label>
          <SegmentedGroup className="w-full">
            {SUPPORTED_STORES.map((store) => (
              <SegmentedItem
                key={store}
                active={storeType === store}
                className="flex-1"
                onClick={() => {
                  setStoreType(store);
                  setFields({});
                  setError(null);
                }}
              >
                {STORE_LABELS[store] ?? store}
              </SegmentedItem>
            ))}
          </SegmentedGroup>
        </div>

        <div>
          <Label htmlFor="conn-name">凭据名称</Label>
          <Input
            id="conn-name"
            value={name}
            placeholder={`例如：${STORE_LABELS[storeType]} 生产账号`}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        {storeType === 'mock' ? (
          <p className="rounded-md border border-dashed border-border/80 bg-muted/40 px-3 py-2 text-[11.5px] leading-4 text-muted-foreground">
            演示商店无需填写凭据，保存后即可绑定并采集模拟评论。
          </p>
        ) : (
          CREDENTIAL_FIELDS[storeType].map((field) => (
            <div key={field.key}>
              <Label htmlFor={`cred-${field.key}`} hint={field.hint}>
                {field.label}
              </Label>
              {field.multiline ? (
                <Textarea
                  id={`cred-${field.key}`}
                  rows={4}
                  value={fields[field.key] ?? ''}
                  placeholder={field.placeholder}
                  onChange={(event) => setFields({ ...fields, [field.key]: event.target.value })}
                />
              ) : (
                <Input
                  id={`cred-${field.key}`}
                  value={fields[field.key] ?? ''}
                  placeholder={field.placeholder}
                  onChange={(event) => setFields({ ...fields, [field.key]: event.target.value })}
                />
              )}
            </div>
          ))
        )}

        <FieldError message={error ?? undefined} />
        <p className="text-[11px] text-muted-foreground">
          保存后可连接详情页执行「验证连接」，校验通过才会开始采集。
        </p>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button size="sm" loading={mutation.isPending} onClick={submit}>
            保存凭据
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}

