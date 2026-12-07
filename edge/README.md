# ReviewMonitor Edge（Cloudflare Workers）

Cloudflare Workers 原生后端：Hono 路由 + Drizzle ORM + D1（SQLite）数据库，取代仓库根目录下的 `api/`（NestJS + MySQL）与 `cloudworker/`（火山引擎 FC）。
HTTP 契约与 `api/` 完全一致（前缀 `/api/v1`、`{ data, meta }` 信封、ULID 公开 ID、稳定的错误 `code`），因此 `web/` 与 `dash/` 不用改代码即可对接。

## 技术栈

| 关注点 | 选型 |
|---|---|
| 路由 / 中间件 | Hono |
| 数据库 | Cloudflare D1（SQLite），Drizzle ORM |
| 鉴权 | JWT（jose，HS256）+ HttpOnly Cookie，密码 PBKDF2-SHA256（WebCrypto） |
| 商店凭据加密 | AES-256-GCM（`v1.<iv>.<tag>.<ciphertext>`，base64url） |
| 任务队列 | 仍是 D1 表 `review_tasks` / `notification_outbox` + Cron Trigger 扫描 |
| 测试 | vitest + `@cloudflare/vitest-plugin`（进程内 Workers 运行时 + 内存 D1） |

## 目录

```
edge/
├── migrations/            D1 SQL 迁移（0001_init.sql：21 张表）
├── src/
│   ├── app.ts             Hono 应用装配（middleware + 各模块路由）
│   ├── index.ts           Workers 入口：fetch + scheduled
│   ├── config/env.ts      绑定与环境变量类型
│   ├── db/                Drizzle schema 与 client
│   ├── lib/               http/errors/ids/time/crypto/jwt/cookies
│   ├── adapters/          Apple / Google / 华为 / mock 商店适配器
│   ├── modules/           auth、users、workspaces、applications、stores、
│   │                      reviews、analytics、notifications、admin
│   └── worker/            scheduler、review-sync、notification 投递
├── test/                  vitest 集成测试（真实路由 + 内存 D1）
└── wrangler.jsonc         Worker 配置：D1 绑定、Cron Trigger、vars
```

## 本地开发

```bash
cd edge
pnpm install
cp .dev.vars.example .dev.vars        # 填 4 个密钥（≥16 字符）
pnpm db:migrate:local                 # 把 migrations/ 应用到本地 D1
pnpm dev                              # wrangler dev，默认 http://127.0.0.1:8787
pnpm test                             # vitest（自带测试用密钥与迁移，无需 .dev.vars）
pnpm typecheck
```

前端对接（两个前端都用 `/api/v1` 相对路径，Vite 只做代理）：

```bash
cd web && VITE_API_PROXY=http://127.0.0.1:8787 pnpm dev   # :5160
cd dash && VITE_API_PROXY=http://127.0.0.1:8787 pnpm dev  # :5161
```

`WEB_ORIGIN` / `DASH_ORIGIN` 是 CSRF Origin 白名单，换端口要同步改 `.dev.vars`，否则写请求返回 `CSRF_ORIGIN_REJECTED`。

Cron 触发（采集调度与通知投递）在本地不会自动跑，手动触发一次：

```bash
curl "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"
```

（需要 `wrangler dev --test-scheduled`。）

## 部署

```bash
cd edge
wrangler d1 create reviewmonitor          # 记下 database_id，填进 wrangler.jsonc
pnpm db:migrate                           # 应用迁移到远端 D1
wrangler secret put JWT_ACCESS_SECRET
wrangler secret put JWT_REFRESH_SECRET
wrangler secret put JWT_ADMIN_SECRET
wrangler secret put CREDENTIAL_ENCRYPTION_KEY
wrangler secret put WEB_ORIGIN            # 生产前端域名，逗号分隔可写多个
wrangler secret put DASH_ORIGIN
pnpm deploy
```

`CREDENTIAL_ENCRYPTION_KEY` 一旦更换，已存的商店凭据与通知渠道配置将无法解密，必须与迁移前的值保持一致。

## 与 `api/` 的差异（有意为之）

- 数据库从 MySQL 8 换成 D1（SQLite）：时间列是 ISO-8601 UTC 文本，布尔是 0/1，JSON 存文本；`cursor` 是保留字，SQL 里始终加引号。
- 没有跨语句事务，需要原子性的多行写入用 `D1Database.batch()`；任务领取靠条件 `UPDATE ... WHERE` + 检查影响行数。
- D1 没有行锁与 `SKIP LOCKED`，调度改为有界的批量领取（每 tick 处理固定数量），剩余任务留给下一次 Cron。
- 密码哈希从 bcryptjs 换成 PBKDF2-SHA256（WebCrypto 无 bcrypt）。因为没有历史用户数据，不需要兼容 bcrypt。
- 不保留 `api/` 的TypeORM 迁移与 `cloudworker/` 的火山引擎 FC 入口。
