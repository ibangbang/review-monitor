import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { useActiveWorkspace } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import {
  fetchApplications,
  fetchSyncTask,
  fetchSyncTasks,
  type SyncTask,
  type SyncTaskStatus,
} from '@/lib/api/applications';
import { STORE_LABELS, SUPPORTED_STORES } from '@/lib/api/stores';
import { formatDate, formatRelative } from '@/lib/utils';
import { PageHeader, LoadingBlock, ErrorBlock, EmptyState, InfoRow } from '@/components/common/page';
import { StoreBadge } from '@/components/common/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';

const PAGE_SIZE = 20;
const DAY_OPTIONS = [7, 30, 90] as const;

const STATUS_META: Record<SyncTaskStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'primary' | 'muted' }> = {
  pending: { label: '排队中', tone: 'muted' },
  running: { label: '执行中', tone: 'primary' },
  succeeded: { label: '成功', tone: 'success' },
  failed: { label: '失败', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'warning' },
};

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${Math.round(seconds % 60)} 秒`;
}

export function SyncHistoryPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const [applicationId, setApplicationId] = useState('');
  const [storeType, setStoreType] = useState('');
  const [status, setStatus] = useState('');
  const [days, setDays] = useState<string>('7');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);

  const appsQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchApplications({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const listQuery = useQuery({
    queryKey: ['sync-tasks', workspaceId, { applicationId, storeType, status, days, page }],
    queryFn: () =>
      fetchSyncTasks(
        {
          applicationId: applicationId || undefined,
          storeType: (storeType || undefined) as SyncTask['store']['storeType'] | undefined,
          status: (status || undefined) as SyncTaskStatus | undefined,
          days: Number(days),
          page,
          pageSize: PAGE_SIZE,
        },
        workspaceId as string,
      ),
    enabled: Boolean(workspaceId),
    refetchInterval: 30_000,
  });

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const visibleItems = keyword.trim()
    ? items.filter((task) => {
        const needle = keyword.trim().toLowerCase();
        return (
          task.application.name.toLowerCase().includes(needle) ||
          task.store.externalAppId.toLowerCase().includes(needle) ||
          (task.store.displayName ?? '').toLowerCase().includes(needle) ||
          task.id.toLowerCase().includes(needle)
        );
      })
    : items;

  function patchFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="同步记录"
        description="每次采集任务的执行日志：排队、重试、拉取与入库数量。"
        actions={
          <Button variant="outline" size="sm" loading={listQuery.isFetching} onClick={() => listQuery.refetch()}>
            <RefreshCw /> 刷新
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1 sm:max-w-[18rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 w-full pl-8 text-[12.5px]"
            placeholder="过滤应用 / 商店应用 ID / 任务 ID"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
        <Select
          className="h-8 w-[8.5rem] text-[12.5px]"
          value={applicationId}
          onChange={(event) => patchFilter(setApplicationId, event.target.value)}
        >
          <option value="">全部应用</option>
          {appsQuery.data?.items.map((app) => (
            <option key={app.id} value={app.id}>
              {app.name}
            </option>
          ))}
        </Select>
        <Select
          className="h-8 w-[7.5rem] text-[12.5px]"
          value={storeType}
          onChange={(event) => patchFilter(setStoreType, event.target.value)}
        >
          <option value="">全部市场</option>
          {SUPPORTED_STORES.map((type) => (
            <option key={type} value={type}>
              {STORE_LABELS[type]}
            </option>
          ))}
        </Select>
        <Select
          className="h-8 w-[7.5rem] text-[12.5px]"
          value={status}
          onChange={(event) => patchFilter(setStatus, event.target.value)}
        >
          <option value="">全部状态</option>
          {(Object.keys(STATUS_META) as SyncTaskStatus[]).map((value) => (
            <option key={value} value={value}>
              {STATUS_META[value].label}
            </option>
          ))}
        </Select>
        <Select
          className="h-8 w-[7.5rem] text-[12.5px]"
          value={days}
          onChange={(event) => patchFilter(setDays, event.target.value)}
        >
          {DAY_OPTIONS.map((value) => (
            <option key={value} value={String(value)}>
              近 {value} 天
            </option>
          ))}
        </Select>
        {applicationId || storeType || status || keyword || days !== '7' ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-[12.5px]"
            onClick={() => {
              setApplicationId('');
              setStoreType('');
              setStatus('');
              setKeyword('');
              setDays('7');
              setPage(1);
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> 重置
          </Button>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-card">
        {listQuery.isLoading ? (
          <div className="p-5">
            <LoadingBlock rows={5} />
          </div>
        ) : listQuery.isError ? (
          <div className="p-5">
            <ErrorBlock message="同步记录加载失败" onRetry={() => listQuery.refetch()} />
          </div>
        ) : !visibleItems.length ? (
          <div className="p-5">
            <EmptyState
              icon={<History />}
              title={total ? '本页没有匹配的记录' : '暂无同步记录'}
              description={total ? '试试更换筛选条件或关键词。' : '同步策略开始执行后，这里会记录每次采集的结果。'}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <THead>
                  <TR>
                    <TH className="w-24">时间</TH>
                    <TH>应用 / 市场</TH>
                    <TH className="w-20">状态</TH>
                    <TH className="hidden w-40 lg:table-cell">拉取 / 新增 / 更新</TH>
                    <TH className="hidden w-20 lg:table-cell">耗时</TH>
                    <TH className="w-16" />
                  </TR>
                </THead>
                <TBody>
                  {visibleItems.map((task) => {
                    const meta = STATUS_META[task.status] ?? { label: task.status, tone: 'muted' as const };
                    return (
                      <TR
                        key={task.id}
                        className="cursor-pointer border-border/70 hover:bg-muted/40"
                        onClick={() => setDetailId(task.id)}
                      >
                        <TD className="text-[12px] text-muted-foreground">
                          <p title={formatDate(task.createdAt)}>{formatRelative(task.createdAt)}</p>
                        </TD>
                        <TD>
                          <p className="truncate text-[12.5px] font-medium">{task.application.name}</p>
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <StoreBadge storeType={task.store.storeType} />
                            <span className="truncate">{task.store.displayName || task.store.externalAppId}</span>
                          </div>
                        </TD>
                        <TD>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          {task.attempts > 0 ? (
                            <span className="mt-1 block text-[11px] text-muted-foreground">
                              第 {task.attempts} 次
                            </span>
                          ) : null}
                        </TD>
                        <TD className="hidden text-[12px] tabular-nums text-muted-foreground lg:table-cell">
                          {task.fetchedCount} / {task.insertedCount} / {task.updatedCount}
                        </TD>
                        <TD className="hidden text-[12px] tabular-nums text-muted-foreground lg:table-cell">
                          {formatDuration(task.durationMs)}
                        </TD>
                        <TD className="text-right">
                          {task.errorCode ? (
                            <span
                              className="text-[11px] text-destructive"
                              title={`${task.errorCode}：${task.errorMessage ?? ''}`}
                            >
                              {task.errorCode}
                            </span>
                          ) : null}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>

            <div className="flex items-center justify-between border-t px-4 py-2.5 text-[11.5px] text-muted-foreground">
              <span>
                第 {page} / {pageCount} 页 · 共 {total} 条
              </span>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  上一页
                </Button>
                <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
                  下一页
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <SyncTaskDetailDialog
        taskId={detailId}
        workspaceId={workspaceId}
        onClose={() => setDetailId(null)}
      />
    </div>
  );
}

function SyncTaskDetailDialog({
  taskId,
  workspaceId,
  onClose,
}: {
  taskId: string | null;
  workspaceId: string | null;
  onClose: () => void;
}) {
  const detailQuery = useQuery({
    queryKey: ['sync-task', workspaceId, taskId],
    queryFn: () => fetchSyncTask(taskId as string, workspaceId as string),
    enabled: Boolean(taskId && workspaceId),
  });
  const task = detailQuery.data;

  return (
    <Dialog open={Boolean(taskId)} onClose={onClose} title="同步任务详情" width="wide">
      {detailQuery.isLoading ? (
        <LoadingBlock rows={4} />
      ) : detailQuery.isError || !task ? (
        <ErrorBlock message="任务详情加载失败" onRetry={() => detailQuery.refetch()} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <InfoRow label="任务 ID">{task.id}</InfoRow>
            <InfoRow label="状态">{STATUS_META[task.status]?.label ?? task.status}</InfoRow>
            <InfoRow label="应用">{task.application.name}</InfoRow>
            <InfoRow label="市场">
              {`${STORE_LABELS[task.store.storeType] ?? task.store.storeType} · ${task.store.displayName || task.store.externalAppId}`}
            </InfoRow>
            <InfoRow label="创建时间">{formatDate(task.createdAt)}</InfoRow>
            <InfoRow label="开始 / 结束">
              {`${formatDate(task.startedAt)} / ${formatDate(task.finishedAt)}`}
            </InfoRow>
            <InfoRow label="耗时">{formatDuration(task.durationMs)}</InfoRow>
            <InfoRow label="尝试次数">{`${task.attempts} / ${task.maxAttempts}`}</InfoRow>
            <InfoRow label="拉取条数">{String(task.fetchedCount)}</InfoRow>
            <InfoRow label="新增 / 更新">{`${task.insertedCount} / ${task.updatedCount}`}</InfoRow>
          </div>

          {task.errorCode ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12px] text-destructive">
              <p className="font-medium">{task.errorCode}</p>
              {task.errorMessage ? <p className="mt-0.5 break-words">{task.errorMessage}</p> : null}
            </div>
          ) : null}

          <div>
            <p className="micro-label mb-2">执行日志</p>
            {!task.attemptHistory.length ? (
              <p className="text-[12px] text-muted-foreground">任务尚未被 Worker 领取，暂无执行日志。</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {task.attemptHistory.map((attempt) => (
                  <li key={attempt.attemptNo} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium">
                        第 {attempt.attemptNo} 次 · {attempt.status}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {formatDate(attempt.startedAt)} → {formatDate(attempt.finishedAt)} · {formatDuration(attempt.durationMs)}
                      </p>
                      {attempt.errorCode ? (
                        <p className="mt-0.5 break-words text-[11px] text-destructive">
                          {attempt.errorCode}：{attempt.errorMessage ?? ''}
                        </p>
                      ) : null}
                      {attempt.debug ? <DebugTrace debug={attempt.debug} /> : null}
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {attempt.fetchedCount} / {attempt.insertedCount + attempt.updatedCount}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

type DebugEntry = { page?: number; requestUrl?: string; status?: number; body?: string };

function prettyBody(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

/** 商店返回的原始响应：折叠展示，避免撑爆弹窗。 */
function DebugTrace({ debug }: { debug: unknown }) {
  const entries: DebugEntry[] = Array.isArray(debug) ? (debug as DebugEntry[]) : [{ body: String(debug) }];
  return (
    <details className="mt-1.5">
      <summary className="cursor-pointer select-none text-[11px] text-muted-foreground hover:text-foreground">
        查看商店原始响应（{entries.length} 页）
      </summary>
      <div className="mt-1.5 space-y-2">
        {entries.map((entry, index) => (
          <div key={index} className="rounded-md border bg-muted/30 px-2.5 py-2">
            <p className="break-all text-[11px] text-muted-foreground">
              第 {entry.page ?? index + 1} 页 · HTTP {entry.status ?? '—'}
              {entry.requestUrl ? ` · ${entry.requestUrl}` : ''}
            </p>
            {entry.body ? (
              <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all text-[10.5px] leading-relaxed">
                {prettyBody(entry.body)}
              </pre>
            ) : null}
          </div>
        ))}
      </div>
    </details>
  );
}
