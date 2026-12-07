import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Grid, Message, Spin, Table, Tag } from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { fetchNotificationStats, retryNotification } from '@/lib/api/admin';
import { RangePicker } from '@/components/range-picker';
import { StatCard } from '@/components/stat-card';
import { ErrorCodeTable } from '@/components/error-code-table';
import { formatDateTime } from '@/lib/format';
import type { NotificationStats, RangeDays } from '@/types/admin';

const { Row: GridRow, Col: GridCol } = Grid;

const CHANNEL_LABELS: Record<string, string> = {
  webhook: 'Webhook',
  email: '邮件',
  feishu: '飞书',
  dingtalk: '钉钉',
  wecom: '企业微信',
};

type Failure = NotificationStats['recentFailures'][number];

export function NotificationsPage() {
  const [days, setDays] = useState<RangeDays>(7);
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'notification-stats', days],
    queryFn: () => fetchNotificationStats(days),
  });

  const retryMutation = useMutation({
    mutationFn: retryNotification,
    onSuccess: () => {
      Message.success('已重新排队');
      queryClient.invalidateQueries({ queryKey: ['admin', 'notification-stats'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
    onError: (error: Error) => Message.error(error.message || '重试失败'),
  });

  const failureColumns: TableColumnProps<Failure>[] = [
    { title: '记录', dataIndex: 'id', width: 170, render: (value) => <span className="mono">{value.slice(0, 12)}…</span> },
    { title: '错误码', dataIndex: 'errorCode', render: (value) => <span className="mono">{value}</span> },
    { title: '尝试', dataIndex: 'attempts', width: 90, render: (value, record) => `${value}/${record.maxAttempts}` },
    { title: '最近失败', dataIndex: 'updatedAt', width: 180, render: (value) => <span className="muted">{formatDateTime(value)}</span> },
    {
      title: '',
      width: 90,
      render: (_, record) => (
        <Button
          size="mini"
          loading={retryMutation.isPending && retryMutation.variables === record.id}
          onClick={() => retryMutation.mutate(record.id)}
        >
          重试
        </Button>
      ),
    },
  ];

  if (isLoading || !data) {
    return <Spin style={{ display: 'block', margin: '80px auto' }} />;
  }

  const { totals } = data;
  const successRate = totals.total ? totals.sent / totals.total : 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>通知投递</h2>
          <p>
            仅展示投递状态、错误码与失败计数，不展示接收地址、消息标题与工作区明细
            {data ? ` · 统计时间 ${formatDateTime(data.asOf)}` : ''}
          </p>
        </div>
        <RangePicker value={days} onChange={setDays} />
      </div>

      <div className="stat-grid">
        <StatCard title={`近 ${days} 天投递`} value={totals.total} />
        <StatCard title="成功" value={totals.sent} suffix={`成功率 ${(successRate * 100).toFixed(1)}%`} />
        <StatCard title="失败" value={totals.failed} accent={totals.failed ? 'red' : undefined} />
        <StatCard title="待发送" value={totals.pending} accent={totals.pending ? 'orange' : undefined} />
      </div>

      <GridRow gutter={12} style={{ marginTop: 12 }}>
        <GridCol span={12}>
          <Card title="按渠道统计" style={{ minHeight: 260 }}>
            <Table
              columns={[
                { title: '渠道', dataIndex: 'channelType', render: (value: string) => CHANNEL_LABELS[value] ?? value },
                { title: '投递', dataIndex: 'total', width: 90 },
                { title: '成功', dataIndex: 'sent', width: 90 },
                { title: '失败', dataIndex: 'failed', width: 90, render: (value) => (value ? <Tag color="red">{value}</Tag> : '0') },
                { title: '待发送', dataIndex: 'pending', width: 100 },
              ]}
              data={data.byChannel}
              rowKey="channelType"
              pagination={false}
              size="small"
              noDataElement="该区间暂无投递记录"
            />
          </Card>
        </GridCol>
        <GridCol span={12}>
          <Card title={`近 ${days} 天失败原因`} style={{ minHeight: 260 }}>
            <ErrorCodeTable data={data.topErrors} />
          </Card>
        </GridCol>
      </GridRow>

      <Card title="最近失败记录" style={{ marginTop: 12 }}>
        <Table
          columns={failureColumns}
          data={data.recentFailures}
          rowKey="id"
          pagination={false}
          size="small"
          noDataElement="暂无失败记录"
        />
      </Card>
    </div>
  );
}
