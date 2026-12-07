# ReviewMonitor MVP 开发计划

> 最后核对：2026-12-07，对应提交 f1c97f2。清单只反映代码与自动化测试的现状；标注「后续版本」的条目不在 MVP 范围。

## 1. 开发策略

先验证平台接口，再实现端到端闭环。MVP 不追求一次性覆盖所有市场和高级分析功能。

推荐顺序：
1. 平台 API 可行性验证；
2. 数据模型和 API 基础；
3. CloudWorker 任务链路；
4. Web 评价使用闭环；
5. Dash 运营监控；
6. 稳定性、安全和开放注册。

## 2. 阶段 0：平台接口验证（1–2 天起，视平台反馈调整）

逐个平台确认：
- 是否有官方 API；
- 授权流程和所需角色；
- 可访问的评价字段；
- 是否能获取历史评价；
- 分页和增量参数；
- API 速率限制；
- 评价更新/开发者回复数据是否可读；
- 商业使用条款；
- 凭证生命周期和撤销方式；
- 火山引擎函数计算网络能否访问接口。

优先 Apple、Google、华为。小米、OPPO、vivo 先确认正式接口和商业授权，不将非官方抓取作为 MVP 依赖。

交付物：
- 每个平台 API 验证记录；
- 授权操作说明；
- 标准化字段映射；
- 错误码映射；
- 结论：可做 / 受限可做 / 暂不可做。

## 3. 阶段 1：基础平台与数据模型

任务：
- 初始化 Monorepo；
- 建立 NestJS API；
- 配置 TypeORM、MySQL migration；
- 实现 User、Workspace、WorkspaceMember；
- 注册、登录、刷新、退出；
- Workspace 权限 Guard；
- Applications、StoreConnections、StoreApps；
- 凭证加密服务；
- OpenAPI 文档；
- 基础审计日志。

验收：
- 用户注册后创建默认 Workspace；
- 不同用户无法访问彼此数据；
- 凭证加密保存且 API 不返回明文；
- Web 能完成应用和市场连接的基础管理。

## 4. 阶段 2：CloudWorker 与评价采集闭环

任务：
- 定义 Adapter 接口；
- 实现 Apple Adapter；
- 实现 Google Adapter；
- 根据验证结果实现 Huawei Adapter；
- 创建 store_sync_configs；
- 创建 review_tasks 和 attempts；
- 实现 Scheduler 函数；
- 实现 Review Worker 函数；
- 实现任务原子领取、租约、重试、恢复；
- 评价标准化和 upsert；
- 增量游标和重叠窗口；
- review_events；
- 同步状态与数据新鲜度。

验收：
- 定时器可以触发 Scheduler；
- 到期 StoreApp 生成任务；
- Worker 执行并持久化评价；
- 重复执行不产生重复评价；
- 评价更新可更新原记录；
- 任务超时后可恢复；
- 游标仅在完整成功后推进。

## 5. 阶段 3：通知与 Web 评价中心

任务：
- Notification Outbox；
- Telegram/Webhook 渠道；
- 通知规则；
- Notification Worker；
- 失败重试和去重；
- Web Overview；
- Reviews 列表和详情；
- 内部状态和备注；
- Applications 和 Stores 页面；
- 用户侧同步状态；
- 基础 Analytics。

验收：
- 新的一星/二星评价能触发通知；
- 重复采集不重复通知；
- 通知发送失败不会导致采集任务失败；
- 用户可筛选、查看、标记评价；
- 用户能看到最后同步时间和错误提示。

## 6. 阶段 4：Dash 与运营能力

任务：
- Dash Arco Design Pro 工程；
- 独立管理员认证；
- 平台 Overview；
- Users / Workspaces；
- Applications；
- Sync Tasks 列表与详情；
- Store Integrations；
- Notifications；
- System Health；
- Audit Logs；
- 手动重试任务和通知。

验收：
- 管理员可以排查任务失败；
- 能查看函数执行和任务状态；
- 手动重试有审计；
- 普通用户无法访问 Dash 管理接口。

## 7. 阶段 5：稳定性与开放注册

- 限流和安全检查；
- 凭证轮换与删除；
- 备份和恢复演练；
- 任务积压告警；
- 函数并发和数据库连接压测；
- 评价数据保留策略；
- 隐私政策、服务条款；
- 公开注册开关；
- 套餐和配额（可先手动配置）；
- 监控平台自身运行健康。

## 8. MVP 核心验收清单

### 账号与隔离
- [x] 注册、登录、退出和刷新；
- [x] 自动创建默认 Workspace；
- [x] Workspace 隔离（服务端 `WorkspaceGuard` + 成员关系校验强制，不信任客户端 `workspace_id`；跨租户集成测试后续版本补）；
- [x] 管理员权限独立（`admin_users` / `admin_sessions` / `AdminAuthGuard` + 审计日志）；
- [x] 工作区成员邀请、角色调整与移除（拥有者 / 管理员）；
- [x] 公开注册开关（`ALLOW_PUBLIC_REGISTRATION`，关闭后返回 403 `REGISTRATION_DISABLED`）；
- [x] 忘记密码路径：管理员在 Dash 重置并吊销会话（邮件自助重置不在 MVP）。

### 市场与采集
- [x] Apple 官方 API 适配器（App Store Connect，凭据校验 + 评价拉取 + 回复）；
- [x] Google 官方 API 适配器（Android Publisher，凭据校验 + 评价拉取 + 回复）；
- [x] 华为官方 API 适配器（评价拉取；开发者回复不在 MVP）；
- [x] 国内其他市场结论：小米 / OPPO / vivo 无可用官方开放接口，MVP 不支持，创建连接返回 `STORE_NOT_SUPPORTED`；
- [x] 增量同步（`last_synced_at` 重叠窗口）；
- [x] 分页处理（页大小 / 最大页数，超额创建续跑任务）；
- [x] 重叠窗口（`SYNC_OVERLAP_MINUTES`）；
- [x] 评价唯一键（`application_id + store_type + external_review_id`）；
- [x] 评价更新（`review.updated` 事件，仅近期评论通知）；
- [x] 游标安全推进（完整成功才推进，部分失败不推进）；
- [x] 官方评分与本地样本评分分开存储（`official_rating*`）。

### 任务可靠性
- [x] Scheduler 幂等（`FOR UPDATE OF c SKIP LOCKED` + 事务内推进 `next_sync_at`）；
- [x] Worker 原子领取（条件 UPDATE + `affectedRows === 1`）；
- [x] 租约过期恢复（`locked_until`，scheduler 回收）；
- [x] 临时错误退避重试（指数退避 + 抖动）；
- [x] 永久错误不无限重试（`auth.invalid` 等直接终止）；
- [x] 函数分发失败补偿（任务保持 pending，下一轮调度重试）；
- [x] 任务执行历史（`review_task_attempts`）。

### 通知
- [x] Outbox（`notification_outbox` + 去重键）；
- [x] 低星规则 + 规则匹配（应用 / 渠道 / 评分区间）；
- [x] 通知去重（`workspace_id + dedupe_key + channel_id` 唯一）；
- [x] 失败重试（指数退避，`notification_attempts`）；
- [x] 采集与通知相互独立（通知失败不回滚评价）；
- [x] Telegram / Webhook / 飞书渠道，新评论按批次聚合。

### Web 与 Dash
- [x] Web 评价列表、详情、筛选（应用 / 市场 / 国家 / 状态 / 关键词）；
- [x] 内部处理状态和备注；
- [x] 应用、商店配置与同步策略管理；
- [x] 同步状态和最后成功时间；
- [x] 评论回复（Apple / Google / mock）；
- [x] Dash 任务监控与手动重试（写审计日志）；
- [x] Dash 通知投递聚合监控；
- [x] Dash 管理操作审计日志；
- [x] Dash 只展示平台级聚合，不返回评价正文 / 凭据 / 通知载荷。

### 明确不在 MVP（后续版本）
- 邮件密码重置、邮箱验证与登录设备管理；
- 小米 / OPPO / vivo 接入（依赖官方接口开放）；
- 华为开发者回复；
- 邮件 / 企业微信 / Web Push 通知渠道；
- AI 情感分析、主题聚类、周报与回复建议；
- 套餐、配额、计费与用量统计；
- 备份恢复演练、负载压测、任务积压告警；
- Workspace 跨租户集成测试与 Web/Dash 前端自动化测试。

## 9. 主要风险

| 风险 | 应对 |
|---|---|
| 国内市场缺少稳定公开 API | 先验证官方渠道，不把逆向方案作为核心依赖 |
| Google API 数据不完整 | 清晰标注采集范围，不冒充总体评分 |
| 平台限流 | Adapter 级限流、并发控制、退避 |
| 函数超时 | 单任务单 StoreApp、分页续跑、时间预算 |
| MySQL 连接耗尽 | 小连接池、函数并发上限、连接释放 |
| 任务重复 | 原子领取、业务幂等、唯一约束 |
| 通知重复 | Outbox dedupe key |
| 评价数据敏感 | 最小化保存、权限控制、删除策略 |
| 产品早期成本 | 按需函数、MySQL 任务队列、不部署额外中间件 |

## 10. 交付原则

- 每个阶段必须有可运行的端到端结果；
- 不先实现复杂抽象，再寻找实际场景；
- 以官方 API 验证结果决定平台接入优先级；
- 关键业务逻辑写自动化测试；
- 数据库变更使用 migration；
- 所有异步任务具备日志、状态和幂等保障；
- 保持 Web、Dash、API、CloudWorker 独立构建与部署。
