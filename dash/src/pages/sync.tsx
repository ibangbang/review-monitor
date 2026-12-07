import { useQuery } from '@tanstack/react-query';
import { Card, Grid, Spin, Table, Tag } from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { fetchSyncHealth } from '@/lib/api/admin';
import { StatCard } from '@/components/stat-card';
import { ErrorCodeTable } from '@/components/error-code-table';
import { CONNECTION_STATUS_META, formatDateTime, fromNow } from '@/lib/format';
import type { IntegrationSummary } from '@/types/admin';

const { Row: GridRow, Col: GridCol } = Grid;

const storeColumns: TableColumnProps<IntegrationSummary>[] = [
  { title: '市场', dataIndex: 'label' },
  { title: '连接数', dataIndex: 'connections', width: 100 },
  { title: '有效', dataIndex: 'active', width: 90 },
  { title: '失效', dataIndex: 'invalid', width: 90, render: (value) => (value ? <Tag color="red">{value}</Tag> : '0') },
  { title: '商店应用', dataIndex: 'storeApps', width: 110 },
];

export function SyncPage() {
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'sync-health'], queryFn: fetchSyncHealth });

  if (isLoading || !data) {
    return <Spin style={{ display: 'block', margin: '80px auto' }} />;
  }

  const { connections, syncConfigs } = data;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>采集健康</h2>
          <p>
            仅展示链路状态与失败原因，不展示用户凭据、外部应用标识与工作区明细
            {data ? ` · 采集于 ${formatDateTime(data.asOf)}` : ''}
          </p>
        </div>
        <Tag color={connections.invalid ? 'red' : 'green'}>
          {connections.invalid ? `${connections.invalid} 个连接失效` : '连接状态正常'}
        </Tag>
      </div>

      <div className="stat-grid">
        <StatCard title="商店连接" value={connections.total} suffix={`有效 ${connections.active} · 失效 ${connections.invalid}`} accent={connections.invalid ? 'red' : undefined} />
        <StatCard title="同步配置" value={syncConfigs.total} suffix={`启用 ${syncConfigs.enabled}`} />
        <StatCard title="24h 内已同步" value={syncConfigs.syncedLast24h} />
        <StatCard title="超 7 天未同步" value={syncConfigs.staleOver7d} accent={syncConfigs.staleOver7d ? 'orange' : undefined} />
        <StatCard title="从未同步" value={syncConfigs.neverSynced} accent={syncConfigs.neverSynced ? 'orange' : undefined} />
        <StatCard title="24h 失败任务" value={data.failedTasks24h} accent={data.failedTasks24h ? 'red' : undefined} />
        <StatCard title="最近同步" value={syncConfigs.lastSyncedAt ? fromNow(syncConfigs.lastSyncedAt) : '—'} suffix={formatDateTime(syncConfigs.lastSyncedAt)} />
      </div>

      <GridRow gutter={12} style={{ marginTop: 12 }}>
        <GridCol span={12}>
          <Card title="按市场统计" style={{ minHeight: 300 }}>
            <Table columns={storeColumns} data={connections.byStore} rowKey="storeType" pagination={false} size="small" />
          </Card>
        </GridCol>
        <GridCol span={12}>
          <Card title="24h 失败原因" style={{ minHeight: 300 }}>
            <ErrorCodeTable data={data.topErrors} />
          </Card>
        </GridCol>
      </GridRow>

      <Card title="连接状态分布" style={{ marginTop: 12 }}>
        <Table
          columns={[
            {
              title: '状态',
              dataIndex: 'status',
              render: (value: string) => {
                const meta = CONNECTION_STATUS_META[value];
                return <Tag color={meta?.color}>{meta?.label ?? value}</Tag>;
              },
            },
            { title: '连接数', dataIndex: 'count', width: 140 },
          ]}
          data={connections.byStatus}
          rowKey="status"
          pagination={false}
          size="small"
          noDataElement="暂无连接"
        />
      </Card>
    </div>
  );
}
