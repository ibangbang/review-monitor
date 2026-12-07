import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useActiveWorkspace, useCanManage, useSession } from '@/store/session';
import {
  fetchAiSettings,
  fetchWorkspace,
  fetchWorkspaceMembers,
  inviteWorkspaceMember,
  removeWorkspaceMember,
  updateAiSettings,
  updateWorkspace,
  updateWorkspaceMemberRole,
  type AiMode,
  type WorkspaceMember,
  type WorkspaceMemberRole,
} from '@/lib/api/auth';
import { qk } from '@/lib/queryKeys';
import { PageHeader, SectionCard, LoadingBlock, ErrorBlock } from '@/components/common/page';
import { FieldError } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedGroup, SegmentedItem } from '@/components/ui/segmented';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';

const ROLE_LABELS: Record<string, string> = { owner: '拥有者', admin: '管理员', member: '成员' };

export function SettingsWorkspacePage() {
  const workspace = useActiveWorkspace();
  const canManage = useCanManage();
  const isOwner = workspace?.role === 'owner';
  const currentUserId = useSession((state) => state.user?.id);
  const queryClient = useQueryClient();
  const toast = useToast();
  const workspaceId = workspace?.publicId ?? null;
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member'>('member');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<AiMode>('disabled');
  const [aiProvider, setAiProvider] = useState('openai');
  const [aiModel, setAiModel] = useState('gpt-4o-mini');
  const [aiKey, setAiKey] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: qk.workspace(workspaceId ?? ''),
    queryFn: () => fetchWorkspace(workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const membersQuery = useQuery({
    queryKey: qk.members(workspaceId ?? ''),
    queryFn: () => fetchWorkspaceMembers(workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const aiQuery = useQuery({
    queryKey: ['workspace-ai-settings', workspaceId],
    queryFn: () => fetchAiSettings(workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    if (detailQuery.data) setName(detailQuery.data.name);
  }, [detailQuery.data]);

  useEffect(() => {
    if (!aiQuery.data) return;
    setAiMode(aiQuery.data.mode);
    if (aiQuery.data.provider) setAiProvider(aiQuery.data.provider);
    if (aiQuery.data.model) setAiModel(aiQuery.data.model);
  }, [aiQuery.data]);

  const refreshMembers = () => {
    queryClient.invalidateQueries({ queryKey: qk.members(workspaceId ?? '') });
    queryClient.invalidateQueries({ queryKey: qk.workspace(workspaceId ?? '') });
    queryClient.invalidateQueries({ queryKey: qk.me });
  };

  const mutation = useMutation({
    mutationFn: () => updateWorkspace(workspaceId as string, { name: name.trim() }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.me });
      queryClient.invalidateQueries({ queryKey: qk.workspace(workspaceId ?? '') });
      toast.push('success', '工作区名称已更新');
    },
    onError: (cause: unknown) => setError(cause instanceof Error ? cause.message : '保存失败'),
  });

  const aiMutation = useMutation({
    mutationFn: () =>
      updateAiSettings(workspaceId as string, {
        mode: aiMode,
        provider: aiMode === 'byok' ? aiProvider : null,
        model: aiMode === 'byok' ? aiModel.trim() : null,
        // 留空表示不修改已保存的密钥。
        ...(aiKey.trim() ? { apiKey: aiKey.trim() } : {}),
      }),
    onSuccess: () => {
      setAiKey('');
      setAiError(null);
      queryClient.invalidateQueries({ queryKey: ['workspace-ai-settings', workspaceId] });
      toast.push('success', 'AI 设置已保存');
    },
    onError: (cause: unknown) => setAiError(cause instanceof Error ? cause.message : '保存失败'),
  });

  const clearAiKeyMutation = useMutation({
    mutationFn: () => updateAiSettings(workspaceId as string, { apiKey: null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspace-ai-settings', workspaceId] });
      toast.push('success', '已清除保存的密钥');
    },
    onError: (cause: unknown) => setAiError(cause instanceof Error ? cause.message : '清除失败'),
  });

  const inviteMutation = useMutation({
    mutationFn: () =>
      inviteWorkspaceMember(workspaceId as string, {
        email: inviteEmail.trim(),
        role: inviteRole,
      }),
    onSuccess: () => {
      setInviteOpen(false);
      setInviteEmail('');
      setInviteRole('member');
      setInviteError(null);
      refreshMembers();
      toast.push('success', '成员已加入工作区');
    },
    onError: (cause: unknown) => setInviteError(cause instanceof Error ? cause.message : '邀请失败'),
  });

  const roleMutation = useMutation({
    mutationFn: (input: { userPublicId: string; role: WorkspaceMemberRole }) =>
      updateWorkspaceMemberRole(workspaceId as string, input.userPublicId, input.role),
    onSuccess: () => {
      setMemberError(null);
      refreshMembers();
      toast.push('success', '成员角色已更新');
    },
    onError: (cause: unknown) => setMemberError(cause instanceof Error ? cause.message : '角色更新失败'),
  });

  const removeMutation = useMutation({
    mutationFn: (userPublicId: string) => removeWorkspaceMember(workspaceId as string, userPublicId),
    onSuccess: () => {
      setMemberError(null);
      refreshMembers();
      toast.push('success', '成员已移除');
    },
    onError: (cause: unknown) => setMemberError(cause instanceof Error ? cause.message : '移除失败'),
  });

  const roleOptionsFor = (member: WorkspaceMember) => {
    if (isOwner) return ['owner', 'admin', 'member'] as const;
    return member.role === 'owner' ? (['owner'] as const) : (['admin', 'member'] as const);
  };

  return (
    <div>
      <PageHeader
        title="工作区设置"
        description="管理工作区名称与成员权限。"
      />

      {detailQuery.isError ? (
        <ErrorBlock message="工作区信息加载失败" onRetry={() => detailQuery.refetch()} />
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <SectionCard title="基本信息" description={canManage ? '仅拥有者与管理员可修改。' : '你没有修改工作区设置的权限。'}>
          {detailQuery.isLoading ? (
            <LoadingBlock rows={3} />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                setError(null);
                if (name.trim().length < 1) {
                  setError('工作区名称不能为空');
                  return;
                }
                mutation.mutate();
              }}
            >
              <div>
                <Label htmlFor="workspaceName">工作区名称</Label>
                <Input
                  id="workspaceName"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={80}
                  disabled={!canManage}
                  placeholder="例如：Acme 移动团队"
                />
              </div>
              <div>
                <Label htmlFor="workspaceId">工作区标识</Label>
                <Input id="workspaceId" value={workspaceId ?? ''} readOnly disabled />
              </div>
              {detailQuery.data?.createdAt ? (
                <p className="text-[11px] text-muted-foreground">创建于 {formatDate(detailQuery.data.createdAt)}</p>
              ) : null}
              {error ? <p className="text-[12px] text-destructive">{error}</p> : null}
              {canManage ? (
                <Button type="submit" size="sm" loading={mutation.isPending}>
                  保存修改
                </Button>
              ) : null}
            </form>
          )}
        </SectionCard>

        <SectionCard
          title="成员"
          description={`共 ${membersQuery.data?.length ?? 0} 人`}
          bodyClassName="p-0"
          action={
            canManage ? (
              <Button
                size="xs"
                onClick={() => {
                  setInviteError(null);
                  setInviteOpen(true);
                }}
              >
                <Plus />
                邀请成员
              </Button>
            ) : null
          }
        >
          {membersQuery.isLoading ? (
            <LoadingBlock rows={4} />
          ) : (
            <>
              {memberError ? (
                <p className="border-b border-border/70 px-5 py-2 text-[12px] text-destructive">{memberError}</p>
              ) : null}
              <Table>
                <THead>
                  <TR>
                    <TH className="w-full">成员</TH>
                    <TH className="text-right">角色</TH>
                    {canManage ? <TH className="w-[4.5rem] text-right">操作</TH> : null}
                  </TR>
                </THead>
                <TBody>
                  {(membersQuery.data ?? []).map((member) => {
                    const isSelf = member.userPublicId === currentUserId;
                    const locked =
                      !canManage || isSelf || (member.role === 'owner' && !isOwner);
                    return (
                      <TR key={member.userPublicId}>
                        <TD className="max-w-0 whitespace-normal">
                          <p className="truncate text-[12px] font-medium">
                            {member.displayName ?? member.email}
                            {isSelf ? <span className="ml-1 text-[11px] text-muted-foreground">（你）</span> : null}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">{member.email}</p>
                          <p className="text-[11px] text-muted-foreground">加入于 {formatDate(member.joinedAt)}</p>
                        </TD>
                        <TD className="text-right">
                          {canManage && !isSelf && !locked ? (
                            <Select
                              className="ml-auto h-7 w-[6.5rem] text-[12px]"
                              value={member.role}
                              disabled={roleMutation.isPending}
                              onChange={(event) =>
                                roleMutation.mutate({
                                  userPublicId: member.userPublicId,
                                  role: event.target.value as WorkspaceMemberRole,
                                })
                              }
                            >
                              {roleOptionsFor(member).map((role) => (
                                <option key={role} value={role}>
                                  {ROLE_LABELS[role]}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <Badge tone="neutral">{ROLE_LABELS[member.role] ?? member.role}</Badge>
                          )}
                        </TD>
                        {canManage ? (
                          <TD className="text-right">
                            {!locked ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={removeMutation.isPending}
                                onClick={() => {
                                  if (window.confirm(`确定将 ${member.email} 移出工作区？`)) {
                                    removeMutation.mutate(member.userPublicId);
                                  }
                                }}
                              >
                                移除
                              </Button>
                            ) : null}
                          </TD>
                        ) : null}
                      </TR>
                    );
                  })}
                  {!membersQuery.data?.length ? (
                    <TR key="empty">
                      <TD colSpan={canManage ? 3 : 2} className="py-6 text-center text-[12px] text-muted-foreground">
                        暂无成员
                      </TD>
                    </TR>
                  ) : null}
                </TBody>
              </Table>
            </>
          )}
        </SectionCard>

        <SectionCard
          title="AI 分析"
          description="为后续接入模型能力预留配置。当前评论情感与主题由内置规则引擎完成，不依赖外部服务。"
        >
          {aiQuery.isError ? (
            <ErrorBlock message="AI 设置加载失败" onRetry={() => aiQuery.refetch()} />
          ) : aiQuery.isLoading ? (
            <LoadingBlock rows={3} />
          ) : (
            <div className="space-y-4">
              <div>
                <Label hint="仅拥有者与管理员可修改">使用方式</Label>
                <SegmentedGroup className="w-full sm:w-auto">
                  <SegmentedItem active={aiMode === 'disabled'} onClick={() => setAiMode('disabled')}>
                    未启用
                  </SegmentedItem>
                  <SegmentedItem active={aiMode === 'platform'} onClick={() => setAiMode('platform')}>
                    平台托管
                  </SegmentedItem>
                  <SegmentedItem active={aiMode === 'byok'} onClick={() => setAiMode('byok')}>
                    自带 Key
                  </SegmentedItem>
                </SegmentedGroup>
                <p className="mt-1.5 text-[11.5px] text-muted-foreground">
                  {aiMode === 'disabled'
                    ? '不使用任何模型能力，评论分析保持本地规则引擎。'
                    : aiMode === 'platform'
                      ? '由平台统一提供模型调用额度，接入后开放（当前仅保存设置）。'
                      : '使用你自己在服务商申请的 API Key，密钥加密存储，保存后不再回传明文。'}
                </p>
              </div>

              {aiMode === 'byok' ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="ai-provider">服务商</Label>
                    <Select id="ai-provider" value={aiProvider} onChange={(event) => setAiProvider(event.target.value)}>
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="azure-openai">Azure OpenAI</option>
                      <option value="custom">自定义（兼容 OpenAI 协议）</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="ai-model">模型</Label>
                    <Input
                      id="ai-model"
                      value={aiModel}
                      onChange={(event) => setAiModel(event.target.value)}
                      placeholder="gpt-4o-mini"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="ai-key" hint={aiQuery.data?.hasApiKey ? '已保存，留空则不修改' : '仅保存密文'}>
                      API Key
                    </Label>
                    <Input
                      id="ai-key"
                      type="password"
                      value={aiKey}
                      onChange={(event) => setAiKey(event.target.value)}
                      placeholder={aiQuery.data?.hasApiKey ? '••••••••（已保存）' : '粘贴服务商 API Key'}
                      autoComplete="off"
                    />
                  </div>
                </div>
              ) : null}

              {aiQuery.data?.hasApiKey ? (
                <div className="flex items-center justify-between rounded-lg border bg-muted/20 px-3 py-2 text-[12px]">
                  <span className="text-muted-foreground">已保存一个加密的 API Key</span>
                  {canManage ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      loading={clearAiKeyMutation.isPending}
                      onClick={() => clearAiKeyMutation.mutate()}
                    >
                      清除
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <FieldError message={aiError ?? undefined} />

              {canManage ? (
                <div className="flex justify-end">
                  <Button size="sm" loading={aiMutation.isPending} onClick={() => aiMutation.mutate()}>
                    保存设置
                  </Button>
                </div>
              ) : (
                <p className="text-[11.5px] text-muted-foreground">你没有修改 AI 设置的权限。</p>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="邀请成员"
        description="按邮箱邀请已注册用户加入当前工作区。"
        footer={
          <>
            <Button size="sm" variant="outline" onClick={() => setInviteOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              loading={inviteMutation.isPending}
              onClick={() => {
                setInviteError(null);
                if (!inviteEmail.trim()) {
                  setInviteError('请输入邮箱');
                  return;
                }
                inviteMutation.mutate();
              }}
            >
              发送邀请
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="inviteEmail" hint="对方需先注册 ReviewMonitor">
              邮箱
            </Label>
            <Input
              id="inviteEmail"
              type="email"
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="teammate@example.com"
              autoComplete="off"
            />
          </div>
          <div>
            <Label htmlFor="inviteRole">角色</Label>
            <Select
              id="inviteRole"
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value as 'admin' | 'member')}
            >
              <option value="member">成员</option>
              <option value="admin">管理员</option>
            </Select>
            <p className="mt-1 text-[11px] text-muted-foreground">
              管理员可以管理工作区设置与成员；拥有者角色只能在成员列表里调整。
            </p>
          </div>
          {inviteError ? <p className="text-[12px] text-destructive">{inviteError}</p> : null}
        </div>
      </Dialog>
    </div>
  );
}
