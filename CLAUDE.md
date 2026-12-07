# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目状态

**当前主线是 `edge/`（Cloudflare Workers 原生后端）**：Hono + Drizzle + D1，取代 `api/`（NestJS + MySQL）与 `cloudworker/`（火山引擎 FC）。HTTP 契约完全一致（`/api/v1`、`{ data, meta }` 信封、ULID 公开 ID、同一套错误 `code`），`web/` 与 `dash/` 不需要改代码，只用 Vite 代理指向它：

```bash
cd edge && pnpm dev --port 8787          # wrangler dev + 本地 D1
cd web  && VITE_API_PROXY=http://127.0.0.1:8787 pnpm dev
cd dash && VITE_API_PROXY=http://127.0.0.1:8787 pnpm dev
```

**线上部署（2026-12-07 起）**：后端 `https://reviewmonitor-edge.wkgw.workers.dev`（D1 库 `reviewmonitor`），前端是 Cloudflare Pages 的 `reviewmonitor-web` 与 `reviewmonitor-dash`，各自用 `functions/api/[[route]].ts` 把同源 `/api/*` 反代到 Worker（`pages.dev` 与 `workers.dev` 跨站时 `SameSite=Lax` 的会话 Cookie 不会带上，所以不能直接跨域）。生产 `ALLOW_PUBLIC_REGISTRATION=false`，账号用 `pnpm db:seed:user <email> <password> [显示名] [工作区名] --remote` 开通；管理员用 `pnpm db:seed:admin`。步骤与坑（Pages 部署必须 `--force`、PBKDF2 迭代 ≤100000）见 `edge/DEPLOY.md`。

`edge/README.md` 写了本地初始化（`pnpm db:migrate:local`、`.dev.vars`）、管理员种子（`pnpm db:seed:admin`）与部署步骤。`edge/src/worker/` 是采集与通知流水线，由 Cron Trigger（`wrangler.jsonc` 的 `triggers.crons`）每分钟触发一次；本地用 `curl "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"` 手动跑一轮。**`api/` 与 `cloudworker/` 仍在仓库里但已不是主线**（保留只为对照与回滚）。

MVP 的四个原始项目（各自独立的 `package.json`、`node_modules`、`.env` 与构建产物）：

| 目录 | 技术栈 | 默认端口 |
|---|---|---|
| `edge/` | Hono + Drizzle ORM + Cloudflare D1 + Cron Trigger（**主线**） | 8787（`wrangler dev`，`/api/v1`） |
| `api/` | NestJS 11 + TypeORM 0.3 + MySQL 8（旧后端） | 3060（`/api/v1`） |
| `cloudworker/` | TypeScript（无框架），火山引擎函数计算入口 + CLI（旧 worker） | 7070（仅本地内部触发验证） |
| `web/` | React 18 + Vite + TS + Tailwind + shadcn/ui（Radix 原语，组件在 `web/src/components/ui`） | 5160 |
| `dash/` | React 18 + Vite + TS + Arco Design | 5161 |

没有 pnpm workspace、没有共享包、**不使用 Docker**（用户明确要求，优先于 `07_MVP_PLAN.md` 中"初始化 Monorepo"的表述）。`web`/`dash` 通过 `VITE_API_PROXY` 指向任一个后端；`CREDENTIAL_ENCRYPTION_KEY` 必须与后端一致。

数据库：主线是 D1（`edge/migrations/`，SQLite 语义：时间列是 ISO-8601 UTC 文本、布尔 0/1、JSON 存文本、`"cursor"` 必须加引号、无跨语句事务用 `DB.batch`、无行锁改用条件 UPDATE + 检查影响行数）。旧线是本机 MySQL（`127.0.0.1:3306`，库 `reviewmonitor`），`api` 负责 migration / seed，`cloudworker` 直接读写同一库。

## 常用命令

每个项目目录内单独执行（使用 pnpm）：

```bash
# edge（主线）
pnpm install
pnpm dev                       # wrangler dev，:8787（--test-scheduled 后可手动触发 cron）
pnpm db:migrate:local          # 应用 migrations/ 到本地 D1
pnpm db:migrate                # 应用到远端 D1（需先 wrangler d1 create）
pnpm db:seed:admin <email> <password> [--remote]
pnpm typecheck && pnpm test    # vitest：进程内 Workers 运行时 + 内存 D1，自带测试密钥与迁移
pnpm deploy                    # wrangler deploy

# api
pnpm install
pnpm start:dev                 # nest watch，:3060，Swagger 在 /api/docs
pnpm typecheck                 # 必须用它，见下方"工具链陷阱"
pnpm test                      # vitest（加密单测）
pnpm build && pnpm start
pnpm migration:generate src/database/migrations/<Name>
pnpm migration:run
pnpm seed                      # 创建 AdminUser；SEED_DEMO=true 时建演示账号

# cloudworker
pnpm install
pnpm typecheck && pnpm test    # vitest：加密往返、退避抖动、规则匹配、SSRF
pnpm build
pnpm dev                       # = ts-node src/cli.ts scheduler（跑一轮调度）
pnpm sync 5                    # 直接触发最多 5 个待执行任务
pnpm recover                   # 回收过期租约
pnpm serve                     # :7070 本地内部 HTTP 触发入口（需 INTERNAL_TRIGGER_SECRET）
pnpm e2e                       # 端到端：注册账号→绑 mock→调度→通知，写本地 sink
pnpm fc:scheduler              # 本地手动模拟 FC 定时函数调用一次（scripts/invoke-fc.ts）
pnpm fc:review-worker <taskId> # 模拟异步调用 review-worker（可传界面上的 public_id，脚本会换成内部 id）
pnpm fc:notification-worker <outboxId>  # 模拟异步调用 notification-worker

# web / dash
pnpm install
pnpm dev                       # web :5160；dash :5161（均 strictPort）
pnpm typecheck
pnpm build                     # tsc --noEmit && vite build
```

两端开发时 `/api` 由 Vite 代理到 `http://127.0.0.1:3060`（`VITE_API_PROXY` 可覆盖）。

## 运行配置要点

- `api/.env` 与 `cloudworker/.env` 的 `CREDENTIAL_ENCRYPTION_KEY` **必须一致**，否则 Worker 无法解密 API 写入的商店凭据。
- `DATABASE_TIMEZONE` 必须匹配 MySQL 会话时区（本机 `+08:00`；UTC 服务器用 `+00:00`）。配置错误会让 `createdAt` 与 `accessExpiresAt` 出现整小时偏移。
- `WEB_ORIGIN` / `DASH_ORIGIN` 是 CSRF Origin 白名单；新增前端端口必须同步修改，否则写请求返回 `CSRF_ORIGIN_REJECTED`。
- 演示账号仅在 `SEED_DEMO=true pnpm --dir api seed` 时创建（`demo-ui@reviewmonitor.local`，密码见 `api/src/database/seed.ts`）；管理员账号由 `ADMIN_EMAIL`/`ADMIN_PASSWORD` 决定。两个登录页**不再预填账号或展示测试提示**（`test-accounts.ts` 与 `VITE_SHOW_TEST_ACCOUNTS` 已删除）。
- 本地向 `127.0.0.1` webhook 发通知需 `cloudworker/.env` 的 `ALLOW_PRIVATE_WEBHOOKS=true`（生产必须关闭）。

## 架构总览

```text
定时触发器 → scheduler：扫描 enabled=1 AND next_sync_at<=NOW() 的 store_sync_configs
           → 同一事务内创建 review_tasks + 推进 next_sync_at（FOR UPDATE OF c SKIP LOCKED）
           → 异步调用 review-worker（只传 taskId）
review-worker：条件 UPDATE 原子领取 → 加载并解密凭据 → Store Adapter 拉取
             → 归一化 → 批量 upsert reviews → 写 review_events
             → 同事务写 notification_outbox（去重键 reviewPublicId:eventType:ruleId）
             → 完整成功才推进 cursor；分页超额时创建 continuation task
notification-worker：领取 outbox → 解密渠道配置 → Telegram/Webhook → sent / 指数退避重试
```

MySQL 同时承担业务数据、任务队列（`review_tasks`）和通知 Outbox。**不引入 Redis、BullMQ、常驻 Worker、Kubernetes 或微服务。**

## Web 组件层

`web/src/components/ui` 是 shadcn/ui 官方组件的本地拷贝（`web/components.json` 配置 style=new-york、baseColor=neutral，可继续用 `npx shadcn@latest add <组件>` 追加），不要自己另起设计体系：

- 布局用官方 sidebar block：`components/ui/sidebar.tsx`（`SidebarProvider`/`Sidebar`/`SidebarInset`/`SidebarTrigger`/`SidebarMenu*`）；`layout/app-shell.tsx` 是 `SidebarProvider > AppSidebar + SidebarInset > SiteHeader + main`，`layout/sidebar.tsx` 定义 `AppSidebar` 与 `NAV`，`layout/nav-user.tsx`、`layout/workspace-switcher.tsx` 分别是底部用户菜单与侧栏顶部工作区下拉。
- 页面级结构统一走 `components/common/page.tsx`：`PageHeader`（含 shadcn `Breadcrumb`）、`SectionCard`（`Card`+`CardHeader`/`CardContent`）、`StatCard`（dashboard-01 的指标卡：`CardDescription` 标签 + `CardTitle` 数值 `text-2xl font-semibold tabular-nums`）。
- 表格用 `Table/TableHeader/TableBody/TableRow/TableHead/TableCell`；为兼容旧代码额外导出了 `THead/TBody/TR/TH/TD` 别名（指向同一批组件）。
- 兼容垫片（官方组件没有、但页面仍在使用，改动时不要删）：`Badge` 的 `tone`（neutral/primary/success/warning/danger/muted）、`Button` 的 `loading` 与 `size="icon-sm"`、`DropdownMenuItem` 的 `destructive`、`Label` 的 `hint`、`FieldError`、`input.tsx` 追加的 `Textarea` 与原生 `<select>` 版 `Select`（箭头必须写成内联 style 的 backgroundImage/Position，不能写成 `bg-[...]` 类，会被 tailwind-merge 合并掉）。
- `toast.tsx` 是 sonner 薄封装，页面继续用 `useToast().push('success'|'error'|'info', msg)`；`ToastProvider` 内部挂 `<Toaster richColors>`。
- 图表统一样式在 `common/chart.tsx`（`AXIS_PROPS`/`GRID_PROPS`/`ChartTooltip`、`CHART_PRIMARY '#18181b'`、`CHART_ACCENT '#a3a3a3'`），新图表复用，不要写死 recharts 默认样式。

### 视觉基调：纸感中性 + 克制强调（商业化质感）

组件体系仍是 shadcn/ui（不换库），但在 token 与基础组件上做了一层「产品化」设计，改动集中在 `src/index.css`、`tailwind.config.ts`、`src/components/ui/*`、`src/components/common/page.tsx`：

- 色彩：暖中性纸感底色 `--background: 45 15% 97.5%`，卡面纯白 `--card: 0 0% 100%`，描边 `--border: 36 8% 90%`，次要文字 `--muted-foreground: 30 5% 44%`，前景/主色 `240 6% 10%`；`--radius: 0.625rem`；sidebar 用纯白底 + `--sidebar-accent: 45 12% 96%`。
- 排版层级（四档，页面里只用这四档）：页面标题 22px/`tracking-[-0.02em]`、区块标题 14px、正文 13px、微标签 11px；数字一律 `tabular-nums`，`.metric-value` 为 1.75rem/600/-0.02em。
- 工具类：`.micro-label`（11px 大写 0.07em）、`.surface`、`.surface-interactive`（hover 只加深边框，不位移）、`.hairline`、`.scrollbar-thin`。
- 卡片：`rounded-xl border bg-card shadow-card`；hover 只换边框色（`hover:border-foreground/15`），禁止位移/放大/彩色阴影。
- 表格列表统一放进一张卡：`rounded-xl border bg-card`，工具栏 `border-b px-4 py-3`（搜索 flex-1 + 筛选 h-8），表头 `h-9 text-[11px] uppercase tracking-[0.06em]`，行 `border-border/70 hover:bg-muted/40`，分页在卡内 `border-t px-4 py-2.5`。
- Sidebar 全局用 `data-sidebar='...'` 属性收口样式（group-label 11px 大写、menu-button h-8/13px、active `bg-sidebar-accent font-medium`），不要去改官方 800 行组件本体。
- 图表只用单系列柱状（`components/common/chart.tsx` 提供 `AXIS_PROPS/GRID_PROPS/CHART_PRIMARY/ChartTooltip`）：`margin {top:4,right:4,left:0}`、`YAxis width={28} tickCount={4}`、`radius [2,2,0,0]`、`maxBarSize` 14–16。**禁止双 Y 轴 + 平滑折线**（数据稀疏时会画成心电图），评分用进度条列表表达。
- 分页/空状态/错误态统一用 `common/page.tsx` 的 `PageHeader/SectionCard/StatCard/EmptyState/LoadingBlock/ErrorBlock/InfoRow`；`empty-state.tsx`（icon 传组件）与 `common/page` 的 `EmptyState`（icon 传节点）并存，别混用。
- 移动端：KPI 卡 `grid-cols-2`（≥ xl 变 4 列），侧栏在 `lg` 以下收进 `Sheet`；表格的次要列加 `hidden lg:table-cell`，避免小屏横向滚动。
- 主题：亮色 / 暗色 / 跟随系统三态，由 `web/src/lib/theme.ts`（`rm-theme` 本地存储 + `class` 策略）驱动，入口在顶栏右侧的 ThemeMenu（`Sun`/`Moon` 图标）。暗色 token 全部写在 `src/index.css` 的 `.dark` 块（含 `--chart-1..5`、`--success/--warning/--star`）；**图表颜色必须用 `hsl(var(--chart-n))`**（`components/common/chart.tsx`），不要写死十六进制，否则暗色下柱体不可见；页面里出现 `amber-*/emerald-*` 等固定色阶时，必须同时给 `dark:` 变体。
- 账号入口：左上角只放工作区切换，账号菜单（个人资料 / 工作区设置 / 安全设置 / 退出登录）在顶栏右上角 `nav-user` 下拉，不要再放回 sidebar footer。
- 导航：工作台组为 概览/分析/评论/应用/商店/同步策略/同步记录/通知（分析紧跟概览；通知在 `/app/notifications`，不在设置组）；设置组各自独立成页（个人资料 / 工作区 / 安全设置 / 使用帮助），**不用 SettingsTabs 这类页内分栏**，层级由顶栏 breadcrumb（`useCurrentTrail`：`设置 › 安全设置`）表达；旧的 `/app/settings/notifications` 仅保留重定向。页面顶部不放「共 N 条」这类随筛选变化的计数，避免布局抖动，计数放在列表底部。
- 帮助页在 `/app/help`（`web/src/pages/app/help.tsx`），入口三处：侧栏「设置」组末项「使用帮助」、顶栏问号图标、⌘K 搜「帮助」。内容四块：使用流程五步、各市场如何连接（Tabs：App Store / Google Play / 华为 / 演示商店，逐字段写「从哪里获取」）、通知怎么配、采集与状态说明 + 常见问题。**凭据字段必须与 `web/src/lib/store-credentials.ts` 的 `CREDENTIAL_FIELDS` 一致，市场支持范围以 `SUPPORTED_STORES`（apple/google/huawei/mock）为准，小米/OPPO/vivo 写「暂不支持」**；`api/src/modules/notifications/notifications.dto.ts` 的 `EVENT_TYPES` 变化时同步更新这页。

### 控件尺寸与间距（全站统一，改动前先看这一节）

- 按钮：页面级操作与弹窗底部按钮一律 `size="sm"`（h-8）；卡片内次要操作 `xs`（h-7）；纯图标按钮 `icon-sm`（卡片头部，h-8）/ `icon-xs`（表格行内，h-7）。不要在 Button 里手写 `<Plus className="h-4 w-4" />`，图标尺寸由组件 `[&_svg]:size-4` 控制。
- 搜索框与筛选：统一 `h-8`，搜索 `relative` 容器 + `Search` 图标 `absolute left-2.5 size-3.5` + `Input className="h-8 pl-8 text-[12.5px]"`；筛选用原生 `Select className="h-8 w-[7.5rem] text-[12.5px]"`（应用筛选 `w-[8.5rem]`）。
- 字号只有四档：22（页面标题）/ 14（区块标题）/ 13（正文与表格主文本）/ 11–12（次要说明、徽章、微标签）。页面里不要出现 `text-sm`、`text-xs`。
- 间距：页面区块之间 `gap-4`，卡内边 `px-5 py-4`，表格卡整体 `bodyClassName="p-0"` 且单元格 `px-5`，保证与卡头左边缘对齐；设置类页面双栏一律加 `items-start`（否则等高拉伸会裁切内容）：个人资料 / 工作区用 `lg:grid-cols-[minmax(0,1fr)_20rem]`，安全设置这类纯说明页用 `lg:grid-cols-2`。
- 表单控件尺寸由 `components/ui/input.tsx` 统一提供：`Input`/`Select` 一律 `h-8`、`text-[12.5px]`、`px-2.5`（Select 箭头写在 `style` 里，别改成 `bg-[...]` 类）；`Textarea` 用同一 base。**页面里不要再传 `h-9`、`text-sm` 或自定义描边**，需要宽度时只覆盖 `w-*`。
- 字段排版：`Label` 自带 `mb-1.5` + `block` + 12.5px，`hint` 渲染为同一行右侧的 11.5px 说明；`FieldError` 统一 `mt-1 text-[11.5px]`。字段之间用 `space-y-4`，不要再手写 `<div className="space-y-1.5">` 包裹。
- 单选分段控件用 `components/ui/segmented.tsx` 的 `SegmentedGroup`/`SegmentedItem`（市场选择、渠道类型、图表粒度），多选标签用 `ToggleChip`。**不要自己拼 `<button className=" border px-3 py-1.5">`**——那是直角来源。选中态亮色为白色胶囊 + shadow，暗色用 `dark:bg-foreground/[0.12]`。
- 弹窗底部操作区一律 `<DialogFooter>`（`components/ui/dialog.tsx` 导出）：顶部分隔线 + `bg-muted/25` + 右侧按钮，移动端纵向堆叠；或在 `<Dialog footer={...}>` 里传按钮。不要再在 children 末尾手写 `flex justify-end gap-2`。
- 评价状态控件用 `components/common/review-status.tsx` 的 `ReviewStatusSelect`（列表与详情页共用，按状态着色胶囊），`STATUS_TONES` 也从这里引。
- 表格用 `components/ui/table.tsx` 的 `Table/THead/TBody/TR/TH/TD`：卡内表格带 `bodyClassName="p-0"`、单元格 `px-5`；列表型行（通知、采集健康）同样把 `SectionCard` 设成 `p-0` + 行 `px-5`，让分隔线贯穿卡片左右边缘。窄卡（成员表）里用 `max-w-0 truncate` 防止 nowrap 撑出横向溢出。
- 状态色只走 `Badge` 的 tone（success=emerald/8%、warning=amber/10%、danger=red/8%、primary=foreground/6%、muted），表格里的可编辑状态芯片复用同一组色值（`reviews.tsx` 的 `STATUS_TONES`），警告条用 amber、错误提示用 `destructive` token，禁止 `red-50/red-200` 这类固定色阶。

## 品牌图标

- 源文件两份：`design/icon-assets/icon-1024-final.png`（web，深色底 + 琥珀星）、`design/icon-assets/icon-1024-dash-final.png`（dash，蓝底 + 米色星）。**不要手改 `public/` 下的产物**，改完源图重新生成：`python3 design/icon-assets/generate-favicons.py`（依赖 Pillow；脚本内 `SOURCES` 映射项目→源图，铺底色取自源图顶部像素）。
- 产物同时写入 `web/public/` 与 `dash/public/`：`favicon.ico`(16/32/48/64)、`favicon-16x16.png`、`favicon-32x32.png`、`apple-touch-icon.png`(180, 各自源图顶部色铺底)、`icon-192.png`、`icon-512.png`、`logo-mark.png`(128, 保留透明圆角，界面内使用)。
- 界面内 logo 一律 `<img src="/logo-mark.png">`：web 在 `components/layout/sidebar.tsx` 品牌区与 `pages/auth/auth-layout.tsx` 两处，dash 在 `.dash-logo-mark`（`layouts/dash-layout.tsx`、`pages/login.tsx`）。不要再用文字字母方块（`R` / `RM`）。
- 两个 `index.html` 已带 `favicon`/`apple-touch-icon` 与亮/暗两套 `theme-color`（web `#faf9f8`/`#131316`；dash 沿用 `index.html` 现有值）。

## 通知渠道与事件

- 渠道类型 `ChannelType = 'telegram' | 'webhook' | 'feishu'`（`api/src/database/entities/notification.entities.ts`，DTO 的 `CHANNEL_TYPES` 必须同步）。配置：Telegram `{botToken, chatId}`；Webhook `{url, secret?}`（HMAC 头 `x-reviewmonitor-signature`）；飞书 `{url, secret?}`。
- 飞书卡片：`msg_type: 'interactive'` + card（标题模板 红=低星/告警、橙=3 星、青=4-5 星），应用/市场/评分字段用 `lark_md`，有 url 时附按钮。签名：`timestamp` + `sign = base64(HMAC-SHA256(key = timestamp + "\n" + secret, data = ""))`。
- **飞书机器人一律返回 HTTP 200**，业务错误在 body 的 `code` / `msg`（如 `19001`）。API 与 Worker 的发送器都必须解析 body，`code !== 0` 视为失败，不能只看 HTTP 状态。
- 兼容老数据：`webhook` 渠道的 URL 域名是 `open.feishu.cn` / `open.larksuite.com` 时自动按飞书卡片发送（`notification-sender.service.ts` 与 `cloudworker/src/notifications/sender.ts` 各一处 `isFeishuWebhook`），Web 端也据此把渠道显示为「飞书」。
- 事件类型 4 个：`review.created`、`review.updated`、`sync.failed`、`auth.invalid`。`sync.failed` / `auth.invalid` 由 `review-sync.service.ts` 的 `enqueueFailureNotifications` 生成，仅在任务**最终失败**时，评分区间对它们无意义，用 `buildOutboxForEvent`。
- **新评论按批次聚合通知**（防通知风暴）：一次采集任务里新增、命中规则的评论合并成**每条规则每渠道一条**消息，由 `rule-matcher.ts` 的 `buildOutboxForReviewBatch` 生成（`review-sync.service.ts` 的 `enqueueBatchNotifications` 调用，`persistPage` 只收集 `NewReviewSummary` 不再逐条发）。标题形如「应用 AAA 在 App Store收到 3 条新评论」，正文首行是低星数（`其中 2 条为 1–2 星，请及时查看。`）或平均分，再列最新 3 条摘要；payload 带 `reviewCount/lowRatingCount/averageRating/reviewIds/fields`；dedupe_key = `${task.public_id}:review.created:${rule.id}`。
- **历史评论不通知**：`NOTIFY_MAX_REVIEW_AGE_DAYS`（默认 30，`cloudworker/src/config/env.ts`）之前的评论只入库，`isRecent()` 过滤掉；`review.updated` 同样只在评论是近期时才发。批量拉取老数据因此不会推一堆消息。
- 新增事件要同时改：实体类型、`EVENT_TYPES`、Worker 生成点、`web/src/pages/app/notifications.tsx` 的 `EVENT_TYPE_LABELS` 与快捷模板。
- 通知页的渠道与规则都支持编辑（渠道类型不可改，凭据字段留空 = 保持不变，勾选可移除签名密钥）；`GET /notification-channels` 的 `configPreview.url` 一律打码（`origin/…后四位`，Telegram 为 `botTokenMasked`），不回传完整 Webhook 地址。
- 同步记录页在 `/app/sync-history`（`web/src/pages/app/sync-history.tsx`），筛选条在表格卡**外面**，数据来自 `GET /sync-tasks`（按应用/市场/状态/天数筛选，`GET /sync-tasks/:id` 返回 `attemptHistory` 执行日志）。
- 每次采集尝试会把上游请求 URL 与原始响应片段（每页最多 20k 字符、整体 60k 上限）写进 `review_task_attempts.debug`，详情页「查看商店原始响应」可展开；Apple 用 `cursor` 分页（`links.next`），Google 用 `nextPageToken`，默认 `SYNC_PAGE_SIZE=100`、`SYNC_MAX_PAGES=10`，超过则由 continuation 任务续拉。
- 通知页的「测试」走 `POST /notification-channels/:id/test`，响应为 `{success, statusCode, errorCode, errorMessage, testedAt}`；前端必须读 `success`/`errorMessage`（曾误读 `sent`/`message` 导致永远提示失败）。

## 同步策略（应用 × 市场连接）

- 列表形态：按应用分组成卡片（应用卡 = `rounded-xl border bg-card`，头部件为应用图标 + 名称 + 策略数 + 「查看应用」；卡内是 `bg-muted/20` 面板，里面每条策略再套 `rounded-lg border bg-card` 的独立卡），不要退回成一张大表。搜索与市场筛选放在卡片**外面**的工具栏（评论页同样：筛选条在卡片外，表格单独进卡）。

- 定位：一条「同步策略」就是「应用 + 一个市场连接 + 采集频率 + 自动/手动」的组合，底层仍是 `store_apps` 一行 + 对应的 `store_sync_configs` 一行（一个 `store_app` 只有一条 config，`store_sync_configs.store_app_id` 唯一）。**一个应用可以对同一个连接只建一条策略**，要监控多个市场条目时分别建。
- 应用详情页布局（用户 m06437）：左列自上而下 **应用概览 → 商店配置 → 同步策略**，右列 **应用信息 → 危险操作**（`lg:grid-cols-3`，左列 `lg:col-span-2`）。商店配置是必须先配的一步，没有商店配置时「同步策略」卡不显示「新建策略」按钮，只提示先去配置。
- **同一应用 × 同一市场只能有一条策略**：`createStoreApp()` 先查 `{ applicationId, storeType }` 的兄弟行，任一非 `disabled` 就返回 409 `STORE_APP_ALREADY_BOUND`（消息「该应用在 X 已经有一条同步策略，请直接编辑已有的策略」）；数据库侧另有唯一索引 `uk_store_apps_app_store (application_id, store_type)`。历史事故：同一应用同一市场有两条 `store_apps` 行（只因 `countryCode` 不同就绕过旧查重），两行各自采集同一批外部评论，导致 `reviews` 里同一 `external_review_id` 出现两份。新建策略弹窗（`CreatePolicyDialog`）会按 `selectedApp.stores` 与已用市场过滤可选项，已建策略的市场不再出现。
- **采集不区分国家，只有筛选区分**：Adapter 拉的是该应用在该市场的全量评论（Apple App Store Connect / Google Play / 华为接口都是应用级），策略表单里没有「国家」输入，`store_apps.country_code` 只是官方评分查询的兜底地区。国家维度只出现在列表筛选：`GET /reviews?country=CN`（`ReviewQueryDto.country`，服务端 `UPPER()` 比较），筛选项来自 `GET /reviews/countries`（当前工作区已采集评论的国家 + 条数，排除归档应用），Web 评论页工具栏的「全部国家」下拉用它填充。
- **评论去重键是「三方评论 ID + 应用 + 市场」，与策略行无关**：`reviews` 上有唯一索引 `uk_reviews_app_store_ext (application_id, store_type, external_review_id)`，cloudworker 的 `persistPage()` 也按 `application_id + store_type + external_review_id` 查已存在行（不再按 `store_app_id`），所以同一条评论无论被哪条策略（含历史遗留的重复策略行）拉回来都只落一行。原来的 `(store_app_id, external_review_id)` 唯一键保留，但它挡不住跨策略的重复。
- 入口集中在 `web/src/pages/app/sync.tsx`（路由 `/app/sync`，侧栏「同步策略」，⌘K 同步）。应用详情页（`web/src/pages/app/application-detail.tsx`）只保留只读摘要 + 「立即执行」+ 「管理同步策略」链接，**不要再往应用详情里加绑定/频率编辑入口**，否则会出现两处编辑源。
- 前端 API（`web/src/lib/api/applications.ts`）：`fetchAllStoreApps(params, workspaceId)` → `GET /store-apps`（`applicationId` / `storeType` / `status` / `keyword` / 分页；**不传 `status` 时返回全部状态**，暂停/停用的策略也要能看到并编辑）；`triggerStoreAppSync(id, workspaceId)` → `POST /store-apps/:id/sync`。
- 删除策略（`DELETE /store-apps/:id` → `removeStoreApp()`）是**软删**：`store_apps.status='disabled'` + `store_sync_configs.enabled=0, next_sync_at=null`（历史评价仍引用这行 `store_app_id`）。因此**列表与统计必须排除 disabled**：`listAllStoreApps()` 在不传 `status` 时 `sa.status != 'disabled'`（`paused` 仍展示）、`statsFor()` 的 storeRows/syncRows、`store-connections.service.ts` 的 `boundAppCounts()`、`detail()` 里的 `storeApps.find({ status: Not('disabled') })` 都已加过滤——漏一处就会出现「删了还在」。同一策略删掉后重建时 `createStoreApp()` 会**复活那条 disabled 行**（重置 URL/名称/图标/状态并复用 config），不要再抛 `STORE_APP_ALREADY_BOUND`。
- 编辑策略：列表每行有「编辑」按钮 → `EditPolicyDialog`（`sync.tsx`），可改采集频率 / 自动执行 / 策略状态（`active` 启用、`paused` 暂停），走 `PATCH /store-apps/:id`；**商店应用 ID 不在这里改**（见下一条）。**策略里不提供「国家/地区」输入**：采集本身不按国家过滤（Apple App Store Connect / Google Play / 华为接口都返回该应用的全量评论），国家只是官方评分查询的展示地区，由 cloudworker 按已采集评论的国家分布自动推断（`review-sync.service.ts` 的 `dominantReviewCountry()`，无评论时回退 `store_apps.country_code`，再回退 `US`）。后端 `UpdateStoreAppDto` 支持 `externalAppId`（改动前校验同一连接+市场+国家不重复，冲突返回 `STORE_APP_DUPLICATED` 409）和 `status`；`paused` 会把 `store_sync_configs.enabled` 置 0 并清空 `next_sync_at`，「立即执行」仅对 `active` 可用。注意 `store_apps.status` 只有 `active | paused | disabled`（不是 `archived`，`archived` 属于应用本身）。
- 手动执行语义（`applications.service.ts` 的 `triggerSync`）：事务内对 `store_apps` 加 `pessimistic_write` 锁 → 非 `active` 报 `STORE_APP_NOT_ACTIVE`(422) → 有 `pending/running` 任务时：`running` 或有 `next_retry_at` 或排队未超过 15 分钟的，报 `SYNC_ALREADY_RUNNING`(409)（消息区分「正在执行中 / 已等待 N 分钟」）；**排队超过 15 分钟的僵死 pending 视为调度器未运行，先置为 `cancelled` + `error_code='STALE_QUEUED'` 再放行新任务** → 插入 `review_tasks`（`task_type='sync_reviews'`、`priority=1`），并把 `store_sync_configs.last_started_at = now`、`next_sync_at = now + intervalMinutes`。返回 `{taskId, queuedAt}`。`review_tasks` 没有 `triggered_by` 列。
- 执行模型（重要，排查「点了立即执行没反应」先看这条）：**API 只入队，不执行**。`review_tasks` 由 cloudworker 消费：线上是火山引擎 FC 定时触发器每分钟跑一次 `scheduler`（`cloudworker/src/functions/scheduler.handler.ts`），本地没有常驻进程，必须手动起 `pnpm --dir cloudworker worker`（`cli.ts` 的 `watch` 模式，每 30 秒跑一次 `schedulerService.run()` 并内联执行分发任务；`pnpm scheduler` 是单次）。`WORKER_TRIGGER_URL` 为空时 dispatcher 在进程内直接跑 review-sync，否则（线上）HMAC 签名 POST 内网地址异步调用 review-worker。
- 采集频率枚举在 `web/src/lib/sync-options.ts`（`INTERVAL_OPTIONS = [15,30,60,180,360,720]` + `formatInterval`），页面与应用详情共用，别再各自定义。
- 新建弹窗（`CreatePolicyDialog`）允许一次勾多个市场连接，每个连接生成一条策略（串行 `createStoreApp`），每行只有频率 / 自动开关 + 只读展示推导出的商店应用 ID；「演示商店」无需凭据（`storeConnectionId: null`）。

- **商店配置是应用下的一组独立记录**（用户 m06205）：`application_stores` 表，一个应用 × 一个市场一行，可分别配置、分别停用、单独删除；应用详情页有独立的「商店配置」卡片，不再挤在「应用信息」或「编辑应用」弹窗里。字段：`public_id` / `workspace_id` / `application_id` / `store_type` / `external_app_id`（空串 = 已配置但还没填 ID）/ `display_name`（商店里显示的应用名）/ `store_url` / `icon_url` / `status`（`active|disabled`），唯一键 `(application_id, store_type)`。迁移 `1795152800000-ApplicationStores` 建表并把旧的 `applications.store_ids`（JSON 映射）搬进来后删列；`store_ids` 兜底逻辑与 `sanitizeStoreIds()` 已移除，不要再加回来。
  - 接口：`GET /applications/:id/stores`、`POST /applications/:id/stores`（`storeType` + `externalAppId`/`displayName`/`storeUrl`，重复市场 409 `APPLICATION_STORE_EXISTS`，`mock` 不允许配置 → 400 `STORE_TYPE_NOT_CONFIGURABLE`）、`PATCH /application-stores/:id`、`DELETE /application-stores/:id`（还有未删除的策略在用 → 409 `APPLICATION_STORE_IN_USE`）。`GET /applications` 与 `GET /applications/:id` 都带上 `stores` 数组。
  - 策略取值：`applications.service.ts` 的 `defaultExternalAppId()`（async）先查该应用该市场的 `application_stores`（`status='active'`）取 `external_app_id`；mock 仍用 `bundleId ?? packageName ?? demo-<publicId 后 6 位>` 兜底。缺 ID 时创建策略返回 422 `STORE_APP_ID_REQUIRED`，提示「先在应用详情的『商店配置』里填写」。商店配置里的 ID 改了，`syncStoreAppIdentifiers(applicationId, storeType, externalAppId)` 会把该应用该市场的所有 `store_apps.external_app_id` 一起改掉。
  - 前端：应用详情 `application-detail.tsx` 的「商店配置」卡（`StoreBadge` + 应用 ID + 商店名 + 商店页链接 + 编辑/移除，市场在编辑时只读），`StoreConfigDialog` 用 `STORE_ID_FIELDS` 过滤掉已配置的市场；新建应用页只填名称/图标/备注，提示「创建后在应用详情页添加商店配置」。同步策略新建弹窗按 `selectedApp.stores` 的 `storeType` 过滤可选连接，为空时提示「先到应用详情页添加商店配置」。
  - 前端注册表仍是 `web/src/lib/api/stores.ts` 的 `STORE_ID_FIELDS`（`storeType`/`label`/`hint`/`placeholder` + 可选 `shortLabel`/`shortHint`）+ `STORE_ID_LABELS` + `storeIdLabel()` + `STORE_URL_PLACEHOLDERS`——**加市场就改这一处**（外加后端适配器与 `STORE_TYPES`），不要在页面里写死市场字段。`bundleId` / `packageName` 仍是实体上的历史字段，表单里不再出现。
  - `purge()`（彻底删除应用）现在也会删 `application_stores`。
- TypeORM 陷阱：`GET /store-apps` 用 `createQueryBuilder('sa').innerJoin(Application, 'app', ...)` + `skip/take` 时必须 `orderBy('sa.createdAt')`（实体属性名）。写成数据库列名 `sa.created_at` 会抛 `TypeError: Cannot read properties of undefined (reading 'databaseName')`（发生在 `createOrderByCombinedWithSelectExpression`）。同一个坑曾让 `GET /reviews` 在翻页或带 `applicationId` 时报 500——`reviews.service.ts` 的 `SORT_SQL` 之前写的是 `r.source_created_at`/`r.last_synced_at`，现为 `r.sourceCreatedAt`/`r.lastSyncedAt`。**任何 `skip/take` 的 orderBy 都只能用实体属性名。**

## 评论回复与官方评分

- **回复**：`POST /reviews/:id/reply`（body 1–5000 字，任意成员），`reviews.service.ts` 的 `reply()` 先查商店适配器的 `replyToReview`，成功后才写本地 `reviews.developer_reply` / `developer_reply_at` 并记一条 `replied` 事件。已回复的评论直接 409 `REVIEW_ALREADY_REPLIED`（Apple 与 Play 都不支持覆盖/删除回复）。适配器：Apple `POST /v1/customerReviewResponses`（409→已回复）、Google `POST .../applications/{pkg}/reviews/{id}:reply`（需 OAuth 的 androidpublisher 写权限，`accessToken()` 用 `clientEmail`/`serviceAccountEmail`）、mock 直接返回成功；华为未实现 → `REPLY_NOT_SUPPORTED` 422。适配器契约在 `api/src/modules/stores/adapters/store-adapter.types.ts`（`ReplyInput`/`ReplyResult`/`ReplyError`，capabilities 记 `reviews.reply.write`）。
- Web：详情页 `web/src/pages/app/review-detail.tsx` 的「开发者回复」卡（`REPLY_CAPABLE` 只放 apple/google/mock），发布前有 `window.confirm`；已回复时只读展示。评论列表对有回复的行显示「已回复」徽章。
- **官方评分与样本评分分开存**：`store_apps.official_rating` / `official_rating_count` / `official_rating_updated_at`（迁移 `1795151600000-StoreAppOfficialRating`）由 cloudworker 每次采集结束时 `refreshAppMeta()` 写入——Apple 走 iTunes Lookup（`itunes.apple.com/lookup?id=<数字ID或bundleId>&country=<CC>` 的 `averageUserRating`/`userRatingCount`，无需鉴权），Google 抓 Play 页面（`ratingValue`/`ratingCount`，需代理）；`<CC>` 优先用 `AppMetaInput.countryCode`——由采集到该策略的评论里出现最多的 `country_code` 推断（`dominantReviewCountry()`），因为同步策略表单已不再让用户填国家，mock 由 hash 派生。**不要用本地已采集评论的均值冒充官方评分**：官方评分包含大量只有评分没有文字的评分，两者必然不同。
- API 输出：`GET /applications` 的 `officialRating`（多商店按评分人数加权）/ `officialRatingCount`，同时保留 `averageRating`（本地样本均值）；`GET /store-apps` 的每一项也带 `officialRating`/`officialRatingCount`/`officialRatingUpdatedAt`。Web 端应用卡片与应用详情页把两者并列展示（「官方 · N 评分」与「样本」），`formatCount()`（`lib/utils.ts`）负责把 5882181 显示成 588.2万。
- 本地拉官方评分需要代理：`cloudworker/src/adapters/types.ts` 的 `fetchWithTimeout` 在 `HTTPS_PROXY`/`HTTP_PROXY` 存在时挂 undici `ProxyAgent`；起 worker 用 `HTTPS_PROXY=http://127.0.0.1:7897 pnpm --dir cloudworker worker`。云函数无该变量，行为不变。

## 应用删除与归档

- 两种删除语义并存，别混：`DELETE /applications/:id`（`applications.service.ts` 的 `archive`）= **归档**，保留评价与备注，只把 `status` 置 `archived` 并把该应用下所有 `store_apps` 置 `disabled`、`store_sync_configs.enabled=0, next_sync_at=null`；`DELETE /applications/:id/permanent`（`purge`）= **彻底删除**，在一个事务里按依赖顺序手删（没有外键，全靠手动）：`review_notes`/`review_events` → `reviews` → `review_task_attempts`/`review_tasks`/`store_sync_configs`/`store_apps` → `applications`。
- 已归档应用的数据**处处不展示**：`GET /applications` 不传 `status` 时默认排除 `archived`；`GET /store-apps`（同步策略）用 `innerJoin(Application)` + `app.status != 'archived'`；`GET /reviews` 与 `analytics` 的 overview/trend/distribution 用 `application_id NOT IN (SELECT id FROM applications WHERE status = 'archived')`（analytics 是裸 SQL，子查询里不再带 workspace 条件，应用 id 本身全局唯一）；`syncHealth` 加 `a.status != 'archived'`。归档应用仍可按 id 访问详情页，用于恢复或彻底删除。
- Web：应用详情页「危险操作」卡提供 归档 / 恢复（`updateApplication(id, {status:'active'})`）/ 删除应用（`purgeApplication`，弹窗列出将删除的评价数与策略数，成功后回列表）；应用列表的状态筛选是 `使用中` / `已归档`。

## 管理端（Dash）的信息边界

Web 面向工作区用户，Dash 面向平台管理员，两者身份与数据范围不同，**Dash 只看平台级聚合与异常，不看用户内容**：

- 已移除 `GET /admin/reviews`、`GET /admin/integrations`、`GET /admin/notifications`（旧端点和页面 `pages/reviews.tsx`、`pages/integrations.tsx` 一并删除）。替代端点：
  - `GET /admin/content-stats?days=7|30|90` → `pages/content.tsx`「内容统计」：评分分布、处理状态分布、市场分布、国家 Top 8、每日新增。**不含评价标题/正文/作者/工作区明细**。
  - `GET /admin/sync-health` → `pages/sync.tsx`「采集健康」：连接数按市场 / 状态分布、同步配置新鲜度、24h 失败错误码。**不含凭据、外部应用标识、连接名与工作区**。
  - `GET /admin/notification-stats?days=7|30|90` → `pages/notifications.tsx`「通知投递」：按状态/渠道统计、失败错误码、最近失败记录（仅 id/错误码/尝试次数/时间，可重试）。**不含接收地址、消息标题、载荷**。
- Dash 导航：概览 / 用户 / 工作区 / 应用 / 内容统计 / 同步任务 / 采集健康 / 通知投递 / 系统健康 / 审计日志。概览页两张卡只列 24h/7d 的失败错误码，不再展示用户级任务与通知明细。
- 新增管理端点时必须只返回聚合值或状态/错误码；任何包含评价正文、作者、凭据明文、通知载荷的字段都不得出现在 `/admin/*` 响应里（文档 `06_API_SPEC.md` 的管理端表已同步）。

## 数据库变更（未上线阶段）

- 项目**尚未上线**，用户明确要求：**数据库调整直接执行 SQL，不要再新增 TypeORM 迁移文件**（已有迁移保留，别删）。写一次性脚本时放在 `cloudworker/scripts/`（可直接用 `../src/db/mysql` 的 `query`/`closePool`，`cd cloudworker && npx tsx scripts/xxx.ts`），跑完即删。注意 mysql2 会把 `json` 列自动解析成对象，`JSON.parse` 会抛错（曾因此回填 0 行）。

## 不可违反的架构约束

- 多租户：用户业务数据都带 `workspace_id`；服务端从认证上下文解析并校验成员关系，**绝不信任客户端传入的 `workspace_id`**。Web 通过 `X-Workspace-Id` 头传递，API 用 `WorkspaceGuard` 校验；Admin 跨租户访问只能走 `AdminService` 并写 `audit_logs`。
- Web 端会话门禁：`RequireAuth`（`web/src/components/layout/app-shell.tsx`）在 `/auth/me` 失败或 session store 无 user 时**必须** `<Navigate to="/login">`，不允许渲染 `/app/*`。任何接口 401 时 `client.ts` 派发 `reviewmonitor:unauthorized`，监听方清 session、置 `expired` 标记并跳 `/login`（`state.from` 记原路径，登录后回跳）。**不要**在 401 处理里 `queryClient.clear()`：挂载中的 `/auth/me` 会立刻重取并再次 401，界面卡在「正在加载…」。登录页在 `/auth/me` 成功且未 `expired` 时反向重定向到 `/app/overview`。
- 任务领取必须原子：条件 UPDATE 并检查 `affectedRows === 1`（`cloudworker/src/services/review-sync.service.ts`），不能先 SELECT 再 UPDATE。
- 租约：`locked_until`（`WORKER_LOCK_SECONDS`，默认 300s）必须大于函数最大执行时间；过期 running 由 scheduler 回收。函数超时配置必须小于该值。
- 游标只在完整成功后推进；部分失败不得推进。`store_sync_configs.cursor` 是 MySQL 保留字，SQL 中必须写 `` `cursor` ``。
- 评价唯一键 `(store_app_id, external_review_id)`；Outbox 唯一键 `(workspace_id, dedupe_key, channel_id)`，重复采集不得重复通知。
- 通知与采集解耦：通知失败不回滚评价。
- 凭据：AES-256-GCM（格式 `v1.<iv>.<tag>.<ciphertext>`，base64url），带 `credential_key_version`；API 响应、日志、Dash 一律不返回明文；函数事件只传内部 ID。
- 平台接入只用官方 API（App Store Connect / Google Play / 华为），禁止逆向接口或模拟网页登录；xiaomi/oppo/vivo 暂未支持，创建连接会返回 `STORE_NOT_SUPPORTED`。
- 内部处理状态（`unprocessed/processing/resolved/ignored`）与商店官方开发者回复是两个独立概念。
- 统计口径：采集样本的平均分不等于平台官方总体评分，响应带 `asOf` 与范围说明。
- 时间统一 UTC 存储、API 输出 ISO 8601；对外用 ULID 公开 ID（`publicId`），不暴露自增主键。
- 外部 webhook URL 必须先过 SSRF 校验（`cloudworker/src/notifications/ssrf.ts` 与 `api/.../notification-sender.service.ts` 各有一份）。

## 数据模型要点

`users –< workspace_members >– workspaces –< applications –< store_apps`；`store_apps` 下挂 `store_connections`、`store_sync_configs`（唯一 `store_app_id`）、`reviews`、`review_tasks`。`reviews` 下挂 `review_events`、`review_notes`；通知侧为 `notification_channels`、`notification_rules`、`notification_outbox`（+`notification_attempts`）；平台侧为独立的 `admin_users` / `admin_sessions` 与 `audit_logs`。共 20 张表，实体在 `api/src/database/entities/`，迁移在 `api/src/database/migrations/`。

`review_tasks` 只保留最新错误，历史在 `review_task_attempts`（唯一 `(task_id, attempt_no)`）。`notification_rules.application_ids` / `channel_ids` 存内部数字 ID（NULL=全部），API 层与公开 ID 互转——Worker 直接按内部 ID 匹配。

## 评论分析（情感 / 主题）

供应商无关的本地分析器，不调用外部模型（用户决定「先不做 AI」时选了这条路）。扩展点是 `ReviewAnalyzer` 接口，接 Workers AI / Claude 时新增一个实现并在 `analyzePendingReviews` 调用处传入即可，不要改调用方协议。

- `edge/src/analysis/types.ts`：`SENTIMENTS = ['positive','neutral','negative']`、`REVIEW_TOPICS`（bugs/performance/ui/features/pricing/ads/support/account/content/other）、`TOPIC_LABELS`、`AnalyzerInput`/`AnalyzerOutput`/`ReviewAnalyzer`。
- `edge/src/analysis/heuristic.ts`：`heuristicAnalyzer.version = 'heuristic-v1'`，星级先验 + 关键词短语计分（强负面 -0.4/条上限 -0.8，轻负面 -0.2/条上限 -0.4，正面 +0.25/条上限 +0.5，遇转折词正面减半），阈值 ±0.4；主题按命中数取前 3；无正文时直接按星级判定。
- `edge/src/analysis/pipeline.ts`：`analyzePendingReviews(db, {limit, analyzer})` 取 `analyzed_at IS NULL` 按 id 升序，`db.batch()` 写回，返回 `{analyzed, remaining, version}`。
- 接入：`edge/src/worker/tick.ts` 在通知阶段后、`cleanupRetention()` 前跑一批（`ANALYSIS_BATCH_SIZE`，默认 40），失败只 warn 不影响入库；`TickSummary.analysis` 记录结果。
- 表层：`edge/migrations/0002_review_analysis.sql` 给 `reviews` 加 `sentiment/sentiment_score/topics/analysis_version/analyzed_at`（`topics` 是 JSON 数组文本）；`GET /reviews` 支持 `sentiment`、`topic` 筛选；`GET /analytics/sentiment` 返回 `totals`（含 `analyzed/unanalyzed` 与三个 ratio）、`buckets`、`topics`（前 8，带 `negativeCount`）。
- Web：`web/src/components/common/sentiment.tsx`（`SENTIMENT_LABELS`/`SENTIMENT_TONES`/`TOPIC_LABELS`/`SentimentBadge`/`TopicChips`）；评论列表行内展示 + 「全部情感」筛选；详情页「情感与主题」卡；分析页「评论情感」「常见主题」两卡（主题点击跳 `/app/reviews?topic=`）。
- 换算法或换模型后要把 `analysis_version` 更新并批量重跑（把 `analyzed_at` 置 NULL 或按 version 过滤），否则新旧结果会混在一起。

## 评论告警（差评激增 / 每日摘要）

- 事件类型在 edge 侧扩到 6 个：`review.created`、`review.updated`、`review.spike`、`review.digest`、`sync.failed`、`auth.invalid`（`edge/src/modules/notifications/notifications.schema.ts` 的 `EVENT_TYPES`，Web 的 `EVENT_TYPE_LABELS` 必须同步）。
- 规则表加了两列（迁移 `edge/migrations/0003_alert_rules.sql`）：`window_minutes`（spike 是检测窗口、digest 是统计窗口，默认 5–10080）、`threshold_count`（spike 触发条数，1–1000）。`notification_rules.event_type` 仍是自由文本，新增事件不需要改表。
- 检测在 Worker tick 里：`edge/src/worker/alerts.ts` 的 `detectAndQueueAlerts(db, {digestHourUtc}, now)`，在采集/通知阶段之后、`analyzePendingReviews` 之前调用（`tick.ts`）。
  - `review.spike`：按「工作区 × 应用 × 规则」查窗口内 `rating <= maxRating` 的新评论数，≥ `threshold_count` 才入队；每个窗口桶（`windowStart`）只入队一次，去重键 `spike:<ruleId>:<applicationId>:<windowStart>`，不会每分钟重复轰炸。
  - `review.digest`：只有在 `digestHourUtc`（env `DIGEST_HOUR_UTC`，默认 1）那一小时才跑，统计窗口内新增数、低星数、均分、情感分布与前 3 个主题，每天一条，去重键 `digest:<ruleId>:<YYYY-MM-DD>`。
  - 入队走 `notification_outbox`（`buildAlertOutbox` 生成 title/message/fields），payload 字段与 `review.created` 批次消息同构，发送器无需改动。
- 前端：通知页「新增规则」弹窗按事件类型切换表单——`review.spike` 显示「检测窗口 / 触发条数 / 低星阈值」，`review.digest` 显示「统计窗口（分钟，1440=1 天）」，其余事件仍然是评分区间；快捷模板已加「差评激增」「每日摘要」。

## 评论批量处理与 CSV 导出

- `PATCH /reviews/bulk-status`（body `{ids: string[], status}`，最多 200 条）：按工作区校验后返回 `{updated, missing}`，缺失的公开 ID 不报错只回列；每条变更都写 `review_events`（`status_changed`，`new_values.bulk = true`）。前端评论列表加了勾选列 + 「已选 N 条 → 批量标记」工具条，翻页/换筛选会自动清空勾选。
- `GET /reviews/export`：按与列表相同的筛选（`sentiment`/`topic`/`rating`/`applicationId`/`keyword`/时间…）导出 CSV，最多 5000 行，带 UTF-8 BOM、`Content-Disposition: attachment; filename="reviews-YYYYMMDD.csv"`；单元格以 `= + - @` 开头时前置单引号，防止 Excel 公式注入。主题导出为中文标签。前端用 `requestBlob()`（`web/src/lib/api/client.ts`）拿 blob 再 `URL.createObjectURL` 下载——**不要用 `<a href>` 直链**，`X-Workspace-Id` 头带不过去。
- `reviewsRoutes` 里 `/export`、`/countries` 必须注册在 `/:id` 之前，否则会被当成评论 ID。

## AI 配置入口（尚未接入模型）

用户决定「先不做 AI」，但保留两种未来接入方式的配置位：**平台托管**（`mode='platform'`）与**用户自带 Key**（`mode='byok'`）。当前只有配置面，没有任何外部模型调用——评论情感/主题仍走本地 `heuristic` 分析器。

- 表 `workspace_ai_settings`（迁移 `edge/migrations/0004_workspace_ai_settings.sql`）：`workspace_id` 唯一 + `mode`（`disabled|platform|byok`）+ `provider`/`model` + `api_key_ciphertext`/`api_key_key_version`（AES-GCM，格式同为 `v1.<iv>.<tag>.<ct>`）+ `updated_by_user_id`。
- 接口：`GET /workspaces/:id/ai-settings`（成员可读）、`PATCH /workspaces/:id/ai-settings`（仅 owner/admin），响应只有 `{mode, provider, model, hasApiKey, updatedAt}`，**任何情况下都不回传 key 明文**；`apiKey: null` 表示清除，字符串表示覆盖，省略表示保持不变。
- Web：工作区设置页「AI 分析」卡（`web/src/pages/app/settings-workspace.tsx`），三档分段控件 + byok 时的服务商/模型/Key 表单 + 「清除已保存的 Key」。
- 接入真实模型时：新增 `ReviewAnalyzer` 实现读取这张表，`heuristicAnalyzer` 保留为无配置时的兜底。

## Adapter 契约

```ts
interface StoreReviewAdapter {
  validateConnection(credentials): Promise<ValidationResult>;
  fetchReviews(input: FetchReviewsInput): Promise<FetchReviewsResult>;
}
```

API 侧（`api/src/modules/stores/adapters/`）只做凭据校验；Worker 侧（`cloudworker/src/adapters/`）负责实际采集。Adapter 不碰业务数据库、不发通知、不判断 Workspace 权限。注册表：`adapterRegistry`。

## 接口约定

统一响应 `{ data, meta: { requestId } }`，分页 `meta` 带 `page/pageSize/total`；错误 `{ error: { code, message, details? }, meta }`，前端只依赖稳定的 `code`。认证用 HttpOnly Cookie（`rm_access` / `rm_refresh` / 管理员 `rm_admin`），刷新令牌轮换并检测重用。Admin 路由在 `/api/v1/admin` 下，控制器类级 `@Public()` 跳过全局 JWT Guard，由 `AdminAuthGuard` 校验 JWT + `admin_sessions` 活跃记录。

`web/src/lib/api/client.ts` 的 `requestList` 只把 `page/pageSize/method/body/workspaceId/query` 当框架字段，**其余平铺键一律并入查询串**（`applicationId`、`status`、`keyword`、`sort`…）。新增列表接口时把筛选条件平铺传给 `requestList` 即可，不要再手工塞进 `query`；反过来，任何非查询参数也不许平铺传进来。曾因这层把筛选条件全吞掉，导致「选了应用仍然是全部数据」。

## 工具链陷阱（已踩过，勿重复）

- `pnpm exec tsc` 会解析到全局 TypeScript 5.0.2，对装饰器报假的 TS1238/1239/1240/1241，并让 `IsNull()` 等报"不可赋值"。**验证一律用 `pnpm typecheck`**；IDE 的单文件诊断（含 web/dash 的 `Cannot find module '@/...'`、`React refers to a UMD global`）同样是假阳性。
- 传给 `@UseGuards(GuardClass)` 的 Guard 在**宿主模块**的注入器中实例化：宿主模块必须能解析 Guard 的依赖。`CommonModule` 是 `@Global()` 且 `exports: [TypeOrmModule, WorkspaceGuard, WorkspaceRolesGuard]`；新增业务模块要 `imports: [CommonModule]`。
- `private readonly dataSource: import('typeorm').DataSource` 会擦除注入元数据导致启动报 `Nest can't resolve dependencies`，必须加 `@InjectDataSource()`。
- `nest start --watch` 崩溃后可能残留进程占用 3060（`EADDRINUSE`）且不再重编译：`lsof -ti :3060 | xargs -r kill -9; pkill -f "nest start"` 后重启，日志出现 `Nest application successfully started` 才算成功。
- mysql2 参数类型是 `SqlParam[]`（`string | number | Date | Buffer | null`），不能用 `unknown[]`；查询返回类型写 `query<RowDataPacket & {...}>`，不要写 `RowDataPacket[]`。
- 迁移生成后 `CreateDateColumn` 会变成 `datetime(6)` + `CURRENT_TIMESTAMP(6)`，属正常，无需重新生成。

## 文档地图与冲突优先级

| 文件 | 作用 |
|---|---|
| `ReviewMonitor_Docs/01_PRODUCT_PRD.md` | 产品范围、用户场景、功能需求、MVP 验收 |
| `ReviewMonitor_Docs/02_WEB_DESIGN.md` | Web 用户端信息架构、路由、交互与前端工程约束 |
| `ReviewMonitor_Docs/03_DASH_DESIGN.md` | Dash 管理端（Arco Design Pro）页面与权限 |
| `ReviewMonitor_Docs/04_TECHNICAL_ARCHITECTURE.md` | 系统架构、任务队列、Outbox、Adapter、安全、部署 |
| `ReviewMonitor_Docs/05_DATABASE.md` | 表结构、唯一约束、索引、多租户规则 |
| `ReviewMonitor_Docs/06_API_SPEC.md` | API 约定与接口草案 |
| `ReviewMonitor_Docs/07_MVP_PLAN.md` | 阶段划分、开发顺序、验收清单、风险 |

文档冲突时优先级：**用户明确确认的产品决策 > `04_TECHNICAL_ARCHITECTURE.md` 的架构约束 > `01_PRODUCT_PRD.md` 的产品范围 > 其他细化文档**。
