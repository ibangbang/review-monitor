import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowRight, Pencil, Play, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useActiveWorkspace, useCanManage } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import {
  archiveApplication,
  createApplicationStore,
  deleteApplicationStore,
  fetchApplication,
  purgeApplication,
  triggerStoreAppSync,
  updateApplication,
  updateApplicationStore,
} from '@/lib/api/applications';
import type { ApplicationStore, PublicStoreApp } from '@/types/api';
import { PageHeader, SectionCard, LoadingBlock, ErrorBlock, InfoRow } from '@/components/common/page';
import { StoreBadge } from '@/components/common/status';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { StarRating } from '@/components/ui/star-rating';
import { useToast } from '@/components/ui/toast';
import { formatCount, formatDate, formatRelative } from '@/lib/utils';
import { formatInterval } from '@/lib/sync-options';
import { STORE_ID_FIELDS, STORE_LABELS, STORE_URL_PLACEHOLDERS } from '@/lib/api/stores';

export function ApplicationDetailPage() {
  const { applicationId = '' } = useParams();
  const navigate = useNavigate();
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const canManage = useCanManage();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [editOpen, setEditOpen] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', iconUrl: '', description: '' });
  const [storeOpen, setStoreOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<ApplicationStore | null>(null);
  const [storeForm, setStoreForm] = useState({ storeType: 'apple', externalAppId: '', displayName: '', storeUrl: '' });
  const [storeError, setStoreError] = useState<string | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: qk.application(workspaceId ?? '', applicationId) });
    queryClient.invalidateQueries({ queryKey: ['applications'] });
    queryClient.invalidateQueries({ queryKey: ['store-apps'] });
  };

  const appQuery = useQuery({
    queryKey: qk.application(workspaceId ?? '', applicationId),
    queryFn: () => fetchApplication(applicationId, workspaceId as string),
    enabled: Boolean(workspaceId && applicationId),
  });

  const app = appQuery.data;
  const storeApps = app?.storeApps ?? [];
  const stores = app?.stores ?? [];

  const updateMutation = useMutation({
    mutationFn: () =>
      updateApplication(
        applicationId,
        {
          name: editForm.name.trim(),
          iconUrl: editForm.iconUrl.trim() || null,
          description: editForm.description.trim() || null,
        },
        workspaceId as string,
      ),
    onSuccess: () => {
      toast.push('success', '应用已更新');
      setEditOpen(false);
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveApplication(applicationId, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '应用已归档');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '归档失败'),
  });

  const restoreMutation = useMutation({
    mutationFn: () =>
      updateApplication(applicationId, { status: 'active' }, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '应用已恢复');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '恢复失败'),
  });

  const storeSaveMutation = useMutation({
    mutationFn: () => {
      const body = {
        externalAppId: storeForm.externalAppId.trim(),
        displayName: storeForm.displayName.trim() || null,
        storeUrl: storeForm.storeUrl.trim() || null,
      };
      return editingStore
        ? updateApplicationStore(editingStore.id, body, workspaceId as string)
        : createApplicationStore(
            applicationId,
            { storeType: storeForm.storeType as (typeof STORE_ID_FIELDS)[number]['storeType'], ...body },
            workspaceId as string,
          );
    },
    onSuccess: () => {
      toast.push('success', editingStore ? '商店配置已更新' : '商店已添加');
      setStoreOpen(false);
      invalidate();
    },
    onError: (error: unknown) =>
      setStoreError(error instanceof Error ? error.message : '保存失败'),
  });

  const storeDeleteMutation = useMutation({
    mutationFn: (storeId: string) => deleteApplicationStore(storeId, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '商店配置已移除');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '移除失败'),
  });

  const purgeMutation = useMutation({
    mutationFn: () => purgeApplication(applicationId, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '应用及其数据已删除');
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      queryClient.invalidateQueries({ queryKey: ['store-apps'] });
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      navigate('/app/applications', { replace: true });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '删除失败'),
  });

  if (appQuery.isLoading) return <LoadingBlock rows={8} />;
  if (appQuery.isError || !app) return <ErrorBlock message="应用不存在" onRetry={() => appQuery.refetch()} />;

  return (
    <div>
      <PageHeader
        title={app.name}
        meta={`${app.enabledStoreAppCount}/${app.storeAppCount} 条同步策略启用中 · ${app.lastSyncedAt ? `最近同步 ${formatRelative(app.lastSyncedAt)}` : '尚未同步'}`}
        actions={
          canManage ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditForm({
                    name: app.name,
                    iconUrl: app.iconUrl ?? '',
                    description: app.description ?? '',
                  });
                  setEditOpen(true);
                }}
              >
                编辑
              </Button>
              <Button asChild size="sm">
                <Link to="/app/sync">
                  <RefreshCw /> 管理同步策略
                </Link>
              </Button>
            </>
          ) : null
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <SectionCard title="应用概览">
            <div className="grid gap-3 sm:grid-cols-4">
              <Stat label="评论总数" value={String(app.reviewCount)} />
              <Stat label="近 7 天新增" value={String(app.newReviews7d)} />
              <Stat
                label="官方评分"
                value={app.officialRating != null ? app.officialRating.toFixed(1) : '—'}
                extra={
                  app.officialRating != null ? (
                    <>
                      <StarRating rating={app.officialRating} size={12} />
                      {app.officialRatingCount ? (
                        <span className="text-[11px] text-muted-foreground">{formatCount(app.officialRatingCount)} 人</span>
                      ) : null}
                    </>
                  ) : null
                }
              />
              <Stat
                label="样本评分"
                value={app.averageRating != null ? app.averageRating.toFixed(1) : '—'}
                extra={
                  app.averageRating != null ? (
                    <>
                      <StarRating rating={app.averageRating} size={12} />
                      <span className="text-[11px] text-muted-foreground">已采集评论均值</span>
                    </>
                  ) : null
                }
              />
            </div>
          </SectionCard>
          <SectionCard
            title="商店配置"
            action={
              canManage ? (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    const available = STORE_ID_FIELDS.find(
                      (field) => !stores.some((store) => store.storeType === field.storeType),
                    );
                    setEditingStore(null);
                    setStoreError(null);
                    setStoreForm({
                      storeType: available?.storeType ?? STORE_ID_FIELDS[0].storeType,
                      externalAppId: '',
                      displayName: '',
                      storeUrl: '',
                    });
                    setStoreOpen(true);
                  }}
                >
                  <Plus /> 添加商店
                </Button>
              ) : undefined
            }
          >
            {stores.length === 0 ? (
              <p className="text-[12px] text-muted-foreground">
                还没有配置商店。添加一个市场的上架信息（应用 ID、商店页、商店里的应用名）后，才能在「同步策略」里为这个市场建采集策略。
              </p>
            ) : (
              <div className="space-y-2">
                {stores.map((store) => (
                  <div key={store.id} className="rounded-lg border border-border/80 bg-card px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <StoreBadge storeType={store.storeType} />
                        {store.status === 'disabled' ? <Badge tone="muted">已停用</Badge> : null}
                      </div>
                      {canManage ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="编辑商店"
                            title="编辑商店"
                            onClick={() => {
                              setEditingStore(store);
                              setStoreError(null);
                              setStoreForm({
                                storeType: store.storeType,
                                externalAppId: store.externalAppId,
                                displayName: store.displayName ?? '',
                                storeUrl: store.storeUrl ?? '',
                              });
                              setStoreOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="移除商店"
                            title="移除商店"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              if (window.confirm(`确认移除 ${STORE_LABELS[store.storeType] ?? store.storeType} 配置？`)) {
                                storeDeleteMutation.mutate(store.id);
                              }
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                    <p className="mt-1.5 break-all font-mono text-[11.5px] leading-4">
                      {store.externalAppId || <span className="text-muted-foreground">未填写应用 ID</span>}
                    </p>
                    {store.displayName ? (
                      <p className="mt-1 truncate text-[11.5px] text-muted-foreground">{store.displayName}</p>
                    ) : null}
                    {store.storeUrl ? (
                      <a
                        href={store.storeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block truncate text-[11.5px] text-primary underline-offset-2 hover:underline"
                      >
                        {store.storeUrl}
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="同步策略"
            description="每条策略 = 一个应用 × 一个商店，用「商店配置」里的应用 ID 采集该市场的评论"
            action={
              <Button asChild variant="ghost" size="xs" className="text-muted-foreground">
                <Link to="/app/sync">
                  前往同步策略 <ArrowRight className="size-3" />
                </Link>
              </Button>
            }
          >
            {storeApps.length ? (
              <ul className="divide-y divide-border/60">
                {storeApps.map((binding) => (
                  <BindingRow
                    key={binding.id}
                    binding={binding}
                    workspaceId={workspaceId as string}
                    canManage={canManage}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={Plus}
                title="还没有同步策略"
                description={
                  stores.length
                    ? '没有策略就不会采集评论。到「同步策略」页选择应用与商店即可开始。'
                    : '先在「商店配置」里添加应用上架的市场，才能创建同步策略并开始采集评论。'
                }
                action={
                  stores.length && canManage ? (
                    <Button asChild size="sm">
                      <Link to="/app/sync">
                        <Plus /> 新建同步策略
                      </Link>
                    </Button>
                  ) : undefined
                }
              />
            )}
          </SectionCard>

        </div>

        <div className="flex flex-col gap-4">
          <SectionCard title="应用信息">
            <div className="flex items-center gap-3">
              {app.iconUrl ? (
                <img src={app.iconUrl} alt="" className="size-12 rounded-lg border border-border/70 object-cover" />
              ) : (
                <div className="flex size-12 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-[15px] font-semibold text-muted-foreground">
                  {app.name.slice(0, 1)}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{app.name}</p>
                <Badge tone={app.status === 'active' ? 'success' : 'muted'}>{app.status === 'active' ? '使用中' : '已归档'}</Badge>
              </div>
            </div>
            <div className="mt-4">
              <InfoRow label="已配置商店">
                {stores.length ? `${stores.length} 个` : '未配置'}
              </InfoRow>
              <InfoRow label="创建时间">{formatDate(app.createdAt)}</InfoRow>
            </div>
            {app.description ? <p className="mt-3 text-[12px] text-muted-foreground">{app.description}</p> : null}
          </SectionCard>

          {canManage ? (
            <SectionCard title="危险操作">
              <p className="text-[12px] text-muted-foreground">
                {app.status === 'archived'
                  ? '该应用已归档，其评论、同步策略与统计数据已从工作台隐藏。可恢复后继续采集。'
                  : '归档会暂停所有同步策略并停止采集，历史评论与备注会保留但不再展示。'}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {app.status === 'archived' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={restoreMutation.isPending}
                    onClick={() => restoreMutation.mutate()}
                  >
                    <RefreshCw /> 恢复应用
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={archiveMutation.isPending}
                    onClick={() => {
                      if (window.confirm('确认归档该应用？归档后其数据不再展示。')) archiveMutation.mutate();
                    }}
                  >
                    <Archive /> 归档应用
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="border-destructive/30 text-destructive hover:bg-destructive/[0.06] hover:text-destructive"
                  onClick={() => setPurgeOpen(true)}
                >
                  <Trash2 /> 删除应用
                </Button>
              </div>
            </SectionCard>
          ) : null}
        </div>
      </div>

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} title="编辑应用">
        <div className="space-y-4">
          <div>
            <Label htmlFor="edit-name">应用名称</Label>
            <Input
              id="edit-name"
              value={editForm.name}
              onChange={(event) => setEditForm({ ...editForm, name: event.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="edit-icon">图标链接</Label>
            <Input
              id="edit-icon"
              value={editForm.iconUrl}
              onChange={(event) => setEditForm({ ...editForm, iconUrl: event.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="edit-desc">备注</Label>
            <Textarea
              id="edit-desc"
              rows={3}
              maxLength={500}
              value={editForm.description}
              placeholder="内部说明，例如版本节奏、负责人"
              onChange={(event) => setEditForm({ ...editForm, description: event.target.value })}
            />
          </div>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setEditOpen(false)}>
              取消
            </Button>
            <Button size="sm" loading={updateMutation.isPending} onClick={() => updateMutation.mutate()}>
              <Save /> 保存
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      <Dialog
        open={storeOpen}
        onClose={() => setStoreOpen(false)}
        title={editingStore ? '编辑商店配置' : '添加商店'}
        description="一个应用可以在多个商店上架，各自独立配置。同步策略会按这里的 ID 采集评论。"
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="store-type">商店</Label>
            {editingStore ? (
              <Input id="store-type" value={STORE_LABELS[editingStore.storeType] ?? editingStore.storeType} disabled />
            ) : (
              <Select
                id="store-type"
                value={storeForm.storeType}
                onChange={(event) => setStoreForm({ ...storeForm, storeType: event.target.value })}
              >
                {STORE_ID_FIELDS.filter(
                  (field) => !stores.some((store) => store.storeType === field.storeType),
                ).map((field) => (
                  <option key={field.storeType} value={field.storeType}>
                    {field.label}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <div>
            <Label
              htmlFor="store-id"
              hint={STORE_ID_FIELDS.find((field) => field.storeType === storeForm.storeType)?.shortHint}
            >
              商店应用 ID
            </Label>
            <Input
              id="store-id"
              value={storeForm.externalAppId}
              maxLength={255}
              placeholder={STORE_ID_FIELDS.find((field) => field.storeType === storeForm.storeType)?.placeholder}
              onChange={(event) => setStoreForm({ ...storeForm, externalAppId: event.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="store-name" hint="可选">
              商店里的应用名
            </Label>
            <Input
              id="store-name"
              value={storeForm.displayName}
              maxLength={255}
              placeholder="与工作台内的应用名不同时填写"
              onChange={(event) => setStoreForm({ ...storeForm, displayName: event.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="store-url" hint="可选">
              商店页链接
            </Label>
            <Input
              id="store-url"
              value={storeForm.storeUrl}
              maxLength={500}
              placeholder={STORE_URL_PLACEHOLDERS[storeForm.storeType] ?? 'https://…'}
              onChange={(event) => setStoreForm({ ...storeForm, storeUrl: event.target.value })}
            />
          </div>
          <FieldError message={storeError ?? undefined} />
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setStoreOpen(false)}>
              取消
            </Button>
            <Button size="sm" loading={storeSaveMutation.isPending} onClick={() => storeSaveMutation.mutate()}>
              <Save /> 保存
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      <Dialog open={purgeOpen} onClose={() => setPurgeOpen(false)} title="删除应用">
        <div className="space-y-3 text-[12.5px]">
          <p className="text-muted-foreground">
            删除 <span className="font-medium text-foreground">{app.name}</span> 后将同时清空以下数据，且不可恢复：
          </p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            <li>该应用下的全部评论（{app.reviewCount} 条）与处理状态、备注</li>
            <li>全部同步策略（{app.storeAppCount} 条）及其采集频率配置</li>
            <li>该应用相关的采集任务与执行记录</li>
          </ul>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => setPurgeOpen(false)}>
            取消
          </Button>
          <Button
            size="sm"
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            loading={purgeMutation.isPending}
            onClick={() => purgeMutation.mutate()}
          >
            <Trash2 /> 彻底删除
          </Button>
        </DialogFooter>
      </Dialog>

    </div>
  );
}

function Stat({ label, value, extra }: { label: string; value: string; extra?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border/70 px-4 py-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-[19px] font-semibold leading-none tracking-[-0.01em] tabular-nums">{value}</p>
      {extra ? <div className="mt-2 flex items-center gap-1.5 leading-none">{extra}</div> : null}
    </div>
  );
}

function BindingRow({
  binding,
  workspaceId,
  canManage,
}: {
  binding: PublicStoreApp;
  workspaceId: string;
  canManage: boolean;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const sync = binding.sync;
  const active = binding.status === 'active';

  const runMutation = useMutation({
    mutationFn: () => triggerStoreAppSync(binding.id, workspaceId),
    onSuccess: () => {
      toast.push('success', '已排队一次采集，稍后刷新查看结果');
      queryClient.invalidateQueries({ queryKey: ['store-apps'] });
      queryClient.invalidateQueries({ queryKey: qk.application(workspaceId, binding.applicationId) });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '执行失败'),
  });

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <StoreBadge storeType={binding.storeType} />
          <span className="truncate text-[13px] font-medium">{binding.displayName ?? binding.externalAppId}</span>
          <Badge tone="muted">{binding.countryCode}</Badge>
          {active ? null : <Badge tone="warning">已停用</Badge>}
          {sync?.enabled ? <Badge tone="primary">自动</Badge> : <Badge tone="muted">手动</Badge>}
        </div>
        <p className="mt-1 truncate text-[11px] text-muted-foreground">
          <span className="font-mono">{binding.externalAppId}</span>
          {' · '}
          {binding.connection ? `凭据 ${binding.connection.name}` : '无需凭据'}
          {' · '}
          {sync ? formatInterval(sync.intervalMinutes) : '未设置频率'}
          {' · '}
          {sync?.lastSyncedAt ? `上次同步 ${formatRelative(sync.lastSyncedAt)}` : '尚未同步'}
          {binding.reviewCount !== undefined ? ` · 评论 ${binding.reviewCount} 条` : ''}
        </p>
        {sync?.lastErrorMessage ? (
          <p className="mt-1 truncate text-[11px] text-destructive">
            {sync.lastErrorCode}：{sync.lastErrorMessage}
          </p>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[11px] text-muted-foreground">
          {sync?.enabled && sync.nextSyncAt
            ? new Date(sync.nextSyncAt).getTime() <= Date.now() + 3000
              ? '即将执行'
              : `下次 ${formatRelative(sync.nextSyncAt)}`
            : '不自动采集'}
        </span>
        {canManage ? (
          <Button
            variant="outline"
            size="xs"
            loading={runMutation.isPending}
            disabled={!active}
            onClick={() => runMutation.mutate()}
          >
            <Play className="size-3" /> 立即执行
          </Button>
        ) : null}
      </div>
    </li>
  );
}
