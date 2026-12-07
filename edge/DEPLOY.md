# edge 部署到 Cloudflare（Workers + D1 + Cron）

**当前线上状态（2026-12-07）**

- Worker：`https://reviewmonitor-edge.wkgw.workers.dev`（账号 `asillyfox@gmail.com`）
- D1：`reviewmonitor`，`database_id = ad99a1c6-8e7b-42f4-a638-cf33f14f4a27`，四个迁移已应用到远端
- 四个 `JWT_*` / `CREDENTIAL_ENCRYPTION_KEY` 已 `wrangler secret put`；管理员密码与这四个密钥
  备份在 `edge/.prod-secrets.local`（已 gitignore，**不要提交，也不要丢**——密钥只在创建时可见）
- 管理员账号已种入远端 D1：`admin@reviewmonitor.local`（密码见上面的备份文件）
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

`wrangler.jsonc` 已声明 `"triggers": { "crons": ["* * * * *"] }`，部署后每分钟会跑一次
`runScheduledTick`（回收租约 → 建任务 → 采集 → 发通知 → 分析 → 告警 → 清理）。
Cron 时区是 UTC；每日摘要在 `DIGEST_HOUR_UTC`（默认 1，即北京时间 9 点）触发。

## 5. 建管理员账号

```bash
pnpm db:seed:admin admin@example.com '<强密码>' "平台管理员" --remote
```

## 6. 前端

web / dash 是纯静态 Vite 产物，用 Pages 或任意静态托管：

```bash
pnpm --dir web build      # dist/，接口路径写死为 /api/v1
pnpm --dir dash build
```

两种接法（二选一）：

- **同域反代**：让 `https://<web 域名>/api/v1/*` 反代到 `https://reviewmonitor-edge.<账号>.workers.dev/api/v1/*`，前端零配置。
- **跨域直连**：前端构建前设置 `VITE_API_BASE=https://reviewmonitor-edge.<账号>.workers.dev/api/v1`；
  Cookie 走 `SameSite=Lax` 的话需要把两端放同一站点（同一主域不同子域即可），并确认 `WEB_ORIGIN` /
  `DASH_ORIGIN` 里写了前端域名，否则写请求会被 CSRF 拦成 `CSRF_ORIGIN_REJECTED`。

## 验收

```bash
curl -s https://<worker 域名>/api/v1/auth/capabilities   # {registrationEnabled, passwordResetEnabled:false}
```

再用浏览器登录 web，绑一条 mock 商店策略，点「立即执行」，等 1 分钟看评论是否入库
（生产建议先用 mock 跑通再关 `STORE_MOCK_ENABLED`）。
