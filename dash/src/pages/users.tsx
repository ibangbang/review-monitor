import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Input, Message, Modal, Select, Table, Tag } from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { fetchUsers, resetUserPassword } from '@/lib/api/admin';
import type { AdminUser } from '@/types/admin';
import { formatDateTime } from '@/lib/format';

const PAGE_SIZE = 20;

const STATUS_META: Record<string, { label: string; color: string }> = {
  active: { label: '正常', color: 'green' },
  disabled: { label: '已禁用', color: 'red' },
  pending: { label: '待验证', color: 'orange' },
};

export function UsersPage() {
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>('');
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const resetMutation = useMutation({
    mutationFn: (input: { userId: string; password: string }) =>
      resetUserPassword(input.userId, input.password),
    onSuccess: () => {
      Message.success('密码已重置，该用户的登录会话已全部失效');
      setResetTarget(null);
      setNewPassword('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error: unknown) => Message.error(error instanceof Error ? error.message : '重置失败'),
  });

  const generatePassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    const bytes = new Uint32Array(16);
    crypto.getRandomValues(bytes);
    setNewPassword(Array.from(bytes, (value) => alphabet[value % alphabet.length]).join(''));
  };

  const query = useQuery({
    queryKey: ['admin', 'users', { keyword, status, page }],
    queryFn: () => fetchUsers({ keyword: keyword || undefined, status: status || undefined, page, pageSize: PAGE_SIZE }),
  });

  const columns: TableColumnProps<AdminUser>[] = [
    {
      title: '用户',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 500 }}>{record.displayName ?? record.email}</div>
          <div className="muted">{record.email}</div>
        </div>
      ),
    },
    {
      title: '状态',
      render: (_, record) => {
        const meta = STATUS_META[record.status] ?? { label: record.status, color: 'gray' };
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    { title: '工作区', dataIndex: 'workspaceCount', width: 100 },
    {
      title: '邮箱验证',
      render: (_, record) =>
        record.emailVerifiedAt ? <span className="muted">{formatDateTime(record.emailVerifiedAt)}</span> : <span className="muted">未验证</span>,
      width: 180,
    },
    { title: '注册时间', render: (_, record) => formatDateTime(record.createdAt), width: 180 },
    {
      title: '用户 ID',
      render: (_, record) => <span className="mono muted">{record.id}</span>,
      width: 220,
    },
    {
      title: '操作',
      width: 100,
      render: (_, record) => (
        <Button
          type="text"
          size="small"
          onClick={() => {
            setResetTarget(record);
            setNewPassword('');
          }}
        >
          重置密码
        </Button>
      ),
    },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>用户</h2>
          <p>平台注册用户列表，可按关键字与状态检索；管理员可代用户重置密码。</p>
        </div>
      </div>

      <Card>
        <div className="filter-bar">
          <Input.Search
            allowClear
            placeholder="搜索邮箱 / 显示名称"
            style={{ width: 260 }}
            onSearch={(value) => {
              setKeyword(value.trim());
              setPage(1);
            }}
          />
          <Select
            placeholder="状态"
            allowClear
            style={{ width: 140 }}
            value={status || undefined}
            onChange={(value) => {
              setStatus(value ?? '');
              setPage(1);
            }}
          >
            <Select.Option value="active">正常</Select.Option>
            <Select.Option value="disabled">已禁用</Select.Option>
            <Select.Option value="pending">待验证</Select.Option>
          </Select>
          <span className="muted">共 {query.data?.meta.total ?? 0} 位用户</span>
        </div>

        <Table
          rowKey="id"
          columns={columns}
          data={query.data?.items ?? []}
          loading={query.isLoading}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: query.data?.meta.total ?? 0,
            showTotal: true,
            onChange: (next) => setPage(next),
          }}
        />
      </Card>

      <Modal
        visible={Boolean(resetTarget)}
        title="重置用户密码"
        onCancel={() => {
          setResetTarget(null);
          setNewPassword('');
        }}
        onOk={() => {
          if (newPassword.length < 12) {
            Message.warning('密码至少 12 位');
            return;
          }
          resetMutation.mutate({ userId: resetTarget!.id, password: newPassword });
        }}
        confirmLoading={resetMutation.isPending}
        okText="确认重置"
        cancelText="取消"
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <p className="muted" style={{ margin: 0 }}>
            为 <strong>{resetTarget?.email}</strong> 设置新密码。重置后该用户的所有登录会话立即失效，请通过安全渠道把新密码交给对方。
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <Input.Password
              value={newPassword}
              onChange={setNewPassword}
              placeholder="12–64 位，建议使用随机密码"
              visibilityToggle
              style={{ flex: 1 }}
            />
            <Button onClick={generatePassword}>生成随机密码</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
