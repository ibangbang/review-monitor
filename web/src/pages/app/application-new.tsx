import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { useActiveWorkspace } from '@/store/session';
import { createApplication } from '@/lib/api/applications';
import { PageHeader, SectionCard } from '@/components/common/page';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';

export function ApplicationNewPage() {
  const workspace = useActiveWorkspace();
  const workspaceId = workspace?.publicId ?? null;
  const navigate = useNavigate();
  const toast = useToast();

  const [form, setForm] = useState({ name: '', iconUrl: '', description: '' });
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      createApplication(
        {
          name: form.name.trim(),
          iconUrl: form.iconUrl.trim() || null,
          description: form.description.trim() || null,
        },
        workspaceId as string,
      ),
    onSuccess: (app) => {
      toast.push('success', '应用已创建，接下来新建同步策略');
      navigate(`/app/applications/${app.id}`, { replace: true });
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : '创建失败');
    },
  });

  function submit() {
    if (!form.name.trim()) {
      setError('请填写应用名称');
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <div>
      <PageHeader
        title="新增应用"
        description="应用是评论的业务主体。填好各市场的商店应用 ID（可稍后补充），再去「同步策略」里选择要采集的商店。"
      />

      <div className="grid gap-4 lg:grid-cols-3">
      <SectionCard className="lg:col-span-2" title="基础信息" description="名称必填，其余信息可稍后补充">
        <div className="space-y-4">
          <div>
            <Label htmlFor="name" hint="用户可见名称">
              应用名称
            </Label>
            <Input
              id="name"
              value={form.name}
              maxLength={120}
              placeholder="例如：专注番茄钟"
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
            <p className="mt-1.5 text-[11.5px] text-muted-foreground">
              创建后在应用详情页添加「商店配置」，再建同步策略。
            </p>
          </div>

          <div>
            <Label htmlFor="iconUrl">图标链接</Label>
            <Input
              id="iconUrl"
              value={form.iconUrl}
              placeholder="https://…"
              onChange={(event) => setForm({ ...form, iconUrl: event.target.value })}
            />
          </div>

          <div>
            <Label htmlFor="description">备注</Label>
            <Textarea
              id="description"
              rows={3}
              maxLength={500}
              value={form.description}
              placeholder="内部说明，例如版本节奏、负责人"
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </div>

          <FieldError message={error ?? undefined} />

          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate('/app/applications')}>
              取消
            </Button>
            <Button size="sm" onClick={submit} loading={mutation.isPending}>
              创建应用
            </Button>
          </div>
        </div>
      </SectionCard>

      <aside className="flex flex-col gap-4">
        <SectionCard title="创建之后" bodyClassName="py-4">
          <ol className="space-y-3 text-[12.5px]">
            {[
              { title: '补全商店应用 ID', desc: 'App Store 数字 ID / Package Name / 华为 App ID，可稍后在应用详情里补充。' },
              { title: '新建同步策略', desc: '在「同步策略」里选这个应用、勾选商店并设置采集频率。' },
              { title: '等待首次采集', desc: '后端按采集频率拉取评论，概览页会显示同步状态。' },
              { title: '配置通知规则', desc: '低星评论可按评分范围推送到 Telegram、飞书或 Webhook。' },
            ].map((step, index) => (
              <li key={step.title} className="flex gap-2.5">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/60 text-[11px] font-medium tabular-nums text-muted-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-medium">{step.title}</p>
                  <p className="mt-0.5 leading-5 text-muted-foreground">{step.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </SectionCard>
      </aside>
      </div>
    </div>
  );
}
