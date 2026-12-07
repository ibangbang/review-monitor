import { Table } from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { formatDateTime } from '@/lib/format';

export type ErrorCodeRow = { errorCode: string; count: number; lastAt: string | null };

const columns: TableColumnProps<ErrorCodeRow>[] = [
  { title: '错误码', dataIndex: 'errorCode', render: (value) => <span className="mono">{value}</span> },
  { title: '次数', dataIndex: 'count', width: 100 },
  { title: '最近发生', dataIndex: 'lastAt', width: 180, render: (value) => <span className="muted">{formatDateTime(value)}</span> },
];

export function ErrorCodeTable({ data, loading }: { data: ErrorCodeRow[]; loading?: boolean }) {
  return (
    <Table
      columns={columns}
      data={data}
      rowKey="errorCode"
      pagination={false}
      loading={loading}
      size="small"
      noDataElement="暂无失败记录"
    />
  );
}
