import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Bell,
  Boxes,
  Clock,
  KeyRound,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Store,
  Workflow,
} from 'lucide-react';
import { PageHeader, SectionCard } from '@/components/common/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const STEPS = [
  {
    icon: Boxes,
    title: '新建应用',
    body: '在「应用」页新建应用，填名称即可；创建后到应用详情页添加「商店配置」（该应用在哪些商店上架、各自的商店应用 ID、商店页链接）。',
    to: '/app/applications/new',
    action: '去新建',
  },
  {
    icon: KeyRound,
    title: '连接市场凭据',
    body: '在「商店」页按市场添加凭据，保存后可以点「测试」校验，凭据加密存储、不会明文回显。',
    to: '/app/stores',
    action: '去配置',
  },
  {
    icon: RefreshCw,
    title: '新建同步策略',
    body: '应用详情页的「商店配置」里填好每个上架商店的应用 ID（App Store 数字 ID / Package Name / 华为 App ID），再到「同步策略」页选应用、勾选商店并设置采集频率，创建后即开始排队采集。',
    to: '/app/sync',
    action: '去创建',
  },
  {
    icon: Clock,
    title: '等待首轮采集',
    body: '每条策略可单独设频率（15 分钟到 12 小时），也可关闭自动执行、用「立即执行」手动触发。首次采集需要等一个周期。',
    to: '/app/sync',
    action: '看执行状态',
  },
  {
    icon: MessageSquare,
    title: '处理评论与通知',
    body: '评论按「未处理 / 处理中 / 已解决 / 忽略」流转，可加内部备注；低星评论可推送到飞书、Telegram 或 Webhook。',
    to: '/app/reviews',
    action: '去处理',
  },
];

type FieldGuide = {
  field: string;
  desc: string;
  where: string;
};

type MarketGuide = {
  key: string;
  label: string;
  summary: string;
  credential: string;
  fields: FieldGuide[];
  binding: string;
  notes: string[];
  links: { label: string; href: string }[];
};

const MARKETS: MarketGuide[] = [
  {
    key: 'apple',
    label: 'App Store',
    summary: '使用 App Store Connect API 密钥读取客户评论。',
    credential: 'App Store Connect API 密钥（.p8）',
    fields: [
      {
        field: 'Issuer ID',
        desc: '团队级标识，形如 57246542-96fe-1a63-e053-0824d011072a。',
        where: 'App Store Connect → 用户和访问 → 集成（密钥）→ App Store Connect API，页面顶部「Issuer ID」。',
      },
      {
        field: 'Key ID',
        desc: '单个密钥的标识，形如 2X9R4HXF34。',
        where: '同一页面的密钥列表里，每条密钥右侧的 Key ID。',
      },
      {
        field: '私钥（.p8 内容）',
        desc: '以 -----BEGIN PRIVATE KEY----- 开头、-----END PRIVATE KEY----- 结尾的完整文本。',
        where: '生成密钥时下载的 AuthKey_XXXXXXXXXX.p8 文件，用文本编辑器打开后整段粘贴（只可下载一次）。',
      },
    ],
    binding: '在应用详情页的「商店配置」里添加 App Store，填 App 数字 ID：App Store 链接 apps.apple.com/cn/app/…/id123456789 中的 123456789。同步策略里不再单独填 ID。',
    notes: [
      'API 密钥的访问权限需要「App 管理」或「管理员」，只读权限读不到评论。',
      'Issuer ID 属于团队，所有 App 共用；Key ID 与 .p8 必须成对使用。',
    ],
    links: [{ label: 'App Store Connect', href: 'https://appstoreconnect.apple.com' }],
  },
  {
    key: 'google',
    label: 'Google Play',
    summary: '使用 Google Cloud 服务账号读取 Play 评论。',
    credential: '服务账号 JSON 密钥',
    fields: [
      {
        field: 'client_email',
        desc: '服务账号邮箱，形如 xxx@项目ID.iam.gserviceaccount.com。',
        where: 'Google Cloud Console → IAM 与管理 → 服务账号 → 选中账号，复制邮箱；或直接看下载的 JSON 里 client_email。',
      },
      {
        field: 'private_key',
        desc: 'JSON 里 private_key 的完整内容，含 BEGIN / END PRIVATE KEY 与 \\n 换行。',
        where: '同一服务账号的「密钥」标签页 → 添加密钥 → 创建新密钥（JSON）→ 下载后从文件里复制 private_key。',
      },
    ],
    binding: '在应用详情页的「商店配置」里添加 Google Play，填包名例如 com.example.app（Play Console 应用信息里的包名，不是应用名称）。',
    notes: [
      '需要先在 Google Cloud 项目里启用「Google Play Android Developer API」，否则接口返回 403。',
      '还要在 Play Console → 用户和权限里邀请该服务账号邮箱，并授予目标应用的「查看应用信息」权限；不给权限同样读不到评论。',
      '服务账号 JSON 只能下载一次，丢失需重新创建密钥。',
    ],
    links: [
      { label: 'Google Play Console', href: 'https://play.google.com/console' },
      { label: 'Google Cloud Console', href: 'https://console.cloud.google.com' },
    ],
  },
  {
    key: 'huawei',
    label: '华为应用市场',
    summary: '使用 AppGallery Connect 的 OAuth 2.0 客户端凭据读取评论。',
    credential: 'API 客户端（Client ID / Client Secret）',
    fields: [
      {
        field: 'Client ID',
        desc: 'AGC 服务端 API 的客户端标识，形如 100000000。',
        where: 'AppGallery Connect → 我的项目 → 项目设置 → API 客户端，页面里的 Client ID。',
      },
      {
        field: 'Client Secret',
        desc: '与 Client ID 配对的密钥，生成后只显示一次。',
        where: '同一个 API 客户端条目，点「查看」或「新建」时显示的秘密值，请立即保存。',
      },
    ],
    binding: '在应用详情页的「商店配置」里添加华为应用市场，填 AGC 应用信息页的 APP ID（纯数字），不是包名。',
    notes: [
      'AGC 项目需要开通「应用发布 / 评论查询」相关服务，并给 API 客户端勾选对应权限，否则接口返回鉴权失败。',
      '华为的评论接口按应用聚合，不区分国家时取默认地区。',
    ],
    links: [{ label: 'AppGallery Connect', href: 'https://developer.huawei.com/consumer/cn/service/josp/agc/index.html' }],
  },
  {
    key: 'mock',
    label: '演示商店',
    summary: '本地体验用，不需要凭据，绑定后自动生成示例评论。',
    credential: '无需凭据',
    fields: [],
    binding: '演示商店无需任何 ID，应用里不填也能建策略（会用应用名生成演示标识），保存后即可在「评论」页看到示例数据。',
    notes: ['演示数据只用于体验界面与流程，不会访问任何外部接口。'],
    links: [],
  },
];

const FAQ = [
  {
    q: '凭据会不会泄露？',
    a: '凭据保存前用 AES-256-GCM 加密，读取时只在服务端解密后交给采集任务；界面上只显示掩码，不会回显明文。',
  },
  {
    q: '为什么创建策略后没有评论？',
    a: '首次采集需要一个调度周期（默认 15 分钟）；另外常见原因是凭据权限不足或商店条目 ID 填错，可以先在「商店」页点「测试」，再到「同步策略」页看该条策略的最近同步时间与错误信息。',
  },
  {
    q: '能不能直接回复评论？',
    a: '当前版本只读采集评论，不向商店提交回复；处理状态与备注仅在工作区内可见，用于内部协作。',
  },
  {
    q: '同步失败了会怎样？',
    a: '失败记录会保留错误码与最近失败时间，任务按退避策略自动重试；持续失败时条目状态会显示「延迟」或「异常」，并在概览的采集状态里提示。',
  },
  {
    q: '小米、OPPO、vivo 能接吗？',
    a: '这些市场目前没有开放官方评论读取接口，所以暂不支持接入；接入后会以同样的方式出现在「商店」页。',
  },
];

function StepCard({ step, index }: { step: (typeof STEPS)[number]; index: number }) {
  const Icon = step.icon;
  return (
    <div className="flex h-full flex-col rounded-xl border border-border/80 bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <span className="font-mono text-[11px] text-muted-foreground/70">0{index + 1}</span>
      </div>
      <p className="mt-3 text-[13.5px] font-medium">{step.title}</p>
      <p className="mt-1 flex-1 text-[12.5px] leading-relaxed text-muted-foreground">{step.body}</p>
      <Link
        to={step.to}
        className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-foreground/80 transition-colors hover:text-foreground"
      >
        {step.action}
        <ArrowUpRight className="size-3.5" />
      </Link>
    </div>
  );
}

function MarketPanel({ market }: { market: MarketGuide }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{market.label}</Badge>
        <span className="text-[12.5px] text-muted-foreground">{market.summary}</span>
      </div>

      <div>
        <p className="micro-label">需要准备的凭据</p>
        <p className="mt-1 text-[13px]">{market.credential}</p>
      </div>

      {market.fields.length ? (
        <div className="min-w-0 overflow-hidden rounded-lg border border-border/80">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[9rem] whitespace-normal">填写字段</TableHead>
                  <TableHead className="w-[16rem] whitespace-normal">是什么</TableHead>
                  <TableHead className="whitespace-normal">从哪里获取</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {market.fields.map((field) => (
                  <TableRow key={field.field}>
                    <TableCell className="align-top font-mono text-[12px]">{field.field}</TableCell>
                    <TableCell className="whitespace-normal align-top text-[12.5px] text-muted-foreground">{field.desc}</TableCell>
                    <TableCell className="whitespace-normal align-top text-[12.5px]">{field.where}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : null}

      <div className="rounded-lg bg-muted/50 p-3.5">
        <p className="text-[12px] font-medium">绑定方式</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{market.binding}</p>
      </div>

      {market.notes.length ? (
        <ul className="space-y-1.5">
          {market.notes.map((note) => (
            <li key={note} className="flex gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
              <span className="mt-[7px] size-1 shrink-0 rounded-full bg-muted-foreground/50" />
              {note}
            </li>
          ))}
        </ul>
      ) : null}

      {market.links.length ? (
        <div className="flex flex-wrap gap-2">
          {market.links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-border/80 px-2.5 py-1 text-[12px] text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
            >
              {link.label}
              <ArrowUpRight className="size-3" />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HelpPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="帮助"
        description="从新建应用到收到第一条低星提醒，大约需要 20 分钟，其中大部分时间是在各自的市场后台申请凭据。"
        actions={
          <Button size="sm" variant="outline" asChild>
            <Link to="/app/stores">
              <Store /> 商店
            </Link>
          </Button>
        }
      />

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Workflow className="size-4 text-muted-foreground" />
            使用流程
          </span>
        }
        description="五步走完一轮闭环，每一步都可以单独重来，不影响已采集的数据。"
      >
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
          {STEPS.map((step, index) => (
            <StepCard key={step.title} step={step} index={index} />
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" />
            各市场如何连接
          </span>
        }
        description="凭据由市场后台签发，本产品只保存加密后的副本；三个市场的字段与获取位置各不相同。"
      >
        <Tabs defaultValue="apple" className="px-4 pb-4">
          <TabsList className="mt-1 w-full justify-start overflow-x-auto">
            {MARKETS.map((market) => (
              <TabsTrigger key={market.key} value={market.key}>
                {market.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {MARKETS.map((market) => (
            <TabsContent key={market.key} value={market.key} className="pt-4">
              <MarketPanel market={market} />
            </TabsContent>
          ))}
        </Tabs>
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <Bell className="size-4 text-muted-foreground" />
              通知怎么配
            </span>
          }
          description="推送与采集解耦：发送失败会重试，不影响采集。"
        >
          <div className="space-y-4 p-4">
            <div>
              <p className="text-[13px] font-medium">Telegram 机器人</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[12.5px] leading-relaxed text-muted-foreground">
                <li>在 Telegram 里找 @BotFather，发送 /newbot，按提示取名字，得到形如 1234567890:AA... 的 Bot Token。</li>
                <li>把机器人拉进目标群（或用私聊窗口），并确认它在群里能发消息。</li>
                <li>群组 Chat ID 一般是 -100 开头的负数，可用 @getidsbot 或 getUpdates 接口获取。</li>
                <li>在「通知」页新建渠道，类型选 Telegram，填 Bot Token 与 Chat ID，保存后点「测试」。</li>
              </ol>
            </div>
            <div>
              <p className="text-[13px] font-medium">飞书群机器人</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[12.5px] leading-relaxed text-muted-foreground">
                <li>在飞书群右上角「…」→ 设置 → 群机器人 → 添加机器人 → 自定义机器人，复制 Webhook 地址（形如 https://open.feishu.cn/open-apis/bot/v2/hook/…）。</li>
                <li>如果机器人安全设置里勾选了「签名校验」，把页面上的密钥一并复制过来。</li>
                <li>在「通知」页新建渠道，类型选「飞书」，填 Webhook 地址与签名密钥（可选），保存后点「测试」，群里会收到一张测试卡片。</li>
                <li>飞书国际版（Lark）请使用 open.larksuite.com 开头的地址；卡片已按低星 / 告警分别使用红、蓝标题。</li>
              </ol>
            </div>
            <div>
              <p className="text-[13px] font-medium">企业 Webhook</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[12.5px] leading-relaxed text-muted-foreground">
                <li>准备一个能接收 POST 的地址（钉钉 / 企业微信机器人或自建服务）。</li>
                <li>在「通知」页新建渠道，类型选 Webhook，填 URL；可填签名密钥，我们会用它在请求头 x-reviewmonitor-signature 里带上 HMAC-SHA256 签名，方便你方校验来源。</li>
                <li>本地调试需要允许内网地址：在 edge 的 .dev.vars 里设 ALLOW_PRIVATE_WEBHOOKS=true（生产必须为 false）。</li>
              </ol>
            </div>
            <div className="rounded-lg bg-muted/50 p-3.5">
              <p className="text-[12px] font-medium">规则</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                规则决定「什么事件推给哪些渠道」：事件类型有 新评论、评论更新、同步失败、凭据失效、差评激增、每日摘要（同步失败与凭据失效不需要评分区间），可限定应用与渠道；评分区间留空表示不限。差评激增要填检测窗口（分钟）、触发条数与低星阈值，同一窗口只提醒一次；每日摘要按天汇总新增数、低星数、平均分、情感分布与高频主题，窗口建议填 1440。常用组合：差评提醒 = 新评论 + 1–2 星，告警群 = 同步失败 + 凭据失效 + 差评激增，日报群 = 每日摘要。
              </p>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <Clock className="size-4 text-muted-foreground" />
              采集与状态说明
            </span>
          }
          description="理解下面几条，排查问题基本不用看日志。"
        >
          <div className="space-y-3 p-4">
            {[
              {
                label: '采集频率',
                value: '默认 15 分钟，可选 15 / 30 / 60 / 180 / 360 / 720 分钟；按商店条目单独设置。',
              },
              {
                label: '首轮采集',
                value: '绑定后等一个周期才出现数据；首轮取该应用最新一页评论，采集任务由调度器排队执行，高峰期可能再延后几分钟。',
              },
              {
                label: '评论状态',
                value: '未处理 → 处理中 → 已解决 / 忽略；状态与内部备注只在工作区内可见。',
              },
              {
                label: '失败重试',
                value: '采集任务与通知都按退避策略自动重试；持续失败会显示错误码与最近失败时间。',
              },
              {
                label: '凭据安全',
                value: 'AES-256-GCM 加密存储，界面只显示掩码；更换凭据后旧值立即作废。',
              },
              {
                label: '数据范围',
                value: '首轮同步从市场返回的最新一页评论开始，之后按上次同步时间前移重叠窗口增量抓取，不做全量历史回溯；同一评论只入库一次，变化会留下事件记录。',
              },
            ].map((item) => (
              <div key={item.label} className="flex gap-3 border-b border-border/60 pb-3 last:border-0 last:pb-0">
                <span className="w-16 shrink-0 text-[12px] text-muted-foreground">{item.label}</span>
                <span className="text-[12.5px] leading-relaxed">{item.value}</span>
              </div>
            ))}
            <p className="flex items-start gap-1.5 text-[12px] text-muted-foreground">
              <ShieldCheck className="mt-px size-3.5 shrink-0" />
              全程只调用各市场官方接口，不模拟登录、不抓页面。
            </p>
          </div>
        </SectionCard>
      </div>

      <SectionCard title="常见问题" description="还有疑问可以先把凭据测试一遍，多数问题都能在那一步复现。">
        <div className="divide-y divide-border/60">
          {FAQ.map((item) => (
            <div key={item.q} className="px-4 py-3.5">
              <p className="text-[13px] font-medium">{item.q}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{item.a}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
