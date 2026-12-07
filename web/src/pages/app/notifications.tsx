import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellPlus, BellRing, MessageSquare, Pencil, Plus, Send, Trash2, Webhook } from 'lucide-react';
import { useActiveWorkspace, useCanManage } from '@/store/session';
import { qk } from '@/lib/queryKeys';
import {
  clearNotificationHistory,
  createChannel,
  createRule,
  deleteChannel,
  deleteRule,
  fetchChannels,
  fetchNotificationHistory,
  fetchRules,
  testChannel,
  updateChannel,
  updateRule,
} from '@/lib/api/notifications';
import { fetchApplications } from '@/lib/api/applications';
import type { ChannelType, NotificationChannel, NotificationRule } from '@/types/api';
import { PageHeader, SectionCard, LoadingBlock } from '@/components/common/page';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { SegmentedGroup, SegmentedItem, ToggleChip } from '@/components/ui/segmented';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { formatDate, formatRelative } from '@/lib/utils';

const DEFAULT_CHANNEL_NAMES: Record<ChannelType, string> = {
  telegram: 'Telegram 通知',
  webhook: 'Webhook 通知',
  feishu: '飞书通知',
};

const CHANNEL_LABELS: Record<string, string> = {
  telegram: 'Telegram',
  webhook: 'Webhook',
  feishu: '飞书',
};

/** 老数据里飞书机器人被存成 webhook 渠道，按地址域名显示为飞书。 */
function channelKind(channel: NotificationChannel): ChannelType {
  if (channel.channelType !== 'webhook') return channel.channelType;
  const url = String(channel.configPreview?.url ?? '');
  return /^https:\/\/(open\.feishu\.cn|open\.larksuite\.com)\//.test(url) ? 'feishu' : 'webhook';
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  'review.created': '新评论',
  'review.updated': '评论更新',
  'review.spike': '差评激增',
  'review.digest': '每日摘要',
  'sync.failed': '同步失败',
  'auth.invalid': '凭据失效',
};

/** spike/digest 是「窗口 + 阈值」型规则，其余是「逐条评论」型。 */
const isWindowEvent = (eventType: string) =>
  eventType === 'review.spike' || eventType === 'review.digest';

const HISTORY_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'muted' }> = {
  sent: { label: '已发送', tone: 'success' },
  pending: { label: '排队中', tone: 'warning' },
  running: { label: '发送中', tone: 'warning' },
  failed: { label: '发送失败', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'muted' },
};

export function NotificationsPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const canManage = useCanManage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [channelOpen, setChannelOpen] = useState(false);
  /** 非 null 时弹窗进入编辑模式（渠道类型不可改，凭据字段留空表示保持不变）。 */
  const [editingChannel, setEditingChannel] = useState<NotificationChannel | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<NotificationRule | null>(null);

  const channelsQuery = useQuery({
    queryKey: qk.channels(workspaceId ?? ''),
    queryFn: () => fetchChannels(workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const rulesQuery = useQuery({
    queryKey: qk.rules(workspaceId ?? ''),
    queryFn: () => fetchRules(workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const appsQuery = useQuery({
    queryKey: qk.applications(workspaceId ?? '', { pageSize: 100 }),
    queryFn: () => fetchApplications({ pageSize: 100 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const historyQuery = useQuery({
    queryKey: qk.history(workspaceId ?? '', { pageSize: 30 }),
    queryFn: () => fetchNotificationHistory({ pageSize: 30 }, workspaceId as string),
    enabled: Boolean(workspaceId),
  });

  const clearHistory = useMutation({
    mutationFn: () => clearNotificationHistory(workspaceId as string),
    onSuccess: (result) => {
      toast.push('success', result.deleted ? `已清空 ${result.deleted} 条记录` : '没有可清空的记录');
      queryClient.invalidateQueries({ queryKey: qk.history(workspaceId ?? '', { pageSize: 30 }) });
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '清空失败'),
  });

  const invalidateChannels = () => queryClient.invalidateQueries({ queryKey: ['notification-channels'] });
  const invalidateRules = () => queryClient.invalidateQueries({ queryKey: ['notification-rules'] });

  const testMutation = useMutation({
    mutationFn: (id: string) => testChannel(id, workspaceId as string),
    onSuccess: (result) => {
      if (result.success) {
        toast.push('success', '测试消息已发送，请到群聊确认');
      } else {
        const detail = [result.errorCode, result.errorMessage].filter(Boolean).join('：');
        toast.push('error', detail || '测试发送失败');
      }
      invalidateChannels();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '测试发送失败'),
  });

  const toggleChannel = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      updateChannel(id, { enabled }, workspaceId as string),
    onSuccess: invalidateChannels,
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const deleteChannelMutation = useMutation({
    mutationFn: (id: string) => deleteChannel(id, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '渠道已删除');
      invalidateChannels();
      invalidateRules();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '删除失败'),
  });

  const toggleRule = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => updateRule(id, { enabled }, workspaceId as string),
    onSuccess: invalidateRules,
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '更新失败'),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => deleteRule(id, workspaceId as string),
    onSuccess: () => {
      toast.push('success', '规则已删除');
      invalidateRules();
    },
    onError: (error: unknown) => toast.push('error', error instanceof Error ? error.message : '删除失败'),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="通知"
        description="低星评论与同步异常可即时推送到 Telegram 群组或企业 Webhook。"
        meta="通知与采集解耦：发送失败会自动重试，不会影响评论采集"
        actions={
          canManage ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setChannelOpen(true)}>
                <Plus /> 通知渠道
              </Button>
              <Button size="sm" onClick={() => setRuleOpen(true)}>
                <BellPlus /> 通知规则
              </Button>
            </>
          ) : null
        }
      />


        <SectionCard
          title="通知渠道"
          description="飞书 / Telegram 机器人或 Webhook 地址"
          bodyClassName={channelsQuery.data?.length ? 'p-0' : undefined}
        >
          {channelsQuery.isLoading ? (
            <LoadingBlock rows={3} />
          ) : !channelsQuery.data?.length ? (
            <EmptyState
              icon={BellRing}
              title="还没有通知渠道"
              description="添加飞书、Telegram 机器人或 Webhook，即可接收低星评论与告警。"
              action={
                canManage ? (
                  <Button size="sm" onClick={() => setChannelOpen(true)}>
                    <Plus /> 添加渠道
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y">
              {channelsQuery.data.map((channel: NotificationChannel) => (
                <li key={channel.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 first:pt-3.5 last:pb-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">
                        {channelKind(channel) === 'telegram' ? (
                          <Send className="h-3.5 w-3.5" />
                        ) : channelKind(channel) === 'feishu' ? (
                          <MessageSquare className="h-3.5 w-3.5" />
                        ) : (
                          <Webhook className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <p className="truncate text-[13px] font-medium">{channel.name}</p>
                      <Badge tone="muted">{CHANNEL_LABELS[channelKind(channel)]}</Badge>
                      {!channel.enabled ? <Badge tone="muted">已停用</Badge> : null}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {channel.channelType === 'telegram'
                        ? `Chat ${String(channel.configPreview.chatId ?? '—')} · Token ${String(channel.configPreview.botTokenMasked ?? '••••')}`
                        : String(channel.configPreview.url ?? '—')}
                      {channel.channelType !== 'telegram' && channel.configPreview.secretConfigured
                        ? ' · 已开启签名校验'
                        : ''}
                      {channel.lastTestedAt ? ` · 最近测试 ${formatRelative(channel.lastTestedAt)}` : ''}
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={channel.enabled}
                        disabled={toggleChannel.isPending}
                        onChange={(next) => toggleChannel.mutate({ id: channel.id, enabled: next })}
                      />
                      <Button variant="ghost" size="icon-xs" aria-label="编辑渠道" onClick={() => setEditingChannel(channel)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        loading={testMutation.isPending && testMutation.variables === channel.id}
                        onClick={() => testMutation.mutate(channel.id)}
                      >
                        测试
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="删除渠道"
                        onClick={() => {
                          if (window.confirm('删除渠道会同时从规则中移除，确认删除？')) deleteChannelMutation.mutate(channel.id);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="通知规则"
          description="按事件与评分范围筛选，可限定应用与渠道"
          bodyClassName={rulesQuery.data?.length ? 'p-0' : undefined}
        >
          {rulesQuery.isLoading ? (
            <LoadingBlock rows={3} />
          ) : !rulesQuery.data?.length ? (
            <EmptyState
              icon={BellPlus}
              title="还没有通知规则"
              description="例如：新评论中 1–2 星，推送到运营群。"
              action={
                canManage ? (
                  <Button size="sm" onClick={() => setRuleOpen(true)}>
                    <Plus /> 添加规则
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y">
              {rulesQuery.data.map((rule: NotificationRule) => (
                <li key={rule.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 first:pt-3.5 last:pb-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[13px] font-medium">{rule.name}</p>
                      <Badge tone="primary">{EVENT_TYPE_LABELS[rule.eventType] ?? rule.eventType}</Badge>
                      {!rule.enabled ? <Badge tone="muted">已停用</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {rule.eventType === 'review.spike'
                        ? `最近 ${rule.windowMinutes ?? 60} 分钟 ${rule.thresholdCount ?? 3} 条 ${rule.maxRating ?? 2} 星及以下 · `
                        : rule.eventType === 'review.digest'
                          ? `每 ${Math.round((rule.windowMinutes ?? 1440) / 60)} 小时汇总一次 · `
                          : `评分 ${rule.minRating ?? 1}–${rule.maxRating ?? 5} 星 · `}
                      {rule.applicationIds?.length ? `${rule.applicationIds.length} 个应用` : '全部应用'} ·{''}
                      {rule.channelIds?.length ?? channelsQuery.data?.length ?? 0} 个渠道
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={rule.enabled}
                        disabled={toggleRule.isPending}
                        onChange={(next) => toggleRule.mutate({ id: rule.id, enabled: next })}
                      />
                      <Button variant="ghost" size="icon-xs" aria-label="编辑规则" onClick={() => setEditingRule(rule)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="删除规则"
                        onClick={() => {
                          if (window.confirm('确认删除该规则？')) deleteRuleMutation.mutate(rule.id);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="发送记录"
          description="最近 30 条通知投递结果"
          bodyClassName={historyQuery.data?.items.length ? 'p-0' : undefined}
          action={
            canManage ? (
              <Button
                variant="outline"
                size="xs"
                disabled={!historyQuery.data?.items.length}
                loading={clearHistory.isPending}
                onClick={() => {
                  if (window.confirm('确认清空发送记录？仅清除已结束（成功 / 失败 / 已取消）的记录，不影响排队中的通知。')) {
                    clearHistory.mutate();
                  }
                }}
              >
                <Trash2 /> 清空记录
              </Button>
            ) : null
          }
        >
          {historyQuery.isLoading ? (
            <LoadingBlock rows={5} />
          ) : !historyQuery.data?.items.length ? (
            <EmptyState icon={BellRing} title="还没有发送记录" description="触发规则后，这里会显示投递结果与失败原因。" />
          ) : (
            <ul className="divide-y">
              {historyQuery.data.items.map((item) => {
                const status = HISTORY_STATUS[item.status] ?? { label: item.status, tone: 'muted' as const };
                return (
                  <li key={item.id} className="flex items-start justify-between gap-3 px-5 py-3 first:pt-3.5 last:pb-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">{String(item.payload.title ?? item.eventType)}</p>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {item.channel?.name ?? '未知渠道'} · {EVENT_TYPE_LABELS[item.eventType] ?? item.eventType} ·{''}
                        {formatDate(item.createdAt)}
                      </p>
                      {item.errorMessage ? (
                        <p
                          className="mt-0.5 max-w-[62ch] truncate text-[11px] text-destructive"
                          title={`${item.errorCode}：${item.errorMessage}`}
                        >
                          {item.errorCode}：{item.errorMessage}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                      <span className="text-[11px] text-muted-foreground">
                        {item.attempts}/{item.maxAttempts}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

      <ChannelDialog
        open={channelOpen || Boolean(editingChannel)}
        channel={editingChannel}
        onClose={() => {
          setChannelOpen(false);
          setEditingChannel(null);
        }}
        workspaceId={workspaceId as string}
      />
      <RuleDialog
        open={ruleOpen || Boolean(editingRule)}
        rule={editingRule}
        onClose={() => {
          setRuleOpen(false);
          setEditingRule(null);
        }}
        workspaceId={workspaceId as string}
        channels={channelsQuery.data ?? []}
        applications={appsQuery.data?.items.map((app) => ({ id: app.id, name: app.name })) ?? []}
      />
    </div>
  );
}

function ChannelDialog({
  open,
  onClose,
  workspaceId,
  channel,
}: {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  channel: NotificationChannel | null;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const editing = Boolean(channel);
  const [channelType, setChannelType] = useState<ChannelType>('telegram');
  const [name, setName] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setClearSecret(false);
    setBotToken('');
    setChatId('');
    setUrl('');
    setSecret('');
    if (channel) {
      setChannelType(channel.channelType as ChannelType);
      setName(channel.name);
    } else {
      setChannelType('telegram');
      setName('');
    }
  }, [open, channel]);

  const mutation = useMutation({
    mutationFn: () => {
      const finalName = name.trim() || DEFAULT_CHANNEL_NAMES[channelType];
      if (!editing) {
        return createChannel(
          {
            channelType,
            name: finalName,
            config:
              channelType === 'telegram'
                ? { botToken: botToken.trim(), chatId: chatId.trim() }
                : { url: url.trim(), ...(secret.trim() ? { secret: secret.trim() } : {}) },
          },
          workspaceId,
        );
      }
      // 编辑：留空的字段不传，服务端按「保持不变」合并；勾选移除时传 null 删除密钥。
      const config: Record<string, unknown> = {};
      if (channelType === 'telegram') {
        if (botToken.trim()) config.botToken = botToken.trim();
        if (chatId.trim()) config.chatId = chatId.trim();
      } else {
        if (url.trim()) config.url = url.trim();
        if (secret.trim()) config.secret = secret.trim();
        else if (clearSecret) config.secret = null;
      }
      return updateChannel(
        channel!.id,
        { name: finalName, ...(Object.keys(config).length ? { config } : {}) },
        workspaceId,
      );
    },
    onSuccess: () => {
      toast.push('success', editing ? '渠道已更新' : '渠道已创建');
      queryClient.invalidateQueries({ queryKey: qk.channels(workspaceId) });
      onClose();
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : editing ? '保存失败' : '创建失败'),
  });

  function submit() {
    if (channelType === 'telegram' && !editing) {
      if (!botToken.trim() || !chatId.trim()) {
        setError('请填写 Bot Token 与 Chat ID');
        return;
      }
    } else if (channelType !== 'telegram' && !editing && !url.trim()) {
      setError(channelType === 'feishu' ? '请填写飞书机器人 Webhook 地址' : '请填写 Webhook 地址');
      return;
    }
    if (channelType === 'feishu' && url.trim() && !/^https:\/\/open\.(feishu\.cn|larksuite\.com)\//.test(url.trim())) {
      setError('飞书机器人地址应以 https://open.feishu.cn/open-apis/bot/v2/hook/ 或 open.larksuite.com 开头');
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? '编辑通知渠道' : '添加通知渠道'}
      description={editing ? '留空的凭据字段保持原值，渠道类型不可修改。' : undefined}
    >
      <div className="space-y-4">
        <div>
          <Label>渠道类型</Label>
          {editing ? (
            <p className="text-[13px]">{CHANNEL_LABELS[channelType] ?? channelType}</p>
          ) : (
            <SegmentedGroup className="w-full">
              {(['telegram', 'webhook'] as const).map((type) => (
                <SegmentedItem
                  key={type}
                  active={channelType === type}
                  className="flex-1"
                  onClick={() => setChannelType(type)}
                >
                  {type === 'telegram' ? 'Telegram' : 'Webhook'}
                </SegmentedItem>
              ))}
            </SegmentedGroup>
          )}
        </div>

        <div>
          <Label htmlFor="ch-name">名称</Label>
          <Input id="ch-name" value={name} placeholder="例如：运营低星群" onChange={(event) => setName(event.target.value)} />
        </div>

        {channelType === 'telegram' ? (
          <>
            <div>
              <Label htmlFor="ch-token" hint={editing ? '留空保持不变' : '从 @BotFather 获取'}>
                Bot Token
              </Label>
              <Input
                id="ch-token"
                value={botToken}
                placeholder={editing ? '留空保持不变' : '123456789:AA…'}
                onChange={(event) => setBotToken(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="ch-chat" hint={editing ? '留空保持不变' : '@channel 或数字 chat id'}>
                Chat ID
              </Label>
              <Input id="ch-chat" value={chatId} placeholder={editing ? '留空保持不变' : '-1001234567890'} onChange={(event) => setChatId(event.target.value)} />
            </div>
          </>
        ) : (
          <>
            <div>
              <Label
                htmlFor="ch-url"
                hint={editing ? '留空保持不变' : channelType === 'feishu' ? '群设置 → 群机器人 → 添加自定义机器人' : undefined}
              >
                {channelType === 'feishu' ? '飞书机器人 Webhook' : 'Webhook 地址'}
              </Label>
              <Input
                id="ch-url"
                value={url}
                placeholder={
                  editing
                    ? '留空保持不变'
                    : channelType === 'feishu'
                      ? 'https://open.feishu.cn/open-apis/bot/v2/hook/…'
                      : 'https://…'
                }
                onChange={(event) => setUrl(event.target.value)}
              />
            </div>
            <div>
              <Label
                htmlFor="ch-secret"
                hint={editing ? '留空保持不变' : channelType === 'feishu' ? '机器人安全设置开启「签名校验」后填写' : '用于 HMAC 签名，可选'}
              >
                {channelType === 'feishu' ? '签名校验密钥' : '签名密钥'}
              </Label>
              <Input
                id="ch-secret"
                value={secret}
                placeholder={editing ? '留空保持不变' : '留空则不签名'}
                onChange={(event) => setSecret(event.target.value)}
              />
            </div>
            {editing ? (
              <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-foreground"
                  checked={clearSecret}
                  onChange={(event) => setClearSecret(event.target.checked)}
                />
                移除已保存的签名密钥
              </label>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              {channelType === 'feishu'
                ? '消息以飞书卡片发送，低星评论为红色标题、同步失败与凭据失效为红色告警卡。'
                : '仅支持公网 http(s) 地址，内网与本地地址会被拒绝，避免服务端请求伪造风险。'}
            </p>
          </>
        )}

        <FieldError message={error ?? undefined} />

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button size="sm" loading={mutation.isPending} onClick={submit}>
            {editing ? '保存修改' : '保存渠道'}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}

function RuleDialog({
  open,
  onClose,
  workspaceId,
  channels,
  applications,
  rule,
}: {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  channels: NotificationChannel[];
  applications: { id: string; name: string }[];
  rule: NotificationRule | null;
}) {
  const editing = Boolean(rule);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState('低星评论提醒');
  const [eventType, setEventType] = useState('review.created');
  const [minRating, setMinRating] = useState(1);
  const [maxRating, setMaxRating] = useState(2);
  const [windowMinutes, setWindowMinutes] = useState(60);
  const [thresholdCount, setThresholdCount] = useState(3);
  const [applicationIds, setApplicationIds] = useState<string[]>([]);
  const [channelIds, setChannelIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (rule) {
      setName(rule.name);
      setEventType(rule.eventType);
      setMinRating(rule.minRating ?? 1);
      setMaxRating(rule.maxRating ?? 5);
      setWindowMinutes(rule.windowMinutes ?? 60);
      setThresholdCount(rule.thresholdCount ?? 3);
      setApplicationIds(rule.applicationIds ?? []);
      setChannelIds(rule.channelIds ?? []);
      return;
    }
    setName('低星评论提醒');
    setEventType('review.created');
    setMinRating(1);
    setMaxRating(2);
    setWindowMinutes(60);
    setThresholdCount(3);
    setApplicationIds([]);
    setChannelIds([]);
  }, [open, rule]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        eventType,
        minRating: isWindowEvent(eventType) ? null : minRating,
        maxRating,
        windowMinutes: isWindowEvent(eventType) ? windowMinutes : null,
        thresholdCount: eventType === 'review.spike' ? thresholdCount : null,
        applicationIds: applicationIds.length ? applicationIds : null,
        channelIds: channelIds.length ? channelIds : null,
        enabled: rule?.enabled ?? true,
      };
      return rule ? updateRule(rule.id, payload, workspaceId) : createRule(payload, workspaceId);
    },
    onSuccess: () => {
      toast.push('success', editing ? '通知规则已更新' : '通知规则已创建');
      queryClient.invalidateQueries({ queryKey: ['notification-rules'] });
      onClose();
    },
    onError: (err: unknown) => setError(err instanceof Error ? err.message : editing ? '保存失败' : '创建失败'),
  });

  const isReviewEvent = eventType === 'review.created' || eventType === 'review.updated';
  const isSpike = eventType === 'review.spike';
  const isDigest = eventType === 'review.digest';

  const PRESETS = [
    { key: 'low', label: '差评提醒', name: '低星评论提醒', event: 'review.created', min: 1, max: 2, window: 60, threshold: 3 },
    { key: 'all', label: '全部新评论', name: '全部新评论', event: 'review.created', min: 1, max: 5, window: 60, threshold: 3 },
    { key: 'spike', label: '差评激增', name: '差评激增告警', event: 'review.spike', min: 1, max: 2, window: 60, threshold: 3 },
    { key: 'digest', label: '每日摘要', name: '每日评论摘要', event: 'review.digest', min: 1, max: 5, window: 1440, threshold: 3 },
    { key: 'sync', label: '同步失败', name: '同步失败告警', event: 'sync.failed', min: 1, max: 5, window: 60, threshold: 3 },
    { key: 'auth', label: '凭据失效', name: '凭据失效告警', event: 'auth.invalid', min: 1, max: 5, window: 60, threshold: 3 },
  ] as const;

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setName(preset.name);
    setEventType(preset.event);
    setMinRating(preset.min);
    setMaxRating(preset.max);
    setWindowMinutes(preset.window);
    setThresholdCount(preset.threshold);
  }

  function changeEvent(next: string) {
    setEventType(next);
    if (next === 'review.digest') setWindowMinutes(1440);
    else if (next === 'review.spike') setWindowMinutes(60);
  }

  function toggle(list: string[], id: string) {
    return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
  }

  function submit() {
    if (!name.trim()) {
      setError('请填写规则名称');
      return;
    }
    if (isReviewEvent && minRating > maxRating) {
      setError('最低评分不能高于最高评分');
      return;
    }
    if (isWindowEvent(eventType) && !Number.isFinite(windowMinutes)) {
      setError('请填写统计窗口（分钟）');
      return;
    }
    if (isSpike && thresholdCount < 1) {
      setError('触发条数至少为 1');
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? '编辑通知规则' : '新增通知规则'}
      description="逐条评论、差评激增、每日摘要与失败告警使用不同的触发条件。"
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="rule-name">规则名称</Label>
          <Input id="rule-name" value={name} onChange={(event) => setName(event.target.value)} />
        </div>

        <div>
          <Label>快捷模板</Label>
          <SegmentedGroup className="w-full">
            {PRESETS.map((preset) => (
              <SegmentedItem
                key={preset.key}
                active={eventType === preset.event && name === preset.name}
                className="flex-1"
                onClick={() => applyPreset(preset)}
              >
                {preset.label}
              </SegmentedItem>
            ))}
          </SegmentedGroup>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="rule-event">事件</Label>
            <Select id="rule-event" value={eventType} onChange={(event) => changeEvent(event.target.value)}>
              {Object.entries(EVENT_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          {isReviewEvent ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="rule-min">最低评分</Label>
                  <Select id="rule-min" value={String(minRating)} onChange={(event) => setMinRating(Number(event.target.value))}>
                    {[1, 2, 3, 4, 5].map((rating) => (
                      <option key={rating} value={rating}>
                        {rating} 星
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="rule-max">最高评分</Label>
                  <Select id="rule-max" value={String(maxRating)} onChange={(event) => setMaxRating(Number(event.target.value))}>
                    {[1, 2, 3, 4, 5].map((rating) => (
                      <option key={rating} value={rating}>
                        {rating} 星
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </>
          ) : null}
          {isSpike ? (
            <>
              <div>
                <Label htmlFor="rule-window" hint="分钟">检测窗口</Label>
                <Input
                  id="rule-window"
                  type="number"
                  min={5}
                  max={10080}
                  value={String(windowMinutes)}
                  onChange={(event) => setWindowMinutes(Number(event.target.value))}
                />
              </div>
              <div>
                <Label htmlFor="rule-threshold">触发条数</Label>
                <Input
                  id="rule-threshold"
                  type="number"
                  min={1}
                  max={1000}
                  value={String(thresholdCount)}
                  onChange={(event) => setThresholdCount(Number(event.target.value))}
                />
              </div>
              <div>
                <Label htmlFor="rule-max-spike">低星阈值</Label>
                <Select id="rule-max-spike" value={String(maxRating)} onChange={(event) => setMaxRating(Number(event.target.value))}>
                  <option value="1">1 星及以下</option>
                  <option value="2">2 星及以下</option>
                  <option value="3">3 星及以下</option>
                </Select>
              </div>
            </>
          ) : null}
          {isDigest ? (
            <div>
              <Label htmlFor="rule-digest-window" hint="分钟，1440 = 1 天">统计窗口</Label>
              <Input
                id="rule-digest-window"
                type="number"
                min={60}
                max={10080}
                step={60}
                value={String(windowMinutes)}
                onChange={(event) => setWindowMinutes(Number(event.target.value))}
              />
            </div>
          ) : null}
        </div>

        <div>
          <Label hint="留空表示全部应用">适用应用</Label>
          <div className="flex flex-wrap gap-2">
            {applications.map((app) => (
              <ToggleChip
                key={app.id}
                active={applicationIds.includes(app.id)}
                onClick={() => setApplicationIds(toggle(applicationIds, app.id))}
              >
                {app.name}
              </ToggleChip>
            ))}
            {!applications.length ? <span className="text-[12px] text-muted-foreground">暂无应用</span> : null}
          </div>
        </div>

        <div>
          <Label hint="留空表示全部渠道">发送渠道</Label>
          <div className="flex flex-wrap gap-2">
            {channels.map((channel) => (
              <ToggleChip
                key={channel.id}
                active={channelIds.includes(channel.id)}
                onClick={() => setChannelIds(toggle(channelIds, channel.id))}
              >
                {channel.name}
              </ToggleChip>
            ))}
            {!channels.length ? (
              <span className="text-[12px] text-amber-700 dark:text-amber-300">还没有渠道，创建后规则才会实际发送</span>
            ) : null}
          </div>
        </div>

        <FieldError message={error ?? undefined} />

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button size="sm" loading={mutation.isPending} onClick={submit}>
            保存规则
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
