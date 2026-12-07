import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  RefreshCw,
  Boxes,
  BarChart3,
  HelpCircle,
  History,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { DialogContent, DialogRoot } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type Entry = {
  id: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  to: string;
  group: '页面' | '操作';
  keywords?: string;
};

const ENTRIES: Entry[] = [
  { id: 'overview', label: '概览', hint: '工作台', icon: LayoutDashboard, to: '/app/overview', group: '页面', keywords: 'overview dashboard' },
  { id: 'reviews', label: '评论', hint: '评论列表与回复', icon: MessageSquare, to: '/app/reviews', group: '页面', keywords: 'reviews 评论' },
  { id: 'applications', label: '应用', hint: '应用管理', icon: Boxes, to: '/app/applications', group: '页面', keywords: 'applications apps' },
  { id: 'stores', label: '商店', hint: '采集状态', icon: Store, to: '/app/stores', group: '页面', keywords: 'stores 采集 同步' },
  { id: 'sync', label: '同步策略', hint: '采集频率与手动执行', icon: RefreshCw, to: '/app/sync', group: '页面', keywords: 'sync 同步 采集 频率 策略' },
  { id: 'sync-history', label: '同步记录', hint: '采集任务执行日志', icon: History, to: '/app/sync-history', group: '页面', keywords: 'sync history log 同步 记录 日志 任务' },
  { id: 'notifications', label: '通知', hint: '渠道与规则', icon: BellRing, to: '/app/notifications', group: '页面', keywords: 'notifications 提醒 飞书 feishu' },
  { id: 'analytics', label: '分析', hint: '趋势与分布', icon: BarChart3, to: '/app/analytics', group: '页面', keywords: 'analytics 统计' },
  { id: 'settings-profile', label: '个人资料', hint: '设置', icon: Users, to: '/app/settings/profile', group: '页面' },
  { id: 'help', label: '使用帮助', hint: '接入指引与常见问题', icon: HelpCircle, to: '/app/help', group: '页面', keywords: 'help 帮助 文档 指引' },
  { id: 'settings-workspace', label: '工作区设置', hint: '设置', icon: Settings, to: '/app/settings/workspace', group: '页面', keywords: 'workspace 成员' },
  { id: 'new-app', label: '新建应用', hint: '接入应用并开始采集', icon: Plus, to: '/app/applications/new', group: '操作', keywords: 'create new app 创建' },
  { id: 'new-channel', label: '配置通知渠道', hint: '飞书 / Telegram / Webhook', icon: BellRing, to: '/app/notifications', group: '操作', keywords: 'channel 渠道 飞书 feishu' },
];

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ENTRIES;
    return ENTRIES.filter((entry) =>
      `${entry.label} ${entry.hint ?? ''} ${entry.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [query]);

  useEffect(() => {
    setActive((prev) => (prev >= results.length ? 0 : prev));
  }, [results.length]);

  const go = (entry: Entry | undefined) => {
    if (!entry) return;
    setOpen(false);
    navigate(entry.to);
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((prev) => (results.length ? (prev - 1 + results.length) % results.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(results[active]);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group hidden h-8 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-[12.5px] text-muted-foreground shadow-subtle transition-colors hover:border-foreground/20 hover:text-foreground sm:flex"
      >
        <Search className="size-3.5" />
        <span>搜索页面与操作</span>
        <kbd className="ml-3 rounded-[4px] border border-border bg-muted px-1 py-0.5 font-sans text-[10px] font-medium text-muted-foreground">
          ⌘K
        </kbd>
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="搜索"
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:hidden"
      >
        <Search className="size-4" />
      </button>

      <DialogRoot open={open} onOpenChange={setOpen}>
        <DialogContent
          className="top-[12vh] max-w-[560px] translate-y-0 grid-rows-[auto_1fr] gap-0 overflow-hidden p-0 shadow-popover [&>button.absolute]:hidden"
          aria-describedby={undefined}
        >
          <div className="flex items-center gap-2.5 border-b border-border/80 px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="搜索页面、操作…"
              className="h-12 w-full bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/70"
            />
            <kbd className="rounded-[4px] border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">esc</kbd>
          </div>

          <div ref={listRef} className="max-h-[22rem] overflow-y-auto scrollbar-thin p-2">
            {(['页面', '操作'] as const).map((group) => {
              const items = results.filter((entry) => entry.group === group);
              if (!items.length) return null;
              return (
                <div key={group} className="mb-1 last:mb-0">
                  <p className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground/70">
                    {group}
                  </p>
                  {items.map((entry) => {
                    const index = results.indexOf(entry);
                    const isActive = index === active;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onMouseEnter={() => setActive(index)}
                        onClick={() => go(entry)}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-[13px] transition-colors',
                          isActive ? 'bg-muted text-foreground' : 'text-foreground/80 hover:bg-muted/60',
                        )}
                      >
                        <entry.icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="flex-1 truncate">{entry.label}</span>
                        {entry.hint ? (
                          <span className="truncate text-xs text-muted-foreground">{entry.hint}</span>
                        ) : null}
                        {isActive ? <ArrowRight className="size-3.5 text-muted-foreground" /> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {!results.length ? (
              <p className="px-3 py-10 text-center text-[13px] text-muted-foreground">没有匹配项</p>
            ) : null}
          </div>

          <div className="flex items-center justify-between border-t border-border/80 px-3 py-2 text-[11px] text-muted-foreground">
            <span>↑↓ 选择 · ↵ 打开</span>
            <span>页面与快捷操作</span>
          </div>
        </DialogContent>
      </DialogRoot>
    </>
  );
}
