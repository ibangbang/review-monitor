import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Save, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { useActiveWorkspace, useCanManage } from '@/store/session';
import { deleteStoreConnection, fetchStoreConnection, updateStoreConnection, validateStoreConnection } from '@/lib/api/stores';
import { PageHeader, SectionCard, LoadingBlock, ErrorBlock, InfoRow } from '@/components/common/page';
import { ConnectionStatusBadge, StoreBadge } from '@/components/common/status';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { STORE_LABELS } from '@/lib/api/stores';
import { CREDENTIAL_FIELDS } from '@/lib/store-credentials';
import type { StoreConnection } from '@/types/api';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/toast';
import { formatDate, formatRelative } from '@/lib/utils';

export function StoreDetailPage() {
  const { connectionId = '' } = useParams();
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const canManage = useCanManage();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['store-connection', workspaceId ?? '', connectionId],
    queryFn: () => fetchStoreConnection(connectionId, workspaceId as string),
    enabled: Boolean(workspaceId && connectionId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['store-connection'] });
    queryClient.invalidateQueries({ queryKey: ['store-connections'] });
  };

  const renameMutation = useMutation({
    mutationFn: (next: string) => updateStoreConnection(connectionId, { name: next }, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '名称已更新');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const validateMutation = useMutation({
    mutationFn: () => validateStoreConnection(connectionId, workspaceId as string),
    onSuccess: (result) => {
      if (result.valid) toast.push('success', '连接校验通过');
      else toast.push('error', result.message ?? '校验失败');
      invalidate();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '校验失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteStoreConnection(connectionId, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '凭据已删除');
      queryClient.invalidateQueries({ queryKey: ['store-connections'] });
      navigate('/app/stores', { replace: true });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '删除失败'),
  });

  if (detailQuery.isLoading) return <LoadingBlock rows={6} />;
  if (detailQuery.isError || !detailQuery.data) return <ErrorBlock message="凭据不存在" onRetry={() => detailQuery.refetch()} />;

  const connection = detailQuery.data;
  const currentName = name ?? connection.name;

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/app/stores" className="mb-4 inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> 返回商店
      </Link>

      <PageHeader
        title={connection.name}
        breadcrumb={[{ label: '商店', to: '/app/stores' }, { label: connection.name }]}
        meta={
          connection.lastValidatedAt
            ? `最近校验 ${formatRelative(connection.lastValidatedAt)}`
            : '尚未校验，建议先执行一次连接校验'
        }
        actions={
          <div className="flex items-center gap-2">
            <StoreBadge storeType={connection.storeType} />
            <ConnectionStatusBadge status={connection.status} />
          </div>
        }
      />

      {connection.lastErrorMessage ? (
        <div className="mb-4 rounded-lg border border-destructive/20 bg-destructive/[0.04] px-4 py-3 text-[12px] text-destructive">
          <p className="font-medium">{connection.lastErrorCode ?? '校验失败'}</p>
          <p className="mt-0.5">{connection.lastErrorMessage}</p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <SectionCard title="连接信息">
          <InfoRow label="市场">
            <Badge tone="muted">{connection.storeType}</Badge>
          </InfoRow>
          <InfoRow label="绑定应用">{connection.storeAppCount} 个</InfoRow>
          <InfoRow label="创建时间">{formatDate(connection.createdAt)}</InfoRow>
          <InfoRow label="最近校验">
            {connection.lastValidatedAt ? formatDate(connection.lastValidatedAt) : '—'}
          </InfoRow>
        </SectionCard>

        <SectionCard title="操作">
          <div className="space-y-3">
            {canManage ? (
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => setEditOpen(true)}
                disabled={connection.storeType === 'mock'}
              >
                <Pencil className="h-3.5 w-3.5" /> 更新凭据
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start"
              loading={validateMutation.isPending}
              onClick={() => validateMutation.mutate()}
            >
              <Zap className="h-3.5 w-3.5" /> 验证连接
            </Button>
            {canManage ? (
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start border-destructive/30 text-destructive hover:bg-destructive/[0.06] hover:text-destructive"
                loading={deleteMutation.isPending}
                onClick={() => {
                  if (window.confirm('删除凭据后，相关市场绑定将暂停采集。确认删除？')) deleteMutation.mutate();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> 删除凭据
              </Button>
            ) : null}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
            出于安全考虑不提供凭据回显；更新时需完整填写新的凭据内容，保存后请重新执行一次校验。
          </p>
        </SectionCard>
      </div>

      {canManage ? (
        <SectionCard title="重命名" className="mt-5">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <Label htmlFor="conn-rename">凭据名称</Label>
              <Input id="conn-rename" value={currentName} onChange={(event) => setName(event.target.value)} />
            </div>
            <Button
              disabled={!currentName.trim() || currentName === connection.name}
              loading={renameMutation.isPending}
              onClick={() => renameMutation.mutate(currentName.trim())}
            >
              <Save /> 保存
            </Button>
          </div>
        </SectionCard>
      ) : null}

      <EditCredentialsDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        connection={connection}
        workspaceId={workspaceId as string}
        onSaved={invalidate}
      />
    </div>
  );
}

function EditCredentialsDialog({
  open,
  onClose,
  connection,
  workspaceId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  connection: StoreConnection;
  workspaceId: string;
  onSaved: () => void;
}) {
  const toast = useToast();
  const fields = connection.storeType === 'mock' ? [] : CREDENTIAL_FIELDS[connection.storeType];
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => updateStoreConnection(connection.id, { credentials: values }, workspaceId),
    onSuccess: () => {
      toast.push('success', '凭据已更新');
      onSaved();
      onClose();
      setValues({});
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : '更新失败'),
  });

  function submit() {
    const missing = fields.find((field) => !values[field.key]?.trim());
    if (missing) {
      setError(`请填写 ${missing.label}`);
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="更新市场凭据"
      description="出于安全考虑不会回显已有凭据，请完整填写新的凭证内容。"
    >
      <div className="space-y-4">
        <div>
          <Label>市场</Label>
          <div className="flex h-8 items-center rounded-md border border-dashed border-border/80 bg-muted/40 px-2.5 text-[12.5px] text-muted-foreground">
            {STORE_LABELS[connection.storeType] ?? connection.storeType}
            <span className="ml-2 text-[11px]">市场类型保存后不可修改</span>
          </div>
        </div>

        {fields.map((field) => (
          <div key={field.key}>
            <Label htmlFor={`edit-cred-${field.key}`} hint={field.hint}>
              {field.label}
            </Label>
            {field.multiline ? (
              <Textarea
                id={`edit-cred-${field.key}`}
                value={values[field.key] ?? ''}
                placeholder={field.placeholder}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              />
            ) : (
              <Input
                id={`edit-cred-${field.key}`}
                value={values[field.key] ?? ''}
                placeholder={field.placeholder}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              />
            )}
          </div>
        ))}

        <FieldError message={error ?? undefined} />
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
