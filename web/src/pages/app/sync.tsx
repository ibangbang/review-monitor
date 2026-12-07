import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Clock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { useActiveWorkspace, useCanManage } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import {
  createStoreApp,
  deleteStoreApp,
  fetchAllStoreApps,
  fetchApplications,
  triggerStoreAppSync,
  updateStoreApp,
} from '@/lib/api/applications';
import { fetchStoreConnections, STORE_LABELS, SUPPORTED_STORES, storeIdLabel } from '@/lib/api/stores';
import type { PublicApplication, PublicStoreApp, StoreType } from '@/types/api';
import { PageHeader, LoadingBlock, ErrorBlock } from '@/components/common/page';
import { StoreBadge } from '@/components/common/status';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ToggleChip } from '@/components/ui/segmented';
import { useToast } from '@/components/ui/toast';
import { formatRelative } from '@/lib/utils';
import { INTERVAL_OPTIONS } from '@/lib/sync-options';

const PAGE_SIZE = 100;

/** 下次同步时间的展示：已到期（调度器随时会取）时给出「即将执行」。 */
function nextSyncLabel(iso: string): string {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return '待调度';
  return at <= Date.now() + 3000 ? '即将执行' : `下次 ${formatRelative(iso)}`;
}

export function SyncPoliciesPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const canManage = useCanManage();
  const toast = useToast();
  const [keyword, setKeyword] = useState('');
  const [storeType, setStoreType] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const listQuery = useQuery({
    queryKey: ['store-apps', workspaceId, 'all', { keyword, storeType }],
    queryFn: () =>
      fetchAllStoreApps({ keyword: keyword || undefined, storeType: (storeType || undefined) as StoreType | undefined, pageSize: PAGE_SIZE }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const appsQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchApplications({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  /** 商店配置是创建策略的前提：一个都没有时不让进创建弹窗。 */
  function openCreate() {
    const apps = appsQuery.data?.items;
    if (apps?.length && !apps.some((app) => app.stores?.length)) {
      toast.push('error', '还没有任何商店配置，请先在应用详情页添加「商店配置」再创建策略');
      return;
    }
    setCreateOpen(true);
  }

  const policies = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; iconUrl: string | null; items: PublicStoreApp[] }>();
    for (const policy of policies) {
      const key = policy.application?.id ?? policy.applicationId;
      const group = map.get(key) ?? {
        id: key,
        name: policy.application?.name ?? '未命名应用',
        iconUrl: policy.application?.iconUrl ?? null,
        items: [],
      };
      group.items.push(policy);
      map.set(key, group);
    }
    return [...map.values()];
  }, [policies]);

  const autoCount = policies.filter((policy) => policy.sync?.enabled).length;

  if (listQuery.isLoading) return <LoadingBlock rows={6} />;
  if (listQuery.isError) {
    return <ErrorBlock message="同步策略加载失败" onRetry={() => listQuery.refetch()} />;
  }

  return (
    <div>
      <PageHeader
        title="同步策略"
        description="每条策略 = 一个应用 × 一个商店，各自设置频率与自动/手动执行。"
        actions={
          canManage ? (
            <Button size="sm" onClick={openCreate}>
              <Plus /> 新建策略
            </Button>
          ) : null
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-[16rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 w-full pl-8 text-[12.5px]"
            placeholder="搜索应用 / 商店 ID"
            defaultValue={keyword}
            onKeyDown={(event) => {
              if (event.key === 'Enter') setKeyword((event.target as HTMLInputElement).value.trim());
            }}
          />
        </div>
        <Select
          className="h-8 w-[7.5rem] text-[12.5px]"
          value={storeType}
          onChange={(event) => setStoreType(event.target.value)}
        >
          <option value="">全部市场</option>
          {SUPPORTED_STORES.map((store) => (
            <option key={store} value={store}>
              {STORE_LABELS[store] ?? store}
            </option>
          ))}
        </Select>
        <span className="text-[11.5px] text-muted-foreground">
          {total ? `${total} 条策略 · ${autoCount} 条自动执行` : ''}
        </span>
      </div>

      {groups.length ? (
        <div className="space-y-3">
          {groups.map((group) => (
            <div
              key={group.id}
              className="overflow-hidden rounded-xl border bg-card shadow-card"
            >
              <div className="flex flex-wrap items-center gap-2.5 border-b border-border/80 px-4 py-3">
                {group.iconUrl ? (
                  <img
                    src={group.iconUrl}
                    alt=""
                    className="size-6 rounded-[6px] border border-border/70 object-cover"
                  />
                ) : (
                  <span className="flex size-6 items-center justify-center rounded-[6px] border border-border/70 bg-muted text-[11px] font-semibold text-muted-foreground">
                    {group.name.slice(0, 1)}
                  </span>
                )}
                <Link
                  to={`/app/applications/${group.id}`}
                  className="text-[13px] font-medium hover:underline"
                >
                  {group.name}
                </Link>
                <span className="text-[11px] text-muted-foreground">
                  {group.items.length} 条策略
                </span>
                <Button variant="ghost" size="xs" className="ml-auto" asChild>
                  <Link to={`/app/applications/${group.id}`}>查看应用</Link>
                </Button>
              </div>
              <div className="space-y-2 bg-muted/20 p-2.5">
                {group.items.map((policy) => (
                  <PolicyRow
                    key={policy.id}
                    policy={policy}
                    workspaceId={workspaceId as string}
                    canManage={canManage}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border bg-card shadow-card">
          <EmptyState
            icon={RefreshCw}
            title={keyword || storeType ? '没有匹配的同步策略' : '还没有同步策略'}
            description={
              keyword || storeType
                ? '换个关键词或市场筛选试试。'
                : '选择应用与商店，即可开始按频率自动采集评论。'
            }
            action={
              canManage && !keyword && !storeType ? (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus /> 新建策略
                </Button>
              ) : undefined
            }
          />
        </div>
      )}

      {total > PAGE_SIZE ? (
        <p className="mt-4 text-[11.5px] text-muted-foreground">
          共 {total} 条策略，当前显示前 {PAGE_SIZE} 条。用搜索或市场筛选缩小范围。
        </p>
      ) : null}

      <CreatePolicyDialog open={createOpen} onClose={() => setCreateOpen(false)} workspaceId={workspaceId} />
    </div>
  );
}

function PolicyRow({
  policy,
  workspaceId,
  canManage,
}: {
  policy: PublicStoreApp;
  workspaceId: string;
  canManage: boolean;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const sync = policy.sync;
  const [intervalMinutes, setIntervalMinutes] = useState(sync?.intervalMinutes ?? 15);
  const [editOpen, setEditOpen] = useState(false);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['store-apps'] });
    queryClient.invalidateQueries({ queryKey: ['applications'] });
    queryClient.invalidateQueries({ queryKey: ['application'] });
  };

  const intervalMutation = useMutation({
    mutationFn: () => updateStoreApp(policy.id, { intervalMinutes }, workspaceId),
    onSuccess: () => {
      toast.push('success', '采集频率已更新');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const enabledMutation = useMutation({
    mutationFn: (enabled: boolean) => updateStoreApp(policy.id, { enabled, intervalMinutes }, workspaceId),
    onSuccess: (_data, enabled) => {
      toast.push('success', enabled ? '已开启自动执行' : '已切换为手动执行');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const runMutation = useMutation({
    mutationFn: () => triggerStoreAppSync(policy.id, workspaceId),
    onSuccess: () => {
      toast.push('success', '已排队一次采集，稍后刷新查看结果');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '执行失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteStoreApp(policy.id, workspaceId),
    onSuccess: () => {
      toast.push('success', '策略已删除');
      invalidate();
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '删除失败'),
  });

  const active = policy.status === 'active';

  return (
    <div className="rounded-lg border border-border/80 bg-card px-3.5 py-3 transition-colors hover:border-border">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StoreBadge storeType={policy.storeType} />
            <span className="truncate text-[13px] font-medium">
              {policy.displayName ?? policy.externalAppId}
            </span>
            {policy.status === 'paused' ? <Badge tone="warning">已暂停</Badge> : null}
            {policy.status === 'disabled' ? <Badge tone="muted">已停用</Badge> : null}
            {sync?.enabled ? <Badge tone="primary">自动</Badge> : <Badge tone="muted">手动</Badge>}
          </div>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">
            <span className="font-mono">{policy.externalAppId}</span>
            {' · '}
            {policy.connection ? `凭据 ${policy.connection.name}` : '无需凭据'}
            {' · '}
            {sync?.lastSyncedAt ? `上次同步 ${formatRelative(sync.lastSyncedAt)}` : '尚未同步'}
            {' · '}
            评论 {policy.reviewCount ?? 0} 条
          </p>
          {sync?.lastErrorMessage ? (
            <p className="mt-1 truncate text-[11px] text-destructive">
              {sync.lastErrorCode}：{sync.lastErrorMessage}
            </p>
          ) : null}
        </div>

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="xs"
              loading={runMutation.isPending}
              disabled={!active}
              onClick={() => runMutation.mutate()}
            >
              <Play className="size-3" /> 立即执行
            </Button>
            <Button variant="outline" size="xs" onClick={() => setEditOpen(true)}>
              <Pencil className="size-3" /> 编辑
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-destructive"
              aria-label="删除策略"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (window.confirm('确认删除该同步策略？已采集的评论会保留。')) deleteMutation.mutate();
              }}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <Clock className="size-3.5" />
          <span>采集频率</span>
          <Select
            className="h-7 w-[6.5rem] text-[12px]"
            value={String(intervalMinutes)}
            disabled={!canManage}
            onChange={(event) => setIntervalMinutes(Number(event.target.value))}
            aria-label="采集频率"
          >
            {INTERVAL_OPTIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                每 {minutes} 分钟
              </option>
            ))}
          </Select>
          {canManage ? (
            <Button
              variant="ghost"
              size="xs"
              disabled={intervalMinutes === (sync?.intervalMinutes ?? 15) || intervalMutation.isPending}
              onClick={() => intervalMutation.mutate()}
            >
              保存
            </Button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <span>{sync?.enabled ? '自动执行' : '仅手动执行'}</span>
          <Switch
            checked={Boolean(sync?.enabled)}
            disabled={!canManage || enabledMutation.isPending || !active}
            onChange={(next) => enabledMutation.mutate(next)}
          />
        </div>

        <span className="ml-auto">
          {sync?.enabled && sync.nextSyncAt ? nextSyncLabel(sync.nextSyncAt) : '不会自动采集'}
        </span>
      </div>

      {editOpen ? (
        <EditPolicyDialog
          open={editOpen}
          onClose={() => setEditOpen(false)}
          policy={policy}
          workspaceId={workspaceId}
        />
      ) : null}
    </div>
  );
}

function EditPolicyDialog({
  open,
  onClose,
  policy,
  workspaceId,
}: {
  open: boolean;
  onClose: () => void;
  policy: PublicStoreApp;
  workspaceId: string;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [intervalMinutes, setIntervalMinutes] = useState(policy.sync?.intervalMinutes ?? 15);
  const [enabled, setEnabled] = useState(Boolean(policy.sync?.enabled));
  const [status, setStatus] = useState<'active' | 'paused'>(
    policy.status === 'active' ? 'active' : 'paused',
  );
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      updateStoreApp(
        policy.id,
        {
          intervalMinutes,
          enabled: status === 'active' ? enabled : false,
          status,
        },
        workspaceId,
      ),
    onSuccess: () => {
      toast.push('success', '同步策略已更新');
      queryClient.invalidateQueries({ queryKey: ['store-apps'] });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      queryClient.invalidateQueries({ queryKey: ['application'] });
      onClose();
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : '保存失败'),
  });

  function submit() {
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog open={open} onClose={onClose} title="编辑同步策略" description="修改采集频率、执行方式与策略状态。">
      <div className="space-y-3.5">
        <div className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/30 px-3 py-2">
          <StoreBadge storeType={policy.storeType} />
          <span className="truncate text-[12.5px] font-medium">{policy.displayName ?? policy.externalAppId}</span>
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
            {policy.connection ? `凭据 ${policy.connection.name}` : '无需凭据'}
          </span>
        </div>

        <p className="text-[11px] text-muted-foreground">
          商店应用 ID <span className="font-mono text-foreground">{policy.externalAppId}</span>
          {' '}· 沿用应用「商店配置」里的 {storeIdLabel(policy.storeType)}，需要修改请到应用详情页。
        </p>

        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="edit-int">采集频率</Label>
            <Select
              id="edit-int"
              className="mt-1"
              value={String(intervalMinutes)}
              onChange={(event) => setIntervalMinutes(Number(event.target.value))}
            >
              {INTERVAL_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  每 {minutes} 分钟
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="edit-status">策略状态</Label>
            <Select
              id="edit-status"
              className="mt-1"
              value={status}
              onChange={(event) => setStatus(event.target.value as 'active' | 'paused')}
            >
              <option value="active">启用（采集并计时）</option>
              <option value="paused">暂停（不再排队）</option>
            </Select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
          <Switch
            checked={enabled}
            disabled={status !== 'active'}
            onChange={setEnabled}
          />
          自动定时执行
        </label>

        <FieldError message={error ?? undefined} />

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button size="sm" loading={mutation.isPending} onClick={submit}>
            保存
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}

/** 商店应用 ID 来自应用的「商店配置」（一个应用 × 一个市场一行）。 */
function appStoreId(app: PublicApplication | undefined, storeType: StoreType): string {
  if (!app) return '';
  const mapped = app.stores?.find((store) => store.storeType === storeType)?.externalAppId;
  if (mapped) return mapped;
  if (storeType === 'mock') return app.bundleId ?? app.packageName ?? '';
  if (storeType === 'google') return app.packageName ?? '';
  return '';
}

type DraftRow = {
  key: string;
  connectionId: string;
  storeType: StoreType;
  label: string;
  intervalMinutes: number;
  enabled: boolean;
};

function CreatePolicyDialog({
  open,
  onClose,
  workspaceId,
}: {
  open: boolean;
  onClose: () => void;
  workspaceId: string | null;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [applicationId, setApplicationId] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const appsQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchApplications({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId && open),
  });

  const connectionsQuery = useQuery({
    queryKey: qk.connections(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchStoreConnections({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId && open),
  });

  const selectedApp = appsQuery.data?.items.find((app) => app.id === applicationId);

  // 一个应用 × 一个商店只能有一条策略，已建过的市场不再出现在可选列表里（避免重复采集出重复评论）
  const policiesQuery = useQuery({
    queryKey: ['store-apps', 'by-application', workspaceId ?? '', applicationId],
    queryFn: () => fetchAllStoreApps({ applicationId, pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId && open && applicationId),
  });

  const usedStores = useMemo(
    () => new Set((policiesQuery.data?.items ?? []).map((policy) => policy.storeType)),
    [policiesQuery.data],
  );

  const allConnections = useMemo(
    () => (connectionsQuery.data?.items ?? []).filter((item) => item.status === 'active'),
    [connectionsQuery.data],
  );

  // 只列出这个应用开启了的商店；未选应用时先全部列出
  const connections = useMemo(() => {
    if (!selectedApp) return allConnections;
    const enabled = new Set(selectedApp.stores.map((store) => store.storeType));
    return allConnections.filter((item) => enabled.has(item.storeType) && !usedStores.has(item.storeType));
  }, [allConnections, selectedApp, usedStores]);

  // 换了应用就把已开启商店之外的选择去掉
  useEffect(() => {
    if (!selectedApp) return;
    const enabled = new Set(selectedApp.stores.map((store) => store.storeType));
    setRows((current) => current.filter((row) => row.storeType === 'mock' || enabled.has(row.storeType)));
  }, [selectedApp]);

  function toggleConnection(id: string) {
    setRows((current) => {
      const existing = current.find((row) => row.connectionId === id);
      if (existing) return current.filter((row) => row.connectionId !== id);
      const connection = connections.find((item) => item.id === id);
      if (!connection) return current;
      return [
        ...current,
        {
          key: id,
          connectionId: id,
          storeType: connection.storeType,
          label: connection.name,
          intervalMinutes: 15,
          enabled: true,
        },
      ];
    });
  }

  function toggleMock() {
    setRows((current) => {
      if (current.some((row) => row.key === 'mock')) return current.filter((row) => row.key !== 'mock');
      return [
        ...current,
        {
          key: 'mock',
          connectionId: '',
          storeType: 'mock',
          label: '演示商店',
          intervalMinutes: 60,
          enabled: true,
        },
      ];
    });
  }

  function patchRow(key: string, patch: Partial<DraftRow>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const created: string[] = [];
      for (const row of rows) {
        const policy = await createStoreApp(
          applicationId,
          {
            storeType: row.storeType,
            externalAppId: appStoreId(selectedApp, row.storeType) || undefined,
            storeConnectionId: row.storeType === 'mock' ? null : row.connectionId,
            enabled: row.enabled,
            intervalMinutes: row.intervalMinutes,
          },
          workspaceId as string,
        );
        created.push(policy.id);
      }
      return created;
    },
    onSuccess: (created) => {
      toast.push('success', `已创建 ${created.length} 条同步策略`);
      queryClient.invalidateQueries({ queryKey: ['store-apps'] });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      queryClient.invalidateQueries({ queryKey: ['application'] });
      reset();
      onClose();
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : '创建失败');
      queryClient.invalidateQueries({ queryKey: ['store-apps'] });
    },
  });

  function reset() {
    setApplicationId('');
    setRows([]);
    setError(null);
  }

  function submit() {
    if (!applicationId) {
      setError('请先选择应用');
      return;
    }
    if (selectedApp && !selectedApp.stores.length) {
      setError('这个应用还没有「商店配置」，请先到应用详情页添加后再创建策略');
      return;
    }
    if (!rows.length) {
      setError('请选择至少一个商店');
      return;
    }
    const missing = rows.find((row) => row.storeType !== 'mock' && !appStoreId(selectedApp, row.storeType));
    if (missing) {
      setError(`应用的「商店配置」里还没有填写 ${storeIdLabel(missing.storeType)}，请先到应用详情页补充`);
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="新建同步策略"
      description="选择应用与一个或多个商店，每个连接单独设置采集频率。"
      width="wide"
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="policy-app">应用</Label>
          <Select
            id="policy-app"
            value={applicationId}
            onChange={(event) => setApplicationId(event.target.value)}
          >
            <option value="">请选择应用</option>
            {appsQuery.data?.items.map((app) => (
              <option key={app.id} value={app.id}>
                {app.name}
              </option>
            ))}
          </Select>
          {!appsQuery.isLoading && !appsQuery.data?.items.length ? (
            <p className="mt-1 text-[11px] text-muted-foreground">
              还没有应用，请先到「应用」页创建。
            </p>
          ) : null}
        </div>

        <div>
          <Label hint="可多选，每个连接生成一条策略">商店</Label>
          <div className="flex flex-wrap gap-2">
            {connections.map((connection) => (
              <ToggleChip
                key={connection.id}
                active={rows.some((row) => row.connectionId === connection.id)}
                onClick={() => toggleConnection(connection.id)}
              >
                <Store className="mr-1 inline size-3" />
                {connection.name}
                <span className="ml-1 text-[10px] text-muted-foreground">
                  {STORE_LABELS[connection.storeType] ?? connection.storeType}
                </span>
              </ToggleChip>
            ))}
            {usedStores.has('mock') ? null : (
              <ToggleChip active={rows.some((row) => row.key === 'mock')} onClick={toggleMock}>
                演示商店
                <span className="ml-1 text-[10px] text-muted-foreground">无需凭据</span>
              </ToggleChip>
            )}
          </div>
          {!connectionsQuery.isLoading ? (
            !allConnections.length ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                还没有可用的市场凭据，可先到「商店」页添加，或使用演示商店体验流程。
              </p>
            ) : selectedApp && !selectedApp.stores.length ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                这个应用还没有配置任何商店，先到应用详情页添加「商店配置」。
              </p>
            ) : selectedApp && !connections.length && !usedStores.has('mock') ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                这个应用的商店都已经建过策略了，需要调整请直接编辑已有策略。
              </p>
            ) : null
          ) : null}
        </div>

        {rows.length ? (
          <div className="space-y-2.5">
            {rows.map((row) => (
              <div key={row.key} className="rounded-lg border border-border/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {row.storeType === 'mock' ? (
                      <Store className="size-3.5 text-muted-foreground" />
                    ) : (
                      <StoreBadge storeType={row.storeType} />
                    )}
                    <span className="text-[12.5px] font-medium">{row.label}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="text-muted-foreground"
                    aria-label="移除"
                    onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  商店应用 ID{' '}
                  <span className="font-mono text-foreground">
                    {appStoreId(selectedApp, row.storeType) || (row.storeType === 'mock' ? '演示标识' : '—')}
                  </span>
                  {row.storeType !== 'mock' && !appStoreId(selectedApp, row.storeType) ? (
                    <span className="ml-1 text-destructive">
                      （应用未填写 {storeIdLabel(row.storeType)}）
                    </span>
                  ) : null}
                </p>
                <div className="mt-2.5 grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
                  <div>
                    <Label htmlFor={`int-${row.key}`}>采集频率</Label>
                    <Select
                      id={`int-${row.key}`}
                      className="mt-1"
                      value={String(row.intervalMinutes)}
                      onChange={(event) => patchRow(row.key, { intervalMinutes: Number(event.target.value) })}
                    >
                      {INTERVAL_OPTIONS.map((minutes) => (
                        <option key={minutes} value={minutes}>
                          每 {minutes} 分钟
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex items-end">
                    <label className="flex h-8 items-center gap-2 text-[12px] text-muted-foreground">
                      <Switch
                        checked={row.enabled}
                        onChange={(next) => patchRow(row.key, { enabled: next })}
                      />
                      自动定时执行
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <FieldError message={error ?? undefined} />

        <DialogFooter>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            取消
          </Button>
          <Button size="sm" loading={mutation.isPending} onClick={submit}>
            <Check /> 创建策略
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
