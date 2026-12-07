# edge 部署到 Cloudflare（Workers + D1 + Cron）

**当前线上状态（2026-12-07）**

- Worker：`https://reviewmonitor-edge.wkgw.workers.dev`（账号 `asillyfox@gmail.com`）
- D1：`reviewmonitor`，`database_id = ad99a1c6-8e7b-42f4-a638-cf33f14f4a27`，四个迁移已应用到远端
- 四个 `JWT_*` / `CREDENTIAL_ENCRYPTION_KEY` 已 `wrangler secret put`；管理员密码与这四个密钥
  备份在 `edge/.prod-secrets.local`（已 gitignore，**不要提交，也不要丢**——密钥只在创建时可见）
- 管理员账号已种入远端 D1：`admin@reviewmonitor.local`（密码见上面的备份文件）
- 前端：`https://reviewmonitor-web.pages.dev`（用户端）、`https://reviewmonitor-dash.pages.dev`（管理端），
  各带一个 `functions/api/[[route]].ts` 把同源 `/api/*` 反代到 Worker
- 注册已关闭（`ALLOW_PUBLIC_REGISTRATION=false`），账号用 `pnpm db:seed:user` 开通
- **本机访问 pages.dev / workers.dev 都要走代理**（例如 `HTTPS_PROXY=http://127.0.0.1:7897`）
- 本机直连 workers.dev 会超时，需要 `--proxy http://127.0.0.1:7897`（或让终端走代理）

只在首次部署时按顺序做一遍；之后的日常发布是 `pnpm deploy`。

## 0. 登录（需要你自己的浏览器）

```bash
cd edge
npx wrangler login          # 会打开浏览器授权；CI 里改用 CLOUDFLARE_API_TOKEN
npx wrangler whoami         # 确认已登录且有目标账号
```

## 1. 建 D1 并回填 database_id

```bash
npx wrangler d1 create reviewmonitor
```

把输出的 `database_id` 写进 `wrangler.jsonc` 的 `d1_databases[0].database_id`（当前是
`00000000-0000-0000-0000-000000000000` 占位，必须替换，否则部署报找不到数据库）。

## 2. 写入密钥（一次一条，值不要提交到仓库）

```bash
openssl rand -base64 32   # 每个密钥单独跑一次
npx wrangler secret put JWT_ACCESS_SECRET
npx wrangler secret put JWT_REFRESH_SECRET
npx wrangler secret put JWT_ADMIN_SECRET
npx wrangler secret put CREDENTIAL_ENCRYPTION_KEY   # 一旦有过商店凭据就不能再改，否则旧密文解不开
```

`CREDENTIAL_ENCRYPTION_KEY` 与 `CREDENTIAL_KEY_VERSION` 要成对记住：换密钥时新建 version，
不要直接覆盖旧值。

## 3. 改 wrangler.jsonc 的 vars

```jsonc
"vars": {
  "ENVIRONMENT": "production",
  "WEB_ORIGIN": "https://<你的 web 域名>",       // CSRF 白名单，逗号分隔多个
  "DASH_ORIGIN": "https://<你的 dash 域名>",
  "ALLOW_PUBLIC_REGISTRATION": "false",           // 内测期建议关掉
  "ALLOW_PRIVATE_WEBHOOKS": "false",              // 生产必须 false
  "STORE_MOCK_ENABLED": "false"                   // 不想让线上出现演示商店就关
}
```

本地联调需要的同时保留 localhost 写法只在 `.dev.vars` 里出现，不要带进 `wrangler.jsonc`。

## 4. 应用迁移并部署

```bash
npx wrangler d1 migrations apply reviewmonitor --remote
pnpm deploy            # = wrangler deploy
```

密码哈希用 PBKDF2-SHA256 + 100000 次迭代：Workers 的 WebCrypto **拒绝 >100000 次**（抛
`NotSupportedError`），本地 workerd 不强制，所以改成 210000 会有「本地能登录、线上 500」的坑。
改迭代次数后必须重新种管理员（旧哈希解不开），见 `test/password-iterations.spec.ts`。

`wrangler.jsonc` 已声明 `"triggers": { "crons": ["* * * * *"] }`，部署后每分钟跑一次（Cloudflare 最小粒度；单次预算 `WORKER_TIME_BUDGET_MS=25000`，每 tick 最多 5 个采集任务、20 条通知）
`runScheduledTick`（回收租约 → 建任务 → 采集 → 发通知 → 分析 → 告警 → 清理）。
Cron 时区是 UTC；每日摘要在 `DIGEST_HOUR_UTC`（默认 1，即北京时间 9 点）触发。

## 5. 建管理员账号

```bash
pnpm db:seed:admin admin@example.com '<强密码>' "平台管理员" --remote
```

## 6. 前端（Cloudflare Pages + 同源反代）

web / dash 各有一个 Pages 项目：`reviewmonitor-web`、`reviewmonitor-dash`。项目根目录下的
`functions/api/[[route]].ts` 是 Pages Function，把同源 `/api/*` 转发到上面的 Worker。

为什么不在前端直接 `VITE_API_BASE` 指 Worker：`pages.dev` 与 `workers.dev` 属于不同站点，
会话 Cookie 是 `SameSite=Lax`，跨站请求不会带上，登录态会直接失效。反代保持同源，Cookie 落在
Pages 域名上，Worker 只需把 `WEB_ORIGIN` / `DASH_ORIGIN` 配成 Pages 域名（Origin 校验照旧生效）。

```bash
# web
cd web && pnpm build
npx wrangler pages deploy dist --project-name reviewmonitor-web --branch main --commit-dirty=true --force

# dash
cd dash && pnpm build
npx wrangler pages deploy dist --project-name reviewmonitor-dash --branch main --commit-dirty=true --force
```

- **必须加 `--force`**：新版 Pages 会委派给 Workers Static Assets，直接重跑会整目录上传并在
  免费版 20000 文件上限上报错；`--force` 走旧版 Pages 部署通道。
- 换域名时改 `wrangler.jsonc` 的 `WEB_ORIGIN` / `DASH_ORIGIN` 后重新 `pnpm deploy` Worker，
  否则写请求会被 CSRF 拦成 `CSRF_ORIGIN_REJECTED`。
- 反代上游默认 `https://reviewmonitor-edge.wkgw.workers.dev`，换 Worker 域名时改
  `web/functions/api/[[route]].ts` 与 `dash/functions/api/[[route]].ts` 的 `DEFAULT_UPSTREAM`
  （或在 Pages 项目里设 `API_UPSTREAM` 环境变量）。

## 7. 开通账号（注册已关闭）

线上 `ALLOW_PUBLIC_REGISTRATION=false`，注册页显示「暂未开放」。开通账号：

```bash
pnpm db:seed:user <email> '<密码>' "<显示名>" ["<工作区名>"] --remote   # 建用户 + 工作区（owner）
pnpm db:seed:admin <email> '<密码>' "<显示名>" --remote                 # 建/重置管理端账号（dash）
```

`seed-user` 与 `POST /auth/register` 写同样的三行（users / workspaces / workspace_members），
可重复执行：已存在时只重置密码与显示名，不会重复建工作区。

## 验收

```bash
curl -s https://reviewmonitor-web.pages.dev/api/v1/auth/capabilities   # registrationEnabled:false
```

再用浏览器打开 `https://reviewmonitor-web.pages.dev` 登录（账号用 `db:seed:user` 开通），
绑一条 mock 商店策略并点「立即执行」，几分钟内回评论页看数据是否入库。
