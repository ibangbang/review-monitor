# ReviewMonitor API 设计草案

## 1. 通用约定

- Base URL 示例：`https://api.example.com/v1`（正式域名待定）；
- JSON 请求与响应；
- UTF-8；
- 时间采用 ISO 8601 UTC；
- 金额如未来出现，使用最小货币单位或字符串；
- 统一分页；
- 所有错误使用稳定 `code`，前端不依赖错误文案做逻辑。

响应建议：

```json
{
  "data": {},
  "meta": {
    "requestId": "req_xxx"
  }
}
```

分页响应：

```json
{
  "data": [],
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 120,
    "requestId": "req_xxx"
  }
}
```

错误响应：

```json
{
  "error": {
    "code": "WORKSPACE_ACCESS_DENIED",
    "message": "You do not have access to this workspace"
  },
  "meta": {
    "requestId": "req_xxx"
  }
}
```

## 2. 认证

建议：
- Access Token 短期有效；
- Refresh Token 可撤销并轮换；
- Refresh Token 使用安全存储方式；
- Web 使用 HttpOnly、Secure、SameSite Cookie 优先；如采用 Bearer Token，需评估 XSS 风险；
- 移动端未来使用安全存储；
- Dash 独立管理员认证与权限。

## 3. 用户接口

| Method | Path | 说明 |
|---|---|---|
| POST | `/auth/register` | 注册 |
| POST | `/auth/login` | 登录 |
| POST | `/auth/refresh` | 刷新会话 |
| POST | `/auth/logout` | 退出 |
| GET | `/auth/me` | 当前用户 |
| GET | `/users/me` | 用户资料 |
| PATCH | `/users/me` | 修改资料 |

## 4. Workspace 接口

| Method | Path | 说明 |
|---|---|---|
| GET | `/workspaces` | 我的 Workspace |
| POST | `/workspaces` | 创建 Workspace |
| GET | `/workspaces/:id` | Workspace 详情 |
| PATCH | `/workspaces/:id` | 修改 Workspace |
| GET | `/workspaces/:id/members` | 成员列表 |
| POST | `/workspaces/:id/members` | 邀请成员（后续） |

所有 Workspace 业务接口必须验证当前用户成员身份。

## 5. 应用与市场接口

| Method | Path | 说明 |
|---|---|---|
| GET | `/applications` | 应用列表 |
| POST | `/applications` | 创建应用 |
| GET | `/applications/:id` | 应用详情 |
| PATCH | `/applications/:id` | 修改应用 |
| DELETE | `/applications/:id` | 归档应用（保留数据，汇总与列表中不再展示） |
| DELETE | `/applications/:id/permanent` | 彻底删除应用：级联清理其评价、评价事件与备注、同步策略、采集任务与任务尝试记录（不可恢复，204） |
| GET | `/applications/:id/stores` | 该应用的商店配置列表（`application_stores`） |
| POST | `/applications/:id/stores` | 添加商店配置（`storeType` + `externalAppId` / `displayName` / `storeUrl`；重复市场 409 `APPLICATION_STORE_EXISTS`，`mock` 不允许配置 400 `STORE_TYPE_NOT_CONFIGURABLE`） |
| PATCH | `/application-stores/:id` | 修改商店配置（`externalAppId` / `displayName` / `storeUrl` / `status`；市场不可改） |
| DELETE | `/application-stores/:id` | 移除商店配置（仍有未删除的同步策略在用 → 409 `APPLICATION_STORE_IN_USE`，204） |
| POST | `/applications/:id/store-apps` | 绑定市场条目（`externalAppId` 可省略：按市场从该应用的商店配置推导，缺 ID 返回 `STORE_APP_ID_REQUIRED` 422；同一应用在同一市场只能有一条策略，重复创建返回 `STORE_APP_ALREADY_BOUND` 409） |
| GET | `/applications/:id/store-apps` | 市场条目列表 |
| PATCH | `/store-apps/:id` | 更新市场绑定（`externalAppId` / `countryCode` / `storeUrl` / `displayName` / `iconUrl` / `status` / `enabled` / `intervalMinutes`；改 `externalAppId` 冲突返回 `STORE_APP_DUPLICATED` 409） |
| DELETE | `/store-apps/:id` | 删除策略（软删：`status=disabled`，列表与统计不再返回，历史评价保留关联） |
| GET | `/store-connections` | 市场连接列表 |
| POST | `/store-connections` | 创建市场连接 |
| POST | `/store-connections/:id/validate` | 测试授权 |
| PATCH | `/store-connections/:id` | 更新授权 |
| DELETE | `/store-connections/:id` | 删除授权 |

创建连接请求不得在响应中返回已保存的密钥明文。

应用对象带 `stores` 数组（`application_stores` 行，即「商店配置」）：`{ id, storeType, externalAppId, displayName, storeUrl, status, createdAt, updatedAt }`，一个应用可以有多个商店，各自独立增删改；`externalAppId` 为空串表示已配置但还没填 ID。新增市场只是在 `store_type` 里多一个取值，不涉及表结构变更。同步策略不再要求填写 `externalAppId`，由 API 从该应用该市场的商店配置推导（Google 可回退 `packageName`）并同步到已绑定的 `store_apps.external_app_id`；缺 ID 返回 `STORE_APP_ID_REQUIRED` 422（Apple 评论接口只认数字 App ID，华为只认 AGC App ID，不能用 bundle id / 包名代替）。`bundleId` / `packageName` 保留为历史字段。

应用对象含两套评分：`averageRating` 是本地已采集评论的平均分，`officialRating` / `officialRatingCount` 是商店公开页的官方评分与评分人数（多商店按人数加权，由 CloudWorker 采集时刷新，可能为 `null`）。`GET /store-apps` 每项同样带 `officialRating` / `officialRatingCount` / `officialRatingUpdatedAt`；不传 `status` 时排除已删除（`disabled`）的策略，暂停（`paused`）仍返回；明确传 `status=disabled` 才列出已删除的。删除后重建同一策略会复用原记录（不会 409）。同一应用在同一市场最多一条策略，由唯一索引 `uk_store_apps_app_store (application_id, store_type)` 与 `createStoreApp()` 的 409 双重保证——两条策略会采回同一批外部评论，造成重复数据。评论本身按「商店给的三方评论 ID + 应用 + 市场」去重（唯一索引 `uk_reviews_app_store_ext`），采集不区分国家，国家只用于列表筛选。

## 6. 评价接口

| Method | Path | 说明 |
|---|---|---|
| GET | `/reviews` | 评价列表（筛选：`applicationId` / `storeType` / `country` / `rating` / `status` / `appVersion` / `keyword` / `from` / `to` / `sort`；已归档应用默认不返回） |
| GET | `/reviews/countries` | 评价列表的国家筛选项（`{countries:[{countryCode,count}]}`，按条数倒序，排除归档应用） |
| GET | `/reviews/:id` | 评价详情 |
| PATCH | `/reviews/:id/status` | 更新内部处理状态 |
| GET | `/reviews/:id/events` | 评价变化历史 |
| GET | `/reviews/:id/notes` | 内部备注列表 |
| POST | `/reviews/:id/notes` | 新增备注 |
| POST | `/reviews/:id/reply` | 发布开发者回复到商店（body 1–5000 字；已回复返回 `REVIEW_ALREADY_REPLIED` 409，商店不支持返回 `REPLY_NOT_SUPPORTED` 422） |

`GET /reviews` 支持：
- `applicationId`
- `storeType`
- `rating`
- `status`
- `country`
- `appVersion`
- `keyword`
- `from`
- `to`
- `sort`
- `page`
- `pageSize`

所有筛选都必须限制在当前 Workspace 范围内；已归档应用（`applications.status = 'archived'`）的评价默认不返回。

## 7. 通知接口

| Method | Path | 说明 |
|---|---|---|
| GET | `/notification-channels` | 渠道列表 |
| POST | `/notification-channels` | 创建渠道 |
| PATCH | `/notification-channels/:id` | 修改渠道 |
| DELETE | `/notification-channels/:id` | 删除渠道 |
| POST | `/notification-channels/:id/test` | 测试发送 |
| GET | `/notification-rules` | 规则列表 |
| POST | `/notification-rules` | 创建规则 |
| PATCH | `/notification-rules/:id` | 修改规则 |
| GET | `/notification-history` | 通知历史 |
| DELETE | `/notification-history` | 清空发送记录（仅删除已结束的 `sent`/`failed`/`cancelled`，返回 `{ deleted }`） |

## 8. Analytics 接口

| Method | Path | 说明 |
|---|---|---|
| GET | `/analytics/overview` | 总览指标 |
| GET | `/analytics/reviews/trend` | 评价趋势 |
| GET | `/analytics/reviews/distribution` | 评分分布 |
| GET | `/analytics/applications/comparison` | 应用对比 |
| GET | `/analytics/sync-health` | 用户侧同步健康 |

响应必须带 `asOf` 或 `lastUpdatedAt`，并明确统计范围。

## 9. Dash Admin API

建议统一 `/admin/v1` 或 `/v1/admin` 前缀，独立 Guard。

| Method | Path | 说明 |
|---|---|---|
| POST | `/admin/auth/login` | 管理员登录 |
| GET | `/admin/overview` | 平台概览 |
| GET | `/admin/users` | 用户列表 |
| GET | `/admin/workspaces` | Workspace 列表 |
| GET | `/admin/applications` | 平台应用列表 |
| GET | `/admin/content-stats` | 内容聚合统计（评分分布/市场/国家/趋势，不含正文与作者） |
| GET | `/admin/review-tasks` | 任务列表 |
| GET | `/admin/review-tasks/:id` | 任务详情 |
| POST | `/admin/review-tasks/:id/retry` | 重试任务 |
| GET | `/admin/sync-health` | 采集链路健康（连接/同步新鲜度/失败错误码，不含凭据） |
| GET | `/admin/notification-stats` | 通知投递统计（状态/渠道/错误码，不含接收地址与载荷） |
| POST | `/admin/notifications/:id/retry` | 重试通知 |
| GET | `/admin/system-health` | 系统健康 |
| GET | `/admin/audit-logs` | 管理审计 |

所有 Admin 写操作必须有权限校验和审计日志。

## 10. CloudWorker 内部调用

CloudWorker 不应暴露公开的无鉴权 HTTP 入口。

可选调用方式：
- 函数计算异步调用参数只传 `task_id`；
- 函数间调用使用平台 IAM/服务身份；
- 如果通过 HTTP 内部入口，使用签名和时间戳防重放；
- 不在触发参数中传递 Secret。

内部函数入口示意：

```ts
type ReviewWorkerEvent = {
  taskId: string;
  requestId?: string;
};

type NotificationWorkerEvent = {
  outboxId: string;
  requestId?: string;
};
```

## 11. API 版本与兼容

- `/v1` 作为首个稳定版本；
- DTO 与数据库实体分离；
- 对外公开 ID 不使用可枚举主键；
- 新增可选字段尽量保持向后兼容；
- 破坏性变更通过新版本或明确迁移；
- API Client 类型可由 OpenAPI 生成并供 Web、Dash、未来 Mobile 使用。
