import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, Grid, Spin, Tag } from '@arco-design/web-react';
import { fetchNotificationStats, fetchOverview, fetchSyncHealth } from '@/lib/api/admin';
import { StatCard } from '@/components/stat-card';
import { ErrorCodeTable } from '@/components/error-code-table';
import { formatDateTime, fromNow } from '@/lib/format';

const { Row: GridRow, Col: GridCol } = Grid;

export function OverviewPage() {
  const overviewQuery = useQuery({ queryKey: ['admin', 'overview'], queryFn: fetchOverview });
  const syncQuery = useQuery({ queryKey: ['admin', 'sync-health'], queryFn: fetchSyncHealth });
  const notifyQuery = useQuery({
    queryKey: ['admin', 'notification-stats', 1],
    queryFn: () => fetchNotificationStats(7),
  });

  const totals = overviewQuery.data?.totals;
  const pendingReviews =
    (notifyQuery.data?.totals.pending ?? 0) + (syncQuery.data?.failedTasks24h ?? 0);

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>平台概览</h2>
          <p>
            管理后台只展示平台级聚合数据与异常，不展示用户评价内容、凭据与通知载荷
            {overviewQuery.data ? ` · 采集于 ${formatDateTime(overviewQuery.data.asOf)}` : ''}
          </p>
        </div>
        <Tag color={totals?.invalidConnections ? 'red' : 'green'}>
          {totals?.invalidConnections ? `${totals.invalidConnections} 个商店连接已失效` : '商店连接正常'}
        </Tag>
      </div>

      {overviewQuery.isLoading ? (
        <Spin style={{ display: 'block', margin: '80px auto' }} />
      ) : (
        <>
          <div className="stat-grid">
            <StatCard title="注册用户" value={totals?.users ?? 0} suffix={`活跃 ${totals?.activeUsers ?? 0}`} />
            <StatCard title="工作区" value={totals?.workspaces ?? 0} />
            <StatCard title="应用" value={totals?.applications ?? 0} suffix={`绑定 ${totals?.storeApps ?? 0} 个商店应用`} />
            <StatCard title="累计评价" value={totals?.reviews ?? 0} suffix={`近 24h ${totals?.reviews24h ?? 0}`} />
            <StatCard title="待执行任务" value={totals?.pendingTasks ?? 0} suffix={`执行中 ${totals?.runningTasks ?? 0}`} accent={totals?.pendingTasks ? 'orange' : undefined} />
            <StatCard title="24h 失败任务" value={totals?.failedTasks24h ?? 0} accent={totals?.failedTasks24h ? 'red' : undefined} />
            <StatCard
              title="通知积压"
              value={totals?.pendingNotifications ?? 0}
              suffix={`24h 失败 ${totals?.failedNotifications24h ?? 0}`}
              accent={totals?.failedNotifications24h ? 'red' : undefined}
            />
            <StatCard title="失效连接" value={totals?.invalidConnections ?? 0} accent={totals?.invalidConnections ? 'red' : undefined} />
            <StatCard title="最近同步" value={totals?.lastSyncedAt ? fromNow(totals.lastSyncedAt) : '—'} suffix={formatDateTime(totals?.lastSyncedAt)} />
          </div>

          <GridRow gutter={12} style={{ marginTop: 12 }}>
            <GridCol span={12}>
              <Card title="24h 采集失败原因" extra={<Link to="/sync">采集健康</Link>} style={{ minHeight: 300 }}>
                <ErrorCodeTable data={syncQuery.data?.topErrors ?? []} loading={syncQuery.isLoading} />
              </Card>
            </GridCol>
            <GridCol span={12}>
              <Card title="近 7 天通知失败原因" extra={<Link to="/notifications">通知投递</Link>} style={{ minHeight: 300 }}>
                <ErrorCodeTable data={notifyQuery.data?.topErrors ?? []} loading={notifyQuery.isLoading} />
              </Card>
            </GridCol>
          </GridRow>

          <Card style={{ marginTop: 12 }}>
            <div className="muted">
              当前异常计数：待发送通知 {notifyQuery.data?.totals.pending ?? 0} 条 · 24h 采集失败 {syncQuery.data?.failedTasks24h ?? 0} 次 · 失效连接{' '}
              {totals?.invalidConnections ?? 0} 个（合计 {pendingReviews} 项需关注）
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
