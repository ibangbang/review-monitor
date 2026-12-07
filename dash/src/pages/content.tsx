import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, Grid, Progress, Spin, Table, Tag } from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { fetchContentStats } from '@/lib/api/admin';
import { RangePicker } from '@/components/range-picker';
import { StatCard } from '@/components/stat-card';
import { formatDate, formatDateTime, REVIEW_STATUS_META } from '@/lib/format';
import type { ContentStats, RangeDays } from '@/types/admin';

const { Row: GridRow, Col: GridCol } = Grid;

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

export function ContentPage() {
  const [days, setDays] = useState<RangeDays>(30);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'content-stats', days],
    queryFn: () => fetchContentStats(days),
  });

  const ratingColumns: TableColumnProps<ContentStats['ratingDistribution'][number]>[] = [
    { title: '星级', dataIndex: 'rating', width: 80, render: (value) => `${value} 星` },
    { title: '评价数', dataIndex: 'count', width: 100 },
    {
      title: '占比',
      dataIndex: 'ratio',
      render: (value) => (
        <Progress percent={Number((value * 100).toFixed(1))} size="small" style={{ maxWidth: 240 }} />
      ),
    },
  ];

  const storeColumns: TableColumnProps<ContentStats['byStore'][number]>[] = [
    { title: '市场', dataIndex: 'label' },
    { title: '评价数', dataIndex: 'reviews', width: 110 },
    { title: '低分（1–2 星）', dataIndex: 'lowRating', width: 140 },
    { title: '平均评分', dataIndex: 'averageRating', width: 110, render: (value) => value.toFixed(2) },
  ];

  const countryColumns: TableColumnProps<ContentStats['byCountry'][number]>[] = [
    { title: '国家/地区', dataIndex: 'countryCode', width: 120 },
    { title: '评价数', dataIndex: 'reviews', width: 110 },
    { title: '低分', dataIndex: 'lowRating', width: 100 },
  ];

  const trendColumns: TableColumnProps<ContentStats['trend'][number]>[] = [
    { title: '日期', dataIndex: 'bucket', render: (value) => formatDate(value) },
    { title: '新增评价', dataIndex: 'reviews', width: 120 },
    { title: '其中低分', dataIndex: 'lowRating', width: 120 },
  ];

  const totals = data?.totals;
  const pending = data?.byStatus
    .filter((row) => row.status === 'unprocessed' || row.status === 'processing')
    .reduce((sum, row) => sum + row.count, 0);

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>内容统计</h2>
          <p>
            仅展示聚合指标与分布，不读取评价正文、作者与工作区明细
            {data ? ` · 统计时间 ${formatDateTime(data.asOf)}` : ''}
          </p>
        </div>
        <RangePicker value={days} onChange={setDays} />
      </div>

      {isLoading || !data ? (
        <Spin style={{ display: 'block', margin: '80px auto' }} />
      ) : (
        <>
          <div className="stat-grid">
            <StatCard title="累计评价" value={totals?.reviews ?? 0} suffix={`近 ${days} 天新增 ${totals?.reviewsInRange ?? 0}`} />
            <StatCard title="近 24h 新增" value={totals?.reviews24h ?? 0} />
            <StatCard title="平均评分（全量）" value={(totals?.averageRating ?? 0).toFixed(2)} />
            <StatCard
              title="低分占比"
              value={pct(totals?.lowRatingRatio ?? 0)}
              suffix={`低分 ${totals?.lowRating ?? 0} 条`}
              accent={(totals?.lowRatingRatio ?? 0) >= 0.3 ? 'orange' : undefined}
            />
            <StatCard title="待处理评价" value={pending ?? 0} />
            <StatCard title="应用" value={totals?.applications ?? 0} suffix={`商店应用 ${totals?.storeApps ?? 0} 个`} />
            <StatCard title="活跃工作区" value={totals?.workspaces ?? 0} />
          </div>

          <GridRow gutter={12} style={{ marginTop: 12 }}>
            <GridCol span={12}>
              <Card title="评分分布" style={{ minHeight: 300 }}>
                <Table
                  columns={ratingColumns}
                  data={data.ratingDistribution}
                  rowKey="rating"
                  pagination={false}
                  size="small"
                />
              </Card>
            </GridCol>
            <GridCol span={12}>
              <Card title="处理状态分布" style={{ minHeight: 300 }}>
                <Table
                  columns={[
                    {
                      title: '状态',
                      dataIndex: 'status',
                      render: (value: string) => {
                        const meta = REVIEW_STATUS_META[value];
                        return <Tag color={meta?.color}>{meta?.label ?? value}</Tag>;
                      },
                    },
                    { title: '数量', dataIndex: 'count', width: 140 },
                  ]}
                  data={data.byStatus}
                  rowKey="status"
                  pagination={false}
                  size="small"
                />
              </Card>
            </GridCol>
          </GridRow>

          <GridRow gutter={12} style={{ marginTop: 12 }}>
            <GridCol span={12}>
              <Card title="市场分布" style={{ minHeight: 240 }}>
                <Table columns={storeColumns} data={data.byStore} rowKey="storeType" pagination={false} size="small" />
              </Card>
            </GridCol>
            <GridCol span={12}>
              <Card title="国家/地区 Top 8" style={{ minHeight: 240 }}>
                <Table
                  columns={countryColumns}
                  data={data.byCountry}
                  rowKey="countryCode"
                  pagination={false}
                  size="small"
                  noDataElement="暂无国家数据"
                />
              </Card>
            </GridCol>
          </GridRow>

          <Card title={`每日新增（近 ${days} 天）`} style={{ marginTop: 12 }}>
            <Table columns={trendColumns} data={data.trend} rowKey="bucket" pagination={{ pageSize: 10, sizeCanChange: false }} size="small" />
          </Card>
        </>
      )}
    </div>
  );
}
