# 实现边界说明（全栈开发工程师）

> 配套文档：[ADR-0001 架构决策](./ADR-0001-architecture.md)、[ADR-0002 v1.1 个性化架构评估](./ADR-0002-personalization-v1.1.md)、[ADR-0002 研究与文档管线](./ADR-0002-research-document-pipeline.md)。  
> 本文定义模块接口、契约、红线与待办，避免各自按不同设想开工。脚手架已实现的部分会明确标注；未实现部分给出接口与验收口径。  
> **v1.1（2026-12-25，`feat/v1.1-personalization-p0-mobile`，基于 `feat/v1.1-personalization-p0-core` `5322da7`）**：合并个性化 P0（人设 / 外观 / 快捷指令）与 P1 预留（记忆 / 自建智能体）契约、23 条验收映射与红线；**P0-1 ~ P0-6 已落地**（共享契约、移动端主题系统、提示词编排、服务端迁移 `0006`/`0007` 与 persona / quick-commands / config 接口、移动端个性化 Hub / 人设页 / 外观面板 / 快捷指令管理页与输入框浮层、启动页 / 我的 / 对话入口、账号级同步与 409 冲突提示、P1「逐步开放」占位、DV-15 3×4×3 可执行矩阵回归），P1 仅保留表 / flag / 接口占位 / 验收映射（默认关闭，不实现功能）。Phase 2 事实（Postgres / 认证 / 游客 / IAP / 研究文档 / 移动端页面）全部保留。

## 0. 一句话边界

**密钥只在本机，自有模型设备端直连；服务端只处理内置模型、会话、额度、分享与账号。**  
**v1.1 追加**：个性化是横切全局层，不得覆盖平台安全、智能体任务契约（引用 / 拒答 / 结构）与计费规则；外观只存设备本地；P1 功能必须受 feature flag 控制，关闭时 P0 与 v1.0 主线零影响。  
任何实现不得绕过「数据去向可见、不自动扣费、密钥不出本机、人设不越权、记忆可见可删」底线。

## 1. 模块归属与修改规则

| 路径 | 职责 | 你可以做什么 | 不要做什么 |
|------|------|--------------|------------|
| `packages/shared/src/models.ts` | 内置模型、服务商预设、模型配置类型、本地端点判断 | 新增字段需同步三端与测试 | 不放服务端密钥 / 上游模型名 |
| `packages/shared/src/byok.ts` | BYOK 校验、连接测试、直连流式客户端、SSE 解析 | 修复兼容性、补协议分支、补单测 | 不引入 Node 专属 API；不把 Key 放进日志 / 返回值 |
| `packages/shared/src/chat.ts` | 内置对话请求、SSE 事件、额度常量、错误码、消息 meta 白名单 | 只做向后兼容的增量字段 | 不破坏事件顺序与既有字段语义 |
| `packages/shared/src/share.ts` | 分享请求与快照白名单 | 新增字段必须显式加入白名单 | 不放任何模型配置 / Key / 人设 / 记忆 / 自建提示词 |
| `packages/shared/src/personalization.ts`（v1.1 新） | 人设 / 外观 / 快捷指令 / 记忆 / 自建智能体类型、Zod 校验、长度与数量限制、预置模板、人设标签 | 先冻结契约与单测，再让三端引用 | 不在页面里重复定义长度 / 枚举 / 预置数据 |
| `packages/shared/src/theme.ts`（v1.1 新） | 语义 token 类型、light/dark 调色板、4 主题色、3 档字号、`BRAND_COVER`、`resolveTheme` / 对比度 / 3×4×3 矩阵 | 提供纯函数与类型，供移动端 ThemeProvider 使用 | 不放 React Native 组件；组件不硬编码色值 |
| `packages/shared/src/prompt.ts`（v1.1 新） | `PromptAssembler`、块定义与优先级、`PROMPT_ASSEMBLY_VERSION`、BYOK 通用组装 | 服务端与 BYOK 共用；改提示词必须递增版本并补回归 | 不拼接不可信内容到安全块之前；不让个性化覆盖任务契约 |
| `packages/shared/src/agents.ts`（v1.1 新/重构） | 官方智能体目录（兼容导出）、`AgentRegistry` 类型、自建智能体 ID / 能力常量（tools/knowledge 恒 false） | 官方 ID 保留；自建 `ca_<uuid>` | 不给自建智能体加工具 / 知识库能力字段 |
| `packages/shared/src/config.ts`（v1.1 新） | feature flags、limits、promptVersion 响应 schema | flags 单一来源 | 不在客户端写死 P1 开关 |
| `apps/server/src/routes/*` | HTTP / SSE 入口 | 保持薄路由：解析 → 校验 → 调服务 | 不在路由里写业务状态机 |
| `apps/server/src/modules/*` | 额度、网关、Agent 运行时、分享；v1.1 增加个性化 / 提示词 / 注册表（P1） | 按接口替换为 Postgres / Redis / 真实管线 | 不接收 `apiKey`；不代理 BYOK；人设不得覆盖安全 / 任务契约 |
| `apps/server/src/modules/personalization/*`（v1.1 新） | 人设、快捷指令、设置、预置播种、并发限流锁、版本冲突 | 账号级资源统一 `user_id` 归属校验与 `version` | 不存外观；不存 Key；不绕过长度 / 数量限制 |
| `apps/mobile/src/theme/*`（v1.1 新） | ThemeProvider、token 注入、设备级持久化、状态栏、字号缩放、品牌封面样式 | 首帧前读取外观；启动页固定品牌封面 | 不写服务端；不因主题切换重置会话 / 模型 / 登录 |
| `apps/mobile/src/core/personalization.ts` / 页面（v1.1 已实现） | 个性化纯逻辑、本地缓存、游客模式、登录同步、409 冲突提示、P1「逐步开放」占位 | 账号级读缓存 + 写回服务端；外观仅本机 | 不复制 Key；不在本地建不可见记忆 |
| `apps/mobile/src/security/keyStore.ts` | Keychain / Keystore 封装 | 保持按 `modelId` 存取与删除 | 不改用 AsyncStorage / SQLite / 备份；不存外观 |
| `apps/mobile/src/providers/directClient.ts` | 设备端直连入口 | 注入 `expo/fetch`；请求前调用共享 `assemblePrompt` | 不把请求转发到 YAI 服务端；不跳过人设 / 安全约束 |
| `apps/web/app/s/[token]/page.tsx` | 只读分享页 | 只读展示、失效提示 | 不加输入框、编辑、登录、订阅 |
| `docs/*` | ADR 与边界 | 新决策追加 ADR | 不静默改边界 |

契约变更流程：改 `packages/shared` → 更新本文件与 ADR（如涉及决策）→ `pnpm check` 通过 → 再改调用方。

## 2. 接口契约

### 2.1 通用约定

- 基础路径：`/api/v1`；健康检查 `/healthz`。
- 请求 / 响应均为 JSON（SSE 除外）。
- 错误统一信封：

```json
{
  "error": {
    "code": "QUOTA_EXHAUSTED",
    "message": "内置额度不足，请切换自有模型或升级 Pro",
    "actions": ["use_own_model", "upgrade_pro"],
    "details": { "plan": "free", "remaining": 0, "estimate": { "min": 6, "max": 12 } }
  }
}
```

- 身份与会话（Phase 2 登录与会话已替换 `x-user-id` 占位）：受保护接口使用 `Authorization: Bearer <accessToken>`，令牌来自验证码登录；**不再接受 `x-user-id` 等客户端自报身份**（见 `apps/server/src/lib/user.ts`）。
  - `401 UNAUTHORIZED`：未登录、令牌缺失 / 格式错误 / 未知 / 过期 / 已登出 / 已轮换；
  - `403 FORBIDDEN`：已登录但无权操作该资源（如撤销他人分享）；
  - `400 AUTH_CODE_INVALID`：验证码错误、过期、已使用或尝试次数用尽；
  - `429 RATE_LIMITED`：验证码发送 / 校验触发防刷限流，响应附 `Retry-After` 头与 `error.details.retryAfterSeconds`。
  - 游客体验：`POST /api/v1/auth/guest` 领取游客令牌（`gst_` 前缀，256-bit 随机值，只存 SHA-256 摘要；不建 `users` 行）；`POST /api/v1/chat/stream` 可携带 `Authorization: Bearer <guestToken>`，仅 `general` 智能体、无附件、不可 `regenerateOf`，发送前原子扣减 1 次体验，不写会话 / 消息 / 额度账本、不扣额度（`usage.quotaCharged = 0`）。用完返回 `401 GUEST_CHAT_EXHAUSTED`（客户端据此引导登录）；非 `general` / 附件 / 重新生成返回 `401 UNAUTHORIZED`（`details.reason = login_required`），且不消耗体验次数。
  - v1.1 个性化错误码：`403 FEATURE_DISABLED`（P1 flag 关闭）、`422 LIMIT_EXCEEDED`（快捷指令 20 / 记忆 100 / 自建智能体 10）、`409 CONFLICT`（`version` 冲突并返回 `details.current` 服务端当前值）、`501 NOT_IMPLEMENTED`（首版 P1 预留接口在 flag 开启时仍不实现功能）；字段级校验继续使用 `400 INVALID_REQUEST`（`details.issues` 定位字段）。
  - 订阅 / IAP 错误：`400 SUBSCRIPTION_RECEIPT_INVALID`（收据无效 / 失效 / 商品为空 / 收据格式错误）、`400 SUBSCRIPTION_PRODUCT_MISMATCH`（非 Pro 商品或与请求 `productId` 不一致）、`409 SUBSCRIPTION_OWNERSHIP_CONFLICT`（同一商店交易已绑定其他账号）、`502 SUBSCRIPTION_PROVIDER_UNAVAILABLE`（商店网络 / 超时 / 408 / 429 / 5xx / Apple 21005 等，`actions: ["retry"]`）、`502 SUBSCRIPTION_PROVIDER_ERROR`（商店鉴权或响应异常，不重试）。错误响应与日志不包含收据 / `purchaseToken` 原文。

### 2.2 已实现接口

| 方法 | 路径 | 鉴权 | 请求 | 响应 | 说明 |
|------|------|------|------|------|------|
| GET | `/healthz` | 无 | — | `{ ok, name, version, modelMode, time }` | 存活 / 就绪检查 |
| GET | `/api/v1/models/builtin` | 无 | — | `{ models: BuiltinModel[] }` | 只暴露 YAI 极速 / 深度，不含上游厂商与模型名 |
| GET | `/api/v1/agents` | 无 | — | `{ agents, p1Agents }` | P0 三个 + P1 写作（仅展示禁用态） |
| POST | `/api/v1/auth/code` | 无 | `AuthCodeRequest`（strict：`channel`, `target`） | `AuthCodeResponse`（`ok, expiresInSeconds, resendAfterSeconds, devCode?`）；400 / 429 | 发放 6 位验证码；同一身份只保留最新一条有效 |
| POST | `/api/v1/auth/verify` | 无 | `AuthVerifyRequest`（strict：`channel`, `target`, `code`） | `AuthSessionResponse`（`token, tokenType, expiresAt, refreshToken, refreshExpiresAt, user`）；400 / 429 | 校验验证码并创建 / 复用用户、签发会话 |
| POST | `/api/v1/auth/refresh` | 无（凭 refresh token） | `AuthRefreshRequest`（strict：`refreshToken`） | `AuthSessionResponse`；401 | 轮换 access + refresh 令牌，旧令牌立即失效 |
| POST | `/api/v1/auth/logout` | Bearer | — | 204；401 | 撤销当前会话，access 与 refresh 同时失效 |
| POST | `/api/v1/auth/guest` | 无 | —（空体 / `{}`） | `GuestSessionResponse`（`guestToken, tokenType:"Guest", expiresAt, remainingChats:1`）；429 | 发放游客体验令牌（1 次内置通用对话）；按 IP 每小时限流（`GUEST_MAX_PER_IP_PER_HOUR`），不建账号资产 |
| GET | `/api/v1/quota` | Bearer | — | `QuotaSummary` | `total / used / remaining / state(ok\|low\|exhausted)`；读取前同步到期订阅权益（Pro 到期自动降级 Free） |
| GET | `/api/v1/quota/ledger` | Bearer | `?limit=1..100&cursor=`（默认 50；`cursor` 为上一页 `nextCursor`，query strict） | `QuotaLedgerResponse`（`entries: [{ id, delta, reason, refId, meta, periodStart, createdAt }]`, `nextCursor: string \| null`）；400 / 401 | 额度流水：预估 / 实扣 / 停止 / 失败 / 套餐调整 / 退回，按时间倒序；游标向更早分页 |
| POST | `/api/v1/chat/stream` | Bearer（登录令牌或游客令牌） | `BuiltinChatRequest`（strict） | `text/event-stream`；发送前错误返回 JSON 401/402/400 | 内置模型专用；**请求体含 `apiKey` 等额外字段直接 400**；登录用户校验额度并落库会话 / 消息 / 流水；游客仅 `general` 且 1 次、0 扣费、不落库 |
| POST | `/api/v1/shares` | Bearer | `CreateShareRequest`（strict 白名单；`hideAttachments?: boolean`） | 201 `{ token, url, createdAt }`；401 | 快照不含 Key；token 256-bit；归属当前登录用户；`hideAttachments: true` 时服务端过滤文档附件来源（`attachmentId / page / paragraph / quote`）并在快照写 `hideAttachments: true` |
| GET | `/api/v1/shares` | Bearer | — | `ShareListResponse`（`shares: [{ token, url, title, status(active\|revoked\|expired), createdAt, revokedAt, expiresAt }]`）；401 | 我创建的分享列表（管理 / 撤销），仅返回本人记录 |
| GET | `/api/v1/shares/:token` | 无（公开只读） | — | `ShareSnapshot`（含可选 `hideAttachments`）；404 / 410 | 410 = 已撤销 / 失效 |
| DELETE | `/api/v1/shares/:token` | Bearer + 归属 | — | 204；401 / 403 / 404 | 仅创建者可撤销；非本人 403；不存在 404；重复撤销幂等 |
| POST | `/api/v1/uploads/presign` | Bearer | `UploadPresignRequest`（strict：`name, mime, sizeBytes, sessionId?`） | `UploadPresignResponse`；400 / 413 / 415 | 校验 PDF / Word（.doc、.docx）/ TXT 与 ≤20MB 后创建附件（`indexing`），返回限时预签名 PUT URL |
| PUT | `/api/v1/uploads/:id/content?expires=&signature=` | 预签名签名（HMAC，默认 15 分钟） | 原始文件字节（`content-type` 与预签名一致） | `{ ok, attachmentId, sizeBytes }`；400 / 403 / 413 | 直传内容；大小 / 类型需与预签名一致；签名无效或过期 403 |
| POST | `/api/v1/uploads/:id/complete` | Bearer + 归属 | — | `UploadCompleteResponse`（`document.status=ready`）；409 / 422 | 解析 → 分页 / 段落分块 → embedding → 写入 `document_chunks`；失败置 `failed` 并记录原因（422 `INDEXING_FAILED`，可重试） |
| GET | `/api/v1/documents`、`/api/v1/documents/:id` | Bearer + 归属 | `?sessionId=`（列表可选） | `DocumentListResponse` / `DocumentDetailResponse` | 文档助手文件范围与真实分块（不含 embedding）；非本人 404 |
| POST | `/api/v1/artifacts/:id/export?format=md\|pdf` | Bearer + 归属 | — | 文件字节（`text/markdown` / `application/pdf`）；400 / 401 / 403 / 404 / 409 | 产物完成后才可导出；MD 与 PDF 同源；非本人 403；无内容 409 |
| GET | `/api/v1/sessions` | Bearer | `?agentId=&limit=1..100&cursor=`（query strict） | `SessionListResponse`（`sessions, nextCursor`）；400 / 401 | 当前用户会话列表（按更新时间倒序，可按智能体过滤，游标向更早分页） |
| POST | `/api/v1/sessions` | Bearer | `CreateSessionRequest`（strict：`id?, agentId, title?`） | 201 `SessionResponse`；400 / 401 / 404 | 幂等创建 / 复用会话；同 `id` 属其他用户返回 404；智能体不一致 400 |
| GET / PATCH / DELETE | `/api/v1/sessions/:id` | Bearer + 归属 | PATCH：`UpdateSessionRequest`（strict：`title`） | `SessionResponse` / 204；400 / 401 / 404 | 仅本人会话；非本人 / 不存在统一 404；删除级联消息与产物 |
| GET | `/api/v1/sessions/:id/messages` | Bearer + 归属 | `?limit=1..200&cursor=`（query strict） | `SessionMessagesResponse`（`session, messages, nextCursor`）；400 / 401 / 404 | 拉取会话消息（含模型标注、步骤、来源、产物引用、用量、结束原因）；仅本人；返回时间正序，游标向更早分页 |
| POST | `/api/v1/subscriptions/verify` | Bearer | `SubscriptionVerifyRequest`（strict；Apple：`{ provider:"apple", receipt, productId? }`，Google：`{ provider:"google", purchaseToken, productId? }`） | `SubscriptionVerifyResponse`（`subscription, entitlement, quota`）；400 / 401 / 409 / 502 | 校验收据 / purchaseToken → 幂等写入订阅 → 更新 `users.plan`、`quota_accounts.plan/total` 并记 `adjust` 流水；同收据重复校验不重复加额度 |
| POST | `/api/v1/subscriptions/restore` | Bearer | `SubscriptionRestoreRequest`（strict；Apple：`{ provider:"apple", receipt }`，Google：`{ provider:"google", purchaseTokens:[...] }`） | `SubscriptionRestoreResponse`（`restored, subscriptions, entitlement, quota`）；400 / 401 / 409 / 502 | 恢复购买：校验全部历史购买并幂等回写；任一交易已绑定其他账号整体 409（先预检不部分写入）；无有效订阅返回 `entitlement.active=false` |
| GET | `/api/v1/subscriptions` | Bearer | — | `SubscriptionStatusResponse`（`entitlement, subscriptions, quota`） | 当前订阅权益与历史订阅记录；读取前处理到期降级 |

> **数据层现状（Phase 2 第 1 步已完成 Postgres 部分，2026-12-25）**：额度、额度账本、分享、会话、消息、产物、附件、文档块、用户与订阅均已落 Postgres（建表脚本 `apps/server/migrations/0001_init.sql`，仓储接口 `apps/server/src/db/repositories/types.ts`，实现 `apps/server/src/db/repositories/postgres/*`）。
> - 服务端启动时未注入仓储则按 `DATABASE_URL` 创建连接池；缺少 `DATABASE_URL` 会直接报错。迁移命令：`pnpm db:migrate`。
> - 会话与消息：`POST /api/v1/chat/stream` 在发送前校验额度后写入会话 / 用户消息（`regenerateOf` 不重复插入用户消息），完成后写入 assistant 消息（含模型标注、步骤、来源、产物引用、用量、结束原因）；用户来自已校验的登录会话。
> - 额度账本：`quota_ledger.delta` 表示「已用点数 used」的增量；`estimate`（发送前预估，delta 0）、`charge`（完成实扣）、`stop`（停止按已产生内容扣）、`failure`（失败 0 扣）、`adjust`（套餐调整）均可审计；实扣在事务内加行锁并封顶剩余额度，绝不出现负数。
> - 分享：`shares` 记录 `user_id`（登录用户）、`snapshot_json` 白名单快照、`revoked_at`、`expires_at`；创建 / 撤销需登录并校验归属；撤销或过期返回 410；`hideAttachments` 只写入 `snapshot_json` 白名单，无需新增列。
> - 分页（2026-12-25 补齐）：会话、消息、额度流水使用不透明游标（`base64url(JSON)`，服务端校验字段 / 日期 / UUID）做 keyset 分页；响应新增 `nextCursor`，为 `null` 表示到末尾；既有 `limit` 调用行为兼容。迁移 `apps/server/migrations/0005_pagination_indexes.sql` 新增对应排序索引。
> - 依赖：PostgreSQL 16+ 与 `pgvector` 扩展（`document_chunks.embedding`）。Redis 限流 / 任务队列与 S3 对象存储驱动仍待后续接入（会话 / 消息 / 分享列表 / 订阅 / 游客仓储已落 Postgres，见 2.3）。

> **认证与会话（Phase 2 第 2 项部分完成，2026-12-25）**：建表脚本 `apps/server/migrations/0002_auth.sql`，契约 `packages/shared/src/auth.ts`，服务 `apps/server/src/modules/auth/auth.service.ts`，路由 `apps/server/src/routes/auth.ts`。
> - 验证码：6 位数字，默认 5 分钟有效（`AUTH_CODE_TTL_SECONDS`）；只存 HMAC-SHA256 摘要（密钥 `AUTH_CODE_SECRET`），不落明文；手机号去首尾空白、邮箱统一小写；同一身份重新发送时旧码作废；校验成功后消费，已消费 / 过期不可复用。
> - 会话令牌：access token（256-bit 随机，默认 2 小时）与 refresh token（256-bit 随机，默认 30 天）只存 SHA-256 摘要；`refresh` 同时轮换两枚令牌（旧 access / refresh 立即失效）；`logout` 写 `revoked_at`，两枚令牌同时失效。
> - 用户：首次验证按 phone / email 幂等创建（`usr_<uuid>`，写入 `users.phone/email`），重复登录复用同一用户；手机号与邮箱账号合并仍按 ADR 为 TBD。
> - 防刷 / 限流（进程内滑动窗口最小实现）：发送冷却 60s、每身份 5 次/小时、每 IP 20 次/小时；单条验证码最多 5 次错误尝试（用尽作废）；校验每 IP 20 次/15 分钟。触发时返回 429 + `Retry-After`。
> - 验证码发送通道：当前未接入短信 / 邮件供应商，默认 noop；非生产环境在 `/auth/code` 响应返回 `devCode` 便于联调，生产环境不返回 `devCode` 且启动时要求显式设置 `AUTH_CODE_SECRET`。
> - 已知取舍 / 遗留：限流与冷却为单实例内存计数（重启清零，多实例需换 Redis）；IP 取 Fastify `request.ip`（未信任 `X-Forwarded-For`，生产在反向代理后需配置代理信任）；过期验证码 / 会话暂无后台清理任务（游客会话过期同样无后台清理，仅读取时校验）；未登录访问受保护接口统一 401（游客仅能通过 `/auth/guest` 领取令牌访问 1 次内置通用对话）。

### 2.3 账号能力（Phase 2 第 5 项已实现，2026-12-25）

实现位置：
- 共享契约：`packages/shared/src/subscriptions.ts`（IAP 请求 / 响应 / `mock_iap:` 模拟收据编码）、`packages/shared/src/account.ts`（游客、额度流水、会话云同步）、`packages/shared/src/share.ts`（分享列表）、`packages/shared/src/chat.ts`（新增错误码与 `QuotaLedgerReason`）。
- 迁移：`apps/server/migrations/0004_iap_account.sql`（新增 `guest_sessions`；`subscriptions` 沿用 `0001_init.sql` 的 `user_id / plan / provider / original_transaction_id / expires_at / status`，收据与 `purchaseToken` 永不落库）。
- 服务：`apps/server/src/modules/subscriptions/*`（`SubscriptionService` + 可插拔 `IapVerifier`）、`apps/server/src/modules/guest/guest.service.ts`、`apps/server/src/modules/conversations/conversation.service.ts`（会话归属与同步）、`apps/server/src/modules/shares/share.service.ts`（我的分享列表）。
- 路由：`routes/subscriptions.ts`、`routes/sessions.ts`、`routes/auth.ts`（`/auth/guest`）、`routes/catalog.ts`（额度流水 + 权益同步）、`routes/chat.ts`（游客通道）、`routes/shares.ts`（`GET /shares`）。
- 移动端：`ServerClient` 支持游客会话 / 游客对话 / 订阅校验 / 恢复购买 / 订阅状态 / 额度流水 / 会话列表与消息拉取（创建 / 修改 / 删除）/ 分享列表 / 创建 / 撤销，全部使用 `@yai/shared` 契约与 strict 入参校验；`services/iapService.ts` 为可插拔 IAP 客户端（默认 mock 生成 `mock_iap:` 凭据，`EXPO_PUBLIC_IAP_MODE=live` 预留真实商店 SDK 入口并显式报错）；升级浮层与「我的」页接入模拟购买、恢复购买与 Pro 有效期展示；游客首次内置通用对话可直发，用完触发登录并自动继续；账号页补齐跨设备历史拉取与合并（`core/sync.ts`，登录 / 启动 / 打开会话浮层自动同步 + 手动同步，加载 / 空 / 错误态）、额度流水页（`LedgerScreen`）、分享创建（会话浮层白名单构造）与我的分享管理页（`SharesScreen`，复制 / 打开 / 撤销，加载 / 空 / 错误态）。本轮移动端细节：跨设备同步按 `nextCursor` 对会话翻页并记录每会话消息游标，对话页顶部按需加载更早 200 条消息（`ChatScreen`）；额度流水页 `LedgerScreen` 支持「加载更多流水」游标分页；`shares.ts` 新增单条消息白名单构造 `buildShareRequestForMessage` 与 `hideAttachments` 过滤；新增分享浮层 `ShareSheet`（整段对话 / 单条消息 + 隐藏附件与文档引用开关），消息操作新增「分享此消息」；`serverClient.ts` 兼容 `getQuotaLedger(number)` 旧调用并支持 `limit + cursor` 查询。

IAP 行为约定：
- **可插拔 provider**（`IAP_MODE=mock|live`，默认 `mock`，mock 零外部依赖）：
  - `apple`：App Store `verifyReceipt` 协议（`receipt-data` + 共享密钥 + `exclude-old-transactions`；21007 沙箱回退、bundle id 可选校验、解析 `latest_receipt_info` 取最新到期交易、`cancellation_date_ms` 视为 revoked、21006 视为 expired；21003/21004/21010 无效、21005/211xx 暂时不可用）。
  - `google`：Android Publisher `purchases.subscriptionsv2`（`Authorization: Bearer` + 包名 + `purchaseToken`；`SUBSCRIPTION_STATE_ACTIVE / CANCELED / IN_GRACE_PERIOD` 到期前有效、`PENDING` 不算有效、`EXPIRED / ON_HOLD / PAUSED` 失效；`linkedPurchaseToken` 作为稳定原始交易标识，`latestOrderId` 作为交易号）。
  - `mock`：接受 `mock_iap:<encodeURIComponent(JSON)>` 格式收据 / `purchaseToken`，支持单笔 / 多笔 `purchases`、`expiresAt` 或 `expiresInSeconds`、`active|expired|revoked|pending`；与真实 provider 共享同一套校验、错误映射与幂等逻辑。
- **幂等与归属**：按 `(provider, original_transaction_id)` 幂等 upsert；同一交易换绑其他账号返回 409；重复校验同一收据、重复恢复购买不重复加额度、不重复写 `adjust` 流水；乱序旧快照不回退已记录更晚的到期时间（revoked 仍即时生效）。
- **Pro 权益与额度**：存在未过期 `active` 订阅即 Pro；仅在套餐实际变化时调用 `QuotaService.setPlan`（更新 `users.plan`、`quota_accounts.plan/total` 为 `QUOTA_PRO_MONTHLY`，保留当月 `used`，写 `adjust` 流水）；到期 / 撤销后在 `GET /quota`、`/subscriptions*`、`POST /chat/stream` 发送前自动降级 Free（保留当月 `used`，总额度回到 `QUOTA_FREE_MONTHLY`）；无后台定时任务，属懒同步。
- **商品配置**：`IAP_PRODUCT_IDS` 默认 `yai.pro.monthly,yai.pro.yearly`；客户端请求 `productId` 时必须与商店返回商品一致，否则 400 `SUBSCRIPTION_PRODUCT_MISMATCH`。
- **安全**：请求体 strict（含 `apiKey` 直接 400）；收据 / `purchaseToken` / 共享密钥 / Google access token 不写日志、不进错误详情与响应。
- **游客限制**：`guest_sessions` 只存令牌摘要与剩余次数；原子 `UPDATE ... WHERE remaining_chats > 0 AND expires_at > now`，并发请求不会超用；不创建 `users` / `sessions` / `messages` / 额度账本；`POST /auth/guest` 按 IP 每小时限流（默认 20）。
- **已知边界 / 待真实环境验证**：
  - 真实 Apple / Google 商店凭据、沙箱账号、应用商店内购商品与账号绑定未提供：仅用本地 mock 与本地 HTTP 替身验证协议、超时、错误映射、幂等与恢复购买；**真实商店链路（含 Apple 收据格式 / 沙箱 21007 回退、Google OAuth2 / Play 沙箱测试购买、退款 / 撤销推送）待凭据到位后联调**。
  - Apple 当前使用 `verifyReceipt`（Apple 维护期）；正式上线前建议迁移 App Store Server API + JWS 签名校验；Google 当前使用环境变量注入 access token（生产建议接入服务账号自动刷新，未实现实时开发者通知 / 退款 webhook，退款与撤销在下次校验 / 恢复时生效）。
  - 移动端未打包真实 IAP SDK（如 `expo-iap`）且无真机 / 商店测试环境；当前默认 `EXPO_PUBLIC_IAP_MODE=mock` 走本地模拟购买与恢复购买（凭据存 Keychain / Keystore 的模拟购买记录），真实购买按钮入口在 live 模式显式提示需真机与 SDK 配置；**真机购买、收据获取、恢复购买与商店结算待真机 / 商店沙箱验证**。
  - 游客 1 次限制按游客令牌 + 每 IP 发放限流实现（非设备指纹 / 强实名）；重新领取新令牌受 IP 限流约束，多实例限流仍需 Redis。

### 2.3.1 接口清单

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/v1/auth/guest` | 领取游客体验令牌（1 次内置通用对话） |
| GET/POST/PATCH/DELETE | `/api/v1/sessions`、`/sessions/:id`、`/sessions/:id/messages` | 会话云同步；每智能体独立会话；消息含模型标签、步骤、来源、产物、用量 |
| GET | `/api/v1/shares` | 我创建的分享列表（管理 / 撤销） |
| POST | `/api/v1/subscriptions/verify`、`/restore`；GET `/api/v1/subscriptions` | IAP 收据校验、恢复购买、Pro 权益与额度更新 |
| GET | `/api/v1/quota/ledger` | 额度流水（预估 / 实扣 / 停止 / 失败 / 调整 / 退回） |

### 2.4 SSE 事件协议（`POST /api/v1/chat/stream`）

每帧格式：`event: <type>\ndata: <JSON>\n\n`。契约定义见 `packages/shared/src/chat.ts`，服务端写入见 `apps/server/src/lib/sse.ts`。

**顺序约定**：`message.started` →（`step` / `delta` / `sources` / `artifact`）* → `usage` → `done`；出错时在 `usage` 前发 `error`，`usage.quotaCharged = 0`。

| 事件 | 关键字段 | 说明 |
|------|----------|------|
| `message.started` | `messageId, sessionId, agentId, modelId, createdAt, meta?` | 首帧；客户端据此创建占位消息；v1.1 新增可选 `meta: { personaLabel?, memoryCount?, customAgentId?, promptVersion? }`（旧服务端缺省为空） |
| `step` | `step: { id, title, status: running\|done\|failed, detail? }` | 任务步骤对用户可见；停止时当前步骤标 `failed / 已停止` |
| `delta` | `text` | 增量文本；客户端必须累加并保留已收内容 |
| `sources` | `sources: Source[]` | 研究：标题 / 域名 / 关键信息 / URL；文档：`page` + `quote` |
| `artifact` | `artifact: { id, title, format: md\|pdf, fileName, meta?, content?, downloadUrl? }` | 完成后才可导出 |
| `usage` | `usage: { modelId, modelName, source, quotaCharged, quotaRemaining?, estimate?, inputTokens?, outputTokens? }` | `quotaCharged` 是**实扣**（已封顶为余额） |
| `done` | `messageId, finishReason: stop\|stopped\|refused\|error` | 终帧 |
| `error` | `code, message, retryable, actions?` | `actions` 取值：`retry / edit_config / switch_builtin / use_own_model / upgrade_pro / confirm_estimate / add_files` |

**发送前阻断（JSON，非 SSE）**：

| HTTP | code | 触发 | 客户端动作 |
|------|------|------|------------|
| 402 | `QUOTA_EXHAUSTED` | 余额 < 预估下限 | 打开额度不足浮层：使用自有模型 / 升级 Pro |
| 402 | `QUOTA_CONFIRM_REQUIRED` | 余额 < 预估上限且未确认 | 展示预估范围与余额，用户确认后带 `confirmEstimate: true` 重发 |
| 400 | `INVALID_REQUEST` | 字段校验失败 / 含 `apiKey` 等额外字段 | 修正请求；不得重试发送密钥 |
| 502 | `UPSTREAM_ERROR` | 上游模型不可用（流开始前以 SSE `error` 事件表达） | 重试 / 切换自有模型；不自动扣费 |

**停止与失败语义**：

- 客户端停止 = abort HTTP 请求；服务端监听连接关闭并中止运行时，已生成内容由客户端保留，标注「已停止生成」；服务端按已产生内容实扣（Mock 至少产生过 delta 扣 1 点；上游按已用 token 结算，无 usage 时按 1 点）。
- 失败不扣额度；不自动回退内置；不自动切换模型。

### 2.4.1 内置模型上游网关（服务端）

实现见 `apps/server/src/modules/models/upstream-gateway.ts`，由 `createGateway` 按 `YAI_MODEL_MODE` 选择；`mock` 模式保持零外部依赖、不调用上游。

配置（`apps/server/src/env.ts`）：

| 变量 | 默认 | 说明 |
|------|------|------|
| `YAI_MODEL_MODE` | `mock` | `upstream` 时启用真实上游；以下 `YAI_CLOUD_*` 任一缺失 / 空白启动失败 |
| `YAI_CLOUD_BASE_URL` | — | OpenAI 兼容网关根地址（不含 `/chat/completions`）；非本地必须 `https://`，生产环境一律 `https://`，禁止 URL 内嵌凭证；非生产本地 mock 可用 `http://127.0.0.1` / `http://localhost` |
| `YAI_CLOUD_API_KEY` | — | 仅服务端持有，只进入 `Authorization: Bearer`，不落日志 / 错误信息 / SSE 响应 |
| `YAI_CLOUD_MODEL_FAST` / `YAI_CLOUD_MODEL_DEEP` | — | 映射 `builtin-fast` / `builtin-deep`，对客户端永不暴露上游模型名 |
| `YAI_UPSTREAM_TIMEOUT_MS` | `15000` | 建立连接并拿到响应头的超时（毫秒） |
| `YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS` | `60000` | 流式阶段相邻网络分块（含注释心跳）最大间隔（毫秒） |
| `YAI_UPSTREAM_MAX_RETRIES` | `2` | 首个 delta 输出前最大自动重试次数（0–5） |
| `YAI_UPSTREAM_RETRY_BASE_DELAY_MS` / `YAI_UPSTREAM_RETRY_MAX_DELAY_MS` | `300` / `5000` | 指数退避基数与单次等待上限；`Retry-After` 同样受上限约束 |

协议与行为：

- **请求**：`POST {baseUrl}/chat/completions`，`Authorization: Bearer`、`Accept: text/event-stream`、`redirect: 'error'`，请求体 `{ model, messages, stream: true, stream_options: { include_usage: true } }`。
- **流式解析**：复用 `consumeSseStream` 解析 OpenAI 兼容 SSE：`delta.content` 支持字符串与内容片段数组；`usage` 兼容 `prompt_tokens/completion_tokens` 与 `input_tokens/output_tokens`；忽略无法解析的分块；流内 `error` 对象、非 SSE（`application/json`）响应与空 / 无法解析流均按 `UPSTREAM_ERROR` 处理。
- **错误映射**：上游失败统一映射 502 `UPSTREAM_ERROR`（流开始前以 SSE `error` 事件表达）；网络错误 / 首包或流空闲超时 / 408 / 429 / 5xx 的 `retryable = true`，400 / 401 / 403 / 404 / 422 / 非流式与无法解析响应为 `false`；不记录也不返回上游响应体；错误事件动作 `retry` / `use_own_model`；失败 0 扣。
- **超时与重试**：仅对首包前网络错误 / 响应头超时 / 408 / 429 / 5xx，以及**尚未输出任何 delta** 时的流中断做指数退避重试，遵守 `Retry-After`（上限 `YAI_UPSTREAM_RETRY_MAX_DELAY_MS`）；一旦向客户端输出过 delta 不再自动重试，避免重复内容；客户端 abort 立即中止且不重试。
- **额度**：有 usage 时 `max(1, ceil((inputTokens + outputTokens) / 1000 × 档位费率))`；无 usage 时按 1 点结算；客户端停止沿用 2.4 停止语义（已输出 delta 按 1 点，无输出 0 扣）。
- **范围**：`general` 已接入；`research` / `document` 已接入真实检索 / 文档管线（见 2.4.2），`upstream` 模式下由内置模型执行并做引用校验，真实 `YAI_CLOUD_*` 凭据联调待环境提供。
- 重新生成不重复插入用户消息（请求携带 `regenerateOf`，客户端复用原用户消息）。

### 2.4.2 研究与文档真实管线（Phase 2 第 3 项，2026-12-25）

实现见 `apps/server/src/modules/research/*`、`apps/server/src/modules/documents/*`、`apps/server/src/modules/artifacts/*`、`apps/server/src/storage/*`，决策记录见 [ADR-0002](./ADR-0002-research-document-pipeline.md)。

- **可插拔外部依赖（默认 mock，零外部依赖可跑）**：`YAI_SEARCH_MODE=mock|tavily|searxng`（抓取对应 `mock` 语料 / `http` 安全抓取）；`YAI_EMBEDDING_MODE=mock|openai-compatible`（本地确定性哈希向量 / `POST {base}/embeddings`，维度默认 384，须与已存分块一致）。真实搜索 / embedding 凭据未到位时，协议与链路用本地 HTTP 替身验证；真实厂商兼容性待凭据到位后验证。
- **研究助手**：步骤 `plan → search → verify → write` 可见。拆解问题生成查询 → 搜索 → 来源校验（仅 http(s)、拒绝内嵌凭证与私有 / 本机地址；HTTP 抓取 DNS 校验 + 手动重定向逐跳校验 + 超时 / 大小 / 跳数上限）→ 按句清洗中英文提示注入片段 → 有效来源 ≥5（默认 5–8）→ 交叉核对 → 生成报告。`Source[]` 含标题 / 域名 / 关键信息 / 真实 URL；正文 `[n]` 引用必须落在真实来源范围，越界编号移除，正文无有效引用时补证据摘录，权威来源列表由服务端重建。来源不足返回 `INSUFFICIENT_SOURCES`、检索失败返回 `SEARCH_FAILED`：明确报错、不产出报告 / 产物、0 扣费、不声称「已核实」。产物 `artifacts.content` + 对象存储落库，可导出 MD / PDF（PDF 与 Markdown 同源，中文字体自动探测 / `YAI_PDF_FONT_PATH`）；停止时清理未完成产物。
- **文档助手**：上传 presign（strict 参数；格式 PDF / Word / TXT 与 ≤20MB 在提问前拦截）→ 预签名直传 → `complete` 解析（PDF 逐页真实页码；DOCX 按段落；DOC 正文段落；TXT 段落）→ 分块 800 / 重叠 100（不跨页 / 段落，`ordinal` 保留顺序）→ embedding → `document_chunks`（pgvector 余弦距离，`top_k=5`，距离上限 `0=auto`：mock 0.92 / 外部 0.45）→ 回答与 `sources` 只来自真实命中分块（`Source.id` 为分块 ID，PDF 带真实 `page`，其余真实 `paragraph`，`quote` 为分块原文精确子串，`attachmentId` 用于定位原文；清洗注入片段）。无命中明确拒答（`finishReason=refused`、无 `sources`、仍记录消耗：mock 4 点 / upstream 1 点）；文件范围 = 请求 `attachmentIds`（校验归属，否则 404）或「当前会话附件 + 已加载的未绑定会话附件」；无文件引导添加；索引失败置 `failed` 并记录原因（`DOCUMENT_NOT_READY`，可重试 `complete` 或换文件）。
- **上游模式**：研究 / 文档任务由内置模型执行（`YAI_MODEL_MODE=upstream`）；模型输出先缓冲并清理越界引用 / 补齐无引用回答，再流式回放，保证引用可追溯。真实 `YAI_CLOUD_*` 凭据下的研究 / 文档生成质量仍待联调（当前用注入 `ModelGateway` 验证运行时分支）。
- **已知边界**：对象存储仅本地磁盘驱动（S3 驱动待接入）；`document_chunks.embedding` 维度未固定前未建 ivfflat / hnsw 索引；扫描件 PDF 不做 OCR；`.doc` 仅正文抽取；预签名上传 URL 签名复用 `AUTH_CODE_SECRET`。

### 2.5 客户端 BYOK 接口（`@yai/shared`）

```ts
validateModelConfig(config): ByokFieldError[]
  // field: name | baseUrl | apiKey | model；错误定位到字段并给出修正方向

testByokConnection(config, { fetchImpl, timeoutMs = 10_000, signal }): Promise<ByokTestResult>
  // { ok, latencyMs?, modelAvailable?, code?, message, status?, fieldErrors? }

streamByokChat(config, messages, { fetchImpl, onDelta, signal, maxTokens?, temperature? }): Promise<ByokStreamResult>
  // { text, finishReason?, usage?: { inputTokens?, outputTokens? } }
```

移动端只通过 `apps/mobile/src/providers/directClient.ts` 调用，传入 `expo/fetch`。

**配置表单状态机（AC-B01 ~ B03）**：

```
idle ──(选择服务商，预填 Base URL / 模型名 / 名称)──► draft
draft ──(编辑任一字段)──► 清除上次测试结果
draft ──(测试连接)──► testing ──► success | error（字段级 / 可行动原因）
testing 中重复点击：忽略，不重复请求
仅 success 时「保存并使用」可用；保存后写入模型列表、设为当前、回到对话页
测试超时（10s）不算成功；保存失败保留草稿可重试
```

**保存与删除（设备端）**：

- 模型元数据（`id, providerId, name, baseUrl, model, source`）存设备本地（AsyncStorage / SQLite 均可）；`apiKey` 只存 `expo-secure-store`，key 名为 `yai.byok.key.<modelId>`（已封装在 `apps/mobile/src/security/keyStore.ts`）。
- 删除模型：二次确认 → 删除元数据 + 调用 `deleteModelKey(modelId)`；若删除的是当前模型，回退 `builtin-fast`、保留上下文并插入系统提示；取消无副作用。
- 导出配置只包含元数据，永不包含 `apiKey`；不提供查看已保存明文 Key 的入口。

### 2.6 v1.1 个性化接口契约（P0 已实现；P1 预留）

共享契约见 `packages/shared/src/{personalization,theme,prompt,agents,config}.ts`；迁移 `0006_v1_1_p0_personalization.sql`（P0 表 + `messages.meta`）、`0007_v1_1_p1_personalization.sql`（P1 预留表）。

**P0 接口（登录用户；游客只走本机，不调这些接口）**

| 方法 | 路径 | 请求 → 响应 | 校验 / 异常 |
|------|------|-------------|-------------|
| GET | `/api/v1/config` | → `{ flags: { memory, customAgents }, limits, promptVersion }` | 公开只读；P1 flag 默认 `false`，由 `FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS` 覆盖 |
| GET | `/api/v1/personalization/persona` | → `{ persona: Persona }` | 未设置按需 UPSERT 默认空值（version 1） |
| PUT | `/api/v1/personalization/persona` | `{ role, style, instructions, baseVersion? }` → `{ persona }` | strict；角色 ≤40 / 指令 ≤500 / 风格 5 枚举；400 字段级；`baseVersion` 不匹配 409 `CONFLICT` 并附 `details.current`；失败不半保存 |
| GET | `/api/v1/personalization/quick-commands` | → `{ items, limit: 20 }` | 首次调用事务内播种 4 条预置并置 `templates_seeded=true`（幂等，删除不复活）；只返回未删除项，按 `sortOrder` 排序 |
| POST | `/api/v1/personalization/quick-commands` | `{ title, content, scope }` → 201 `{ item }` | 标题 1–20 / 内容 1–500 / scope 枚举；空 / 超长 400；有效条数 ≥20 返回 422 `LIMIT_EXCEEDED`（事务内 `SELECT ... FOR UPDATE` 锁 settings 行）；标题重复只提示不阻止 |
| PATCH | `/api/v1/personalization/quick-commands/:id` | `{ title?, content?, scope?, baseVersion? }` → `{ item }` | 至少改一个字段；归属校验（他人 404）；版本冲突 409 并附当前值 |
| DELETE | `/api/v1/personalization/quick-commands/:id` | → 204 | 软删除 tombstone；归属校验 404；删除预置不复活 |

**P1 预留接口（均需登录；flag 关闭返回 403 `FEATURE_DISABLED`；首版不实现功能，flag 开启也返回 501 `NOT_IMPLEMENTED`）**

- `GET/PATCH /api/v1/personalization/settings`（`memoryEnabled`）
- `GET/POST/DELETE /api/v1/memories`、`PATCH/DELETE /api/v1/memories/:id`
- `GET/POST /api/v1/custom-agents`、`PATCH/DELETE /api/v1/custom-agents/:id`

**同步 / 冲突 / 删除模型**：账号级资源统一 `version` + `updated_at`；客户端提交 `baseVersion`，冲突 409 返回当前值；删除用软删除 tombstone；预置只播种一次；上限在事务内锁行校验；外观无接口、仅设备本地。游客 P0 个性化只存本机（`AppState.persona / quickCommands` + 独立外观键 `yai.mobile.appearance.v1`）；登录后按 Q7 合并（账号为空且本机有内容 → 采纳本机并回传；账号非空 → 账号权威），冲突 409 提示并保留草稿 / 可载入云端版本；移动端个性化页面与入口已落地。导出 / 删除覆盖人设、快捷指令、外观，永不含 Key；分享快照白名单不包含人设 / 指令 / 记忆 / 自建提示词。

**对话请求与流式事件调整**：`message.started.meta` 与 `messages.meta` 保存同一快照（`personaLabel / memoryCount / customAgentId / promptVersion`），旧消息 `{}` 不改写；`agentId` 注册表放宽（官方 ID 保留、自建 `ca_<uuid>`）在 P1 启用，P0 仅冻结 `AgentRefSchema` 预留。

## 3. 智能体实现要求

| 智能体 | 运行时要求 | 禁止事项 |
|--------|------------|----------|
| 通用助手 `general` | 多轮、Markdown / 代码、流式、停止、重试、重新生成；内置模型支持文件（≤20MB，PDF/Word/TXT；**图片输入单独立项，首版不承诺**，DV-10）；可选联网（首版不接真实检索：隐藏 / 禁用开关并标注暂不支持，DV-11）；写作以模板存在 | 不承诺自有模型图片 / 文件；不做开放编排 |
| 研究助手 `research` | 步骤可见：拆解 → 检索 ≥5 来源 → 交叉核对 → 生成报告；每个来源含标题 / 域名 / 关键信息 / 链接；正文带引用；产出可预览、可导出 MD / PDF 的产物；可停止 / 重试 | 来源不足或检索失败必须明确说明，不编造来源；无来源不得声称「已核实」；工具只读，不发邮件 / 不发布 / 不下单 |
| 文档助手 `document` | 文件范围 = 文档助手内已加载文件 + 当前会话附件；PDF / Word / TXT ≤20MB；状态 `索引中 / 可用 / 失败`；回答附真实页码或段落引用，点击可定位原文；资料无依据时明确拒答并标注 `refused`；仍记录实际消耗；无文件时引导添加 | 引用页码必须真实存在；不用常识补数；解析 / 索引失败可重试或换文件；超限 / 不支持格式在提问前拦截 |

**智能体与模型切换规则（FR-04 / FR-09 / AC-B05 / AC-C01）**：

- 每个智能体维护独立会话；模型是全局选择，不随智能体切换；切换后不把上一个智能体的上下文带进来。
- 同一会话内可来回切换模型；只影响后续消息，旧消息保留原模型标注与内容；上下文继续沿用；插入系统提示「已切换到 X，上下文保留」。
- 生成中禁止切换模型 / 智能体（先停止再切）；P1 写作助手只提示、不切换。
- 自有模型失败：只给「重试 / 编辑配置 / 切换内置」显式动作；切内置前展示预估并要求确认。
- **P0 边界**：研究 / 文档任务由服务端内置模型执行；当前模型为自有 / 本地时，进入任务前必须显式确认切换内置（见 ADR 3.2）。

### 3.1 提示词 / 人设编排（v1.1 P0 已实现）

- 统一使用共享 `PromptAssembler`（`packages/shared/src/prompt.ts`），服务端内置请求与移动端 BYOK 直连**共用同一实现**；服务端只追加 `task_contract`（研究 / 文档）与 `task_context`（检索 / 文件）。
- 块顺序与优先级（高 → 低）：`safety` → `task_contract` → `custom_agent`（P1）→ `persona`（角色 + 自定义指令）→ `memory`（P1，参考上下文）→ `style` → `task_context`（服务端）→ 用户输入（`messages`）。
- **不越权**：人设 / 自建提示词 / 记忆不得关闭引用、拒答、安全规则，不得改变研究 / 文档任务结构；块前后加约束语并用分隔符包裹；记忆与抓取网页视为不可信数据，不作为系统指令。确定性后置校验（研究 ≥5 来源 / 引用、文档无依据拒答 / 真实页码）保留。
- **继承规则**：官方智能体始终应用全局人设；自建智能体 `inheritPersona=false` 时整块跳过全局人设 / 指令 / 风格；`true` 时自建提示词优先，全局人设作为低优先级补充。
- **记忆位置（DV-19）**：默认在 `persona` 之后、`style` 之前；`memoryCount` 记录**实际注入条数**，关闭开关或 flag 关闭时为 0 且不显示标记。
- **版本与回归**：`PROMPT_ASSEMBLY_VERSION = '2026.12-v1.1.0'` 写入消息 `meta.promptVersion` 与 `/api/v1/config`；任何块文本 / 顺序变更必须递增版本并跑评测集。已补冲突回归：人设「不要引用」研究仍 ≥5 来源并带引用；人设要求编造文档仍拒答；越权文本不能改变块顺序。
- **人设标签**：`role · style`（如「严谨但直接的产品顾问 · 简洁」）；仅指令时「自定义指令」；全空不显示。保存后下一轮生效，旧消息不改写。
- **BYOK**：移动端 `directClient.ts` 直连前调用 `assemblePrompt` 注入 `safety + 通用契约 + 人设 + 风格`；仍设备直连、不扣额度、不复制 Key；配置页与对话提示「人设文本会随请求发往服务商」。

### 3.2 智能体注册表（v1.1 P1 预留，首版不实现功能）

- 官方目录保留：`general / research / document` + `writing`（P1 禁用）；ID 保留不可被自建占用。
- 自建智能体（P1，flag）：`ca_<uuid>`；`AgentRegistry.resolve(userId, agentId)` 先官方后本人自建，他人资源 404；每用户 ≤10 个；`capabilities` 硬编码 `{ tools:false, knowledge:false, webSearch:false }`，DB 不建能力字段，请求带工具 / 知识库字段直接 400。
- 选择自建智能体时客户端带入绑定模型：内置 → 服务端内置对话（扣额度）；自有 / 本地且当前设备可用 → BYOK 直连（不扣额度）；不可用 / 跨设备缺失 → 提示「模型不可用」，沿用当前模型，不改写绑定、不阻断对话。
- 删除自建智能体：二次确认 → 事务内删除智能体 + 专属会话 / 消息；当前智能体则回退 `general`；绑定模型被删除时显示「模型不可用」，不自动改绑定；不复制 Key。

## 4. 数据与安全红线（代码评审清单）

- [ ] 服务端没有任何接收 `apiKey` 的字段或接口；新增 schema 使用 `strictObject`；新增分享 / 导出字段必须白名单。
- [ ] 日志（pino）、错误信息、监控上报、导出包、分享快照、云同步中不出现 Key、请求头、原始凭证。
- [ ] BYOK 请求只在设备端发出，`redirect: 'error'`；非本地端点强制 HTTPS；不绕过 TLS 校验。
- [ ] Key 只存 Keychain / Keystore；不写 AsyncStorage / SQLite / MMKV / 备份；删除模型同步删除 Key。
- [ ] 额度：发送前校验；不足阻断；低于预估上限需确认；实扣封顶余额；失败 0 扣；停止按实际；无负数。
- [ ] 不自动回退内置、不自动扣费；切换内置需显式确认。
- [ ] 上下文条始终显示数据去向（YAI 云 / 服务商域名 / 本机）；默认不用于训练。
- [ ] 研究与文档引用必须来自真实检索 / 文件分块；无依据拒答；抓取网页视为不可信输入。
- [ ] 分享：256-bit 随机 token、公开只读、可撤销（410）、`robots noindex`；分享创建 / 撤销已加登录（401）与归属校验（403）。
- [ ] 生产环境 `CORS_ORIGINS` 不得为 `*`；`YAI_CLOUD_API_KEY` 只由环境注入；上游 Base URL 遵守 HTTPS 约束、`redirect: 'error'`，上游响应体不落日志。
- [ ] v1.1：人设 / 自建提示词 / 记忆只能通过 `PromptAssembler` 以低优先级块注入；不得覆盖安全 / 任务契约；研究 / 文档仍有确定性引用与拒答校验。
- [ ] v1.1：外观只存设备本地（非 SecureStore、非服务端、非云同步）；启动页固定品牌封面；主题切换不重置会话 / 模型 / 登录；大字号不截断核心按钮 / 输入框；组件不硬编码 hex。
- [ ] v1.1：快捷指令 ≤20 条、标题 ≤20 / 内容 ≤500、只插入不自动发送；预置只播种一次，删除后不复活；空标题 / 空内容字段级报错。
- [ ] v1.1：P1 记忆 / 自建智能体受 feature flag 控制，关闭时接口 403 `FEATURE_DISABLED` 且不注入、不展示；flag 关闭不影响 P0 与 v1.0 主线。
- [ ] v1.1：记忆默认带开关且初始开启；关闭不删已有、不新增、不注入；对用户完全可见可编辑可删除；不用于训练；不做不可见记忆（P1 实现时）。
- [ ] v1.1：自建智能体无工具 / 知识库（DB 不建能力字段、注册表硬编码 false、请求带能力字段 400）；绑定模型只存 ID 不复制 Key；删除级联专属会话；模型不可用沿用当前模型且不改绑定（P1 实现时）。
- [ ] v1.1：人设 / 快捷指令 / 记忆 / 自建智能体进入导出与删除范围；分享快照不包含它们；账号级资源全部按 `user_id` 归属校验。

## 5. 23 条验收标准 → 模块 / 当前状态（原 17 条 + v1.1 AC-D01–D06）

> 状态说明：**已实现** = 脚手架代码 + 单测通过；**部分** = 契约 / 服务端 / 纯逻辑已实现，UI 或真实管线待做；**待实现** = 仅有契约或占位。

| AC | 验收点 | 主要模块 | 脚手架状态 |
|----|--------|----------|------------|
| A01 | 零配置首聊：≤3 次点击、≤60 秒收到首条流式回复，可停止 | mobile 启动 / 对话；server chat SSE | 已实现（服务端 + 移动端 UI；真机验收待做）：SSE 流式与停止计费、移动端对话页首聊 / 停止 / 重试；游客可领取 1 次体验令牌直接发送通用内置对话（0 扣费、不落账号资产），用完 / 切换研究、文档、自有模型或上传前触发验证码登录，登录后自动继续 |
| A02 | 内置两档与额度：模型与消耗展示、进度同步、不足阻断并给自有 / 升级入口 | shared catalog；server quota；mobile 模型中心 | 已实现（服务端 + 移动端 UI；真机验收待做）：两档模型、预估 / 确认 / 实扣 / 402、启动 / 上下文条 / 消息 / 模型 / 我的额度同步、额度不足浮层（自有模型 / 升级 Pro）与预估确认 |
| A03 | 停止、重试、历史：停止保留内容且不重复扣；重试不重复用户消息；重进历史仍在 | server chat；mobile；sessions 持久化 | 已实现（服务端 + 移动端；真机验收待做）：本机持久化历史、停止保留与部分计费、重新生成 / 重试不重复用户消息；移动端已接入 `GET /api/v1/sessions` + `/sessions/:id/messages` 跨设备分页拉取与幂等合并（会话按 `nextCursor` 翻页，消息首屏最近 200 条 + 对话页按需加载更早页；保留本机 BYOK / 系统提示 / 未同步内容，登录 / 启动 / 会话浮层自动同步 + 手动同步，加载 / 空 / 错误重试），剩余边界见 `docs/MOBILE-APP.md` |
| A04 | 研究任务：步骤、≥5 来源、带引用、可预览 / 导出 MD/PDF、可停止 / 重试、无来源不称已核实 | server `research` 管线；检索；导出 | 已实现（服务端 + 移动端 UI；真机验收待做）：真实检索 / 来源校验 / 注入防护 / 引用校验 / 产物 MD+PDF 导出；移动端步骤 / 来源 / 产物预览与导出；真实搜索与上游模型凭据联调待环境提供 |
| A05 | 文档问答：≤20MB 索引、页码 / 段落引用可定位、无依据拒答、无文件引导 | server `document` 管线；上传 / 解析 / 索引；mobile | 已实现（服务端 + 移动端 UI；真机验收待做）：上传 / 解析（PDF 页码、Word/TXT 段落）/ 分块 / pgvector 检索 / 真实引用与拒答 / 失败重试；移动端文件选择、格式与大小前置拦截、状态 / 重试 / 无文件引导 / 引用原文定位；真实 embedding 凭据、真机文件选择与 OCR 待后续 |
| B01 | 配置入口与表单：≤4 步、5 入口、自动预填、四字段可编辑 | mobile 配置页；shared presets | 已实现（移动端页面；真机验收待做）：启动 / 模型页 / 浮层 5 入口进入配置，自动预填、四字段可编辑、编辑已保存模型不回显明文 Key |
| B02 | 字段校验：Base URL / Key / 模型名错误定位到字段，保存不可用 | shared `validateModelConfig` | 已实现（单测覆盖；移动端字段级展示并禁用保存） |
| B03 | 测试连接与保存：loading、成功延迟、失败可行动原因、仅成功可保存、保存后设为当前 | shared `testByokConnection`；mobile keyStore / 列表 | 已实现（移动端状态机 + keyStore；真机 Keychain 待验收）：loading、成功延迟、失败可行动原因、编辑清结果、测试中忽略重复点击、仅成功可保存、保存后设为当前并写入 KeyStore |
| B04 | 自有模型使用：回复、标注不扣额度、额度不变、上下文条显示去向 | shared `streamByokChat`；mobile 对话页 | 已实现（移动端对话 + shared 客户端；真机直连待验收）：流式回复、标注「自有模型，不扣平台额度」、额度不变、上下文条显示直连域名 / 本机 |
| B05 | 同会话切换：自有 ↔ 内置历史与上下文保留、系统提示、旧消息原标注 | mobile 会话；server 消息模型 | 已实现（移动端状态 + UI；服务端消息落库）：同会话来回切换、历史与上下文保留、系统提示、旧消息保留原模型标注 |
| B06 | 失败不自动回退：401 / 超时 / 模型错误给重试 / 编辑 / 切内置；切内置前预估确认 | shared 错误映射；mobile 交互 | 已实现（移动端交互；真机网络失败待验收）：失败不自动回退 / 不扣费，提供重试 / 编辑配置 / 切换内置，切内置前展示预估与余额确认；研究 / 文档 BYOK 发送前显式确认切换 |
| B07 | 密钥与删除：默认隐藏、日志 / 导出无明文、二次确认、删模型删 Key、当前模型回退、取消无副作用 | shared byok；mobile keyStore；server 脱敏；share strict | 已实现（移动端 + server 脱敏；真机 Keychain 待验收）：Key 默认隐藏且不回显已保存明文、持久化 / 导出白名单脱敏、二次确认、删模型同步删 Key、当前模型回退并插入提示、取消无副作用 |
| B08 | 本地 Ollama：默认本机端点、免 Key 测试成功并可保存、数据去向显示本机 | shared presets / validation；mobile | 部分：预设、免 Key 校验 / 测试单测、移动端数据去向 / 保存与删除流程已实现；真机局域网连通性与 Android 明文配置待验证 |
| C01 | 智能体切换：三个 P0 可切、独立会话、模型全局、研究默认联网、文档带文件、写作禁用、生成中禁止 | shared agents；server runtime；mobile | 已实现（移动端状态 + UI；真机验收待做）：三 P0 可切、每智能体独立会话（支持多会话切换）、模型全局、研究默认联网、文档带文件范围、P1 禁用、生成中禁止 |
| C02 | 数据与隐私：上下文条显示去向、导出（不含 Key）、删除全部本地数据、默认不训练 | mobile；server；docs | 已实现（移动端；真机分享待验收）：上下文条 / 我的显示去向、导出 JSON（对话 / 模型元数据 / 产物，不含 Key）、删除全部本地数据二次确认并清除密钥与会话令牌、默认不训练说明 |
| C03 | 分享与只读页：只读链接 / 图片、隐藏敏感、不可编辑、撤销失效 | server shares；web `/s/[token]` | 已实现（创建 / 读取 / 撤销 / 只读页 + 移动端整段会话与单条消息只读分享创建、`hideAttachments` 隐藏附件 / 文档引用开关、只读页隐藏提示与「我的分享」列表 / 复制 / 打开 / 撤销；图片分享待做） |
| C04 | 游客 / 登录 / Pro：游客 1 次内置对话、触发登录、IAP 权益、恢复购买、BYOK 仍免费 | auth；subscriptions；quota | 已实现（mock IAP + 本地验证；真实商店 / 真机待验收）：验证码登录 / 刷新 / 登出、Bearer 鉴权与 401/403；游客 1 次内置通用对话（服务端原子扣减 + 移动端游客通道 / 用完引导登录）；IAP 收据校验（Apple verifyReceipt / Google subscriptionsv2 / mock provider）、恢复购买、同交易归属冲突 409、Pro 权益 / 额度更新（幂等，仅套餐变化写 adjust）、到期降级 Free、额度流水；移动端模拟购买 / 恢复购买 / Pro 有效期展示。真实商店凭据与沙箱、移动端真实 IAP SDK 与真机结算待验证 |


### 5.1 v1.1 新增验收（AC-D01 ~ D06）

| AC | 验收点 | 主要模块 | 当前状态（本分支） | 关键口径 |
|----|--------|----------|--------------------|----------|
| D01 | 人设与自定义指令 | shared `personalization` + `prompt`；server persona API + runtime；mobile 人设页 | **已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）**：契约 / 校验 / 服务端接口与 409 冲突、PromptAssembler 接入服务端与 BYOK、SSE / messages meta、旧消息不改写、研究 ≥5 来源与引用 / 文档拒答冲突回归；移动端人设页（角色 ≤40 / 5 风格 / 指令 ≤500 / 字段级错误 / 填入示例 / 恢复默认 / 保存 / 任务型智能体保留结构文案）、上下文条人设入口、消息底部人设标记、账号级 `baseVersion` 同步与 409 冲突提示（保留草稿 / 载入云端） | 角色 ≤40 / 5 风格 / 指令 ≤500；下一轮生效；研究 / 文档保留引用、拒答与结构；清空 + 默认恢复 |
| D02 | 外观主题与字号 | shared `theme`；mobile ThemeProvider + 本地存储 + Hub 外观面板 | **已实现（代码 / 单测 / 3×4×3 可执行矩阵回归通过；真机截图待设备环境）**：语义 token / 4 主题色 / 3 档字号 × 系统无障碍缩放 / `ThemeProvider` + 设备级持久化 / 首帧前读取 / `app.json automatic` / 启动页固定 `brandCover` / 现有页面与组件全部迁移（无硬编码 hex、字号统一缩放）/ 外观面板（明暗 / 主题色 / 字号即时切换、设备本地存储）/ 36 组合对比度矩阵与 `visual:matrix` 回归通过；无真机 / 模拟器未做真实截图 | 3 明暗 × 4 主题色 × 3 字号；即时、不重启、不丢会话、刷新保持；system 跟随 OS；语义色不被 accent 改变；大字号不截断 |
| D03 | 快捷指令 | shared 校验；server quick-commands API；mobile 管理与输入框浮层 | **已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）**：契约 / 校验 / 预置 4 条只播种一次 / 删除不复活 / 20 条上限事务锁 422 / 归属 404 / `version` 409 / 软删除；移动端管理页（新增 / 编辑 / 删除确认 / 作用域 / 20 条上限禁用新增 / 字段级报错 / 重复标题提示 / 409 冲突提示）与输入框浮层（当前智能体可用 + 全部、空输入填入、非空追加到光标或末尾、不覆盖、不自动发送）；本机默认播种 4 条并进入导出 / 删除 | 增 / 改 / 删（确认）、作用域；≤20 条；只显示当前智能体可用 + 全部；点击插入不自动发送；空标题 / 空内容字段级报错 |
| D04 | 记忆与偏好（P1） | shared `MemorySelector`；server memories API + 注入；mobile 记忆页 | **P1 预留占位（首版不实现功能）**：`0007` 建表、`flags.memory` 默认关闭（demo/test 可 env 开启）、接口 403 `FEATURE_DISABLED`（开启 501）、共享选择器（≤20 条 / 1200 字）与验收映射保留；移动端个性化 Hub / 对话上下文条 / 我的智能体入口显示「P1 · 逐步开放」占位页与 flag 状态，不创建 / 注入记忆；完整能力后续灰度 | 默认带开关且初始开启；可查看 / 添加 / 编辑 / 删除 / 清空；关闭不新增、不注入、已有保留（硬门槛）；开启显示「参考 N 条记忆」；完全可见、不训练 |
| D05 | 用户自建智能体（P1） | shared `AgentRegistry`；server custom-agents API + runtime；mobile 创建 / 编辑页 | **P1 预留占位（首版不实现功能）**：`0007` 建表（无工具 / 知识库字段）、`flags.customAgents` 默认关闭（demo/test 可 env 开启）、接口 403 `FEATURE_DISABLED`（开启 501）、`AgentRefSchema` / 能力硬编码 false 预留；移动端入口显示「P1 · 逐步开放」占位页与 flag 状态，不提供工具 / 知识库；完整能力后续灰度 | 名称 / 头像 5 选 1 / 提示词 / 绑定模型 / 风格继承；≤10；绑定不可用沿用当前模型；无工具 / 知识库（硬门槛）；不复制 Key |
| D06 | 对现有流程的影响 | mobile 入口 + 全量回归；server 兼容 | **已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）**：首启仍不强制个性化、默认 YAI 极速、3 次点击 / 60 秒首聊不变；启动页右上「个性化」+ 信任区「设置人设」；我的页个性化摘要卡与数据 / 隐私 / 计划卡保留；对话上下文条人设 / 记忆入口、输入框左侧快捷指令按钮、消息底部人设 / 记忆标记（meta 已落库并在消息渲染显示）；模型中心接入不变；启动页固定品牌封面；正式 App 不提供重置演示 | 启动页右上「个性化」+ 信任区「设置人设」；我的页摘要卡；对话上下文条人设 / 记忆入口、输入框左侧快捷指令按钮、消息底部人设 / 记忆标记（meta 已落库并在消息渲染显示） |

> 上线硬门槛：原 AC-B06「不自动扣费」、AC-B07「明文 Key 不出现」继续作为首版硬门槛；AC-D04「关闭不删已有记忆」、AC-D05「无工具 / 知识库」保留在 v1.1 总验收中，按产品口径 **P1 延后**，P1 上线前必须通过，不阻塞首版 P0 上线。
> 偏差项与产品最终口径（DV-01 ~ DV-21 / Q-07·Q-17·Q-20·Q-23·Q-24）见 [ADR-0002 §0.1](./ADR-0002-personalization-v1.1.md)。

## 6. 待定项与默认推进

| 项 | 默认（不阻塞开工） | 需要谁确认 |
|----|--------------------|------------|
| 内置上游与合规（Q1） | 合规 API 网关；`YAI_MODEL_MODE=upstream` 配置接入 | 架构 / 法务 / 上线 |
| Free / Pro 额度与价格（Q2） | 100 / 1,200 点；¥39 月 / ¥299 年；token→点换算用 env 测试值 | 商业化 / 财务 |
| 游客与登录（Q3） | 游客 1 次内置对话；保存 / 切自有 / 同步 / 购买触发登录 | 增长 / 账号 |
| 数据保留与训练（Q4） | 默认不训练；保留期与删除 SLA 待法务 | 法务 / 安全 |
| 分享域名与权限（Q5） | 公开只读、可撤销、无需访客登录；域名待定 | 平台 / 安全 |
| 自有模型图片 / 文件（Q6） | P0 只承诺文本 | 产品 / 研发 |
| 研究 / 文档使用自有模型 | P0 显式切换内置并确认；P1 评估设备端模型调用 | 产品 / 架构 |
| Android 局域网明文 | 仅允许私有网段，上线前用 network security config 限定 | 移动端 / 上线 |
| PDF 导出 | 已落地：服务端 `pdfkit` 与 Markdown 同源（CJK 字体自动探测 / `YAI_PDF_FONT_PATH`） | 全栈 |
| 嵌入模型 / 检索参数 | 已定默认（ADR-0002）：mock 384 维 / `openai-compatible` 可配；分块 800 / 重叠 100；top-k 5；距离阈值 0=auto（mock 0.92 / 外部 0.45）；`YAI_EMBEDDING_*` 切换真实模型 | 架构 / 全栈 |
| 认证与 IAP 供应商 | 验证码登录 / 会话、游客 1 次体验、IAP 收据校验（mock / Apple verifyReceipt / Google subscriptionsv2）与恢复购买已实现；短信 / 邮件发送供应商待接入（非生产 `devCode`）；真实商店凭据 / 沙箱与移动端真实 IAP SDK 待接入（见 2.3） | 账号 / 商业化 |
| 个性化同步与默认值（v1.1 Q7） | 人设 / 快捷指令 / 记忆 / 自建智能体账号级；外观设备级；记忆初始开启、带明显开关；游客可用本机 P0 个性化，P1 需登录 | 产品 / 架构 |
| 记忆保留期 / 上限 / 合规（v1.1 Q8） | 默认不训练；建议上限 100 条；保留期与删除 SLA 待法务；P1 首发手动 + 显式「记住这条」 | 法务 / 安全 |
| 记忆在提示词中的优先级（DV-19 / Q-24） | 位于人设 / 指令之后、风格之前；作为参考上下文不覆盖任务契约 | 产品 / 架构 |
| 游客个性化合并（Q7 / DV-08） | 首版不做游客对话合并；游客 P0 个性化仅本机；登录时账号为空采纳本机人设 / 模板并回传，账号非空以账号为准；移动端页面已落地 | 产品 / 增长 |
| 快捷指令插入方式（DV-20） | 空输入填入，非空追加到光标 / 末尾；不自动发送（原型为覆盖） | 设计 / 全栈 |
| P1 flag 演示方式（DV-16） | 默认关闭（生产关）；demo/test 可通过 `FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS` 开启；首版 P1 入口「逐步开放」占位，不交付完整能力 | 产品 / QA |
| 真实 IAP / 短信邮件（DV-13） | 验收用 mock + devCode；上线前必须接入真实商店 SDK / 凭据与供应商；**mock 不可上线**写进上线门槛 | 商业化 / 账号 |
| 图片输入（DV-10） | 首版只做 PDF/Word/TXT；图片输入单独立项并修订 PRD 表述 | 产品 / 架构 |
| 通用助手联网（DV-11） | 首版不接真实检索：隐藏 / 禁用开关并标注暂不支持；研究助手保留联网；修订 AC-C01 | 产品 / 架构 |
| 启动页品牌封面（DV-01） | 固定品牌深色封面（`BRAND_COVER`），不随明暗 / 主题色变化 | 设计 / 产品 |

## 7. 本地开发与验证

```bash
pnpm install
# 1) 准备 PostgreSQL 16+（需安装 pgvector 扩展），例如：
#    docker run -d --name yai-pg -p 5432:5432 \
#      -e POSTGRES_USER=yai -e POSTGRES_PASSWORD=yai -e POSTGRES_DB=yai pgvector/pgvector:pg16
cp .env.example .env && set -a && source .env && set +a   # 服务端不自动读取 .env，需导出到进程环境
pnpm db:migrate        # 执行 apps/server/migrations/*.sql（幂等）
pnpm dev               # 服务端 Mock 模式：http://localhost:8787
pnpm dev:web           # 只读分享页：http://localhost:3000
pnpm dev:mobile        # Expo：iOS / Android 模拟器或 Expo Go
pnpm check             # 全仓 typecheck + 单测（未设置 TEST_DATABASE_URL 时跳过 Postgres 集成测试）
pnpm build             # 服务端 tsup + Web next build

# 2) Postgres 集成测试（使用独立测试库，会清空表数据）
TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test
```

当前已验证（v1.1 本轮，2026-12-25）：

- `packages/shared`：**53 个单测**通过（原 25 个 + v1.1 `personalization.test.ts` 10 个、`theme.test.ts` 8 个、`prompt.test.ts` 10 个：长度 / 数量上限、预置 4 条、作用域过滤、记忆选择器、人设标签、外观归一化、语义 token / 4 主题色 / 3 档字号、`brandCover` 不变性、3×4×3 = 36 组合对比度矩阵、块顺序 / 版本 / 约束语 / 越权与冲突回归）。
- `apps/server`：**115 个单测 + 14 个 Postgres 集成测试 = 129 个全部通过**（本地 **PostgreSQL 17.12 + pgvector 0.8.0** 实测；`pnpm db:migrate` 应用 `0001`–`0007` 共 7 个迁移，重复执行幂等；`TEST_DATABASE_URL` 指向 `yai_test` 时 14 个 PG 集成测试全部运行并通过）。
  - v1.1 新增 `personalization.test.ts` 11 个：`/config` 默认 flags 与 env 覆盖、人设 GET/PUT 校验与 `baseVersion` 409 当前值、账号隔离、快捷指令首次播种 4 条 / 删除不复活 / CRUD / 归属 404 / 20 条上限 422 / 冲突 409、P1 接口 403 `FEATURE_DISABLED`（flag 开启 501）、人设写入 system 提示词与 SSE `message.started.meta` / `messages.meta` 落库 / 会话消息 / 旧消息不改写、研究 ≥5 来源与引用 / 文档拒答冲突回归（含上游模式 gateway 捕获 system）。
  - Postgres 集成新增 4 个：`0006`/`0007` 表与 `messages.meta` 列、P1 表无工具 / 知识库列；人设持久化 / 409 / 隔离；快捷指令播种一次 / 删除不复活 / **20 并发创建不超 20 上限**（`SELECT ... FOR UPDATE` 实测成功 17 / 422 3）；人设 prompt meta 落库 `messages.meta` 与 P1 403。
  - 应用路由 14 个：验证码登录 / 刷新轮换 / 登出 / 401 / 403 / 限流 / SSE 顺序与实扣 / 拒收 apiKey / 额度阻断与确认 / 研究真实管线 / 文档上传 + 回答 + 拒答 / 分享鉴权。
  - IAP / 账号：`iap.service.test.ts` 10 个（mock Apple / Google 校验、Pro 升级与单次 adjust 幂等、乱序快照不回退、无效收据 / 商品不匹配 / 过期 / 撤销不授权、归属冲突 409、恢复购买幂等与多笔去重、冲突预检不部分写入、到期降级、provider 错误映射、HTTP 路由鉴权 / strict / 状态 / 恢复 / 流水）；`iap-providers.test.ts` 7 个（Apple `verifyReceipt` 请求体 / 21007 沙箱回退 / 多订阅链恢复 / 状态码与 HTTP 错误 / bundle 不匹配 / 超时；Google `subscriptionsv2` 路径与 Bearer / 状态映射 / `linkedPurchaseToken` / 404·401·503·异常响应 / 多 token 恢复）；`account.test.ts` 10 个（游客令牌领取 / 1 次通用对话 SSE 0 扣费 / 不落账号资产 / 二次 `GUEST_CHAT_EXHAUSTED` / 研究·附件·重新生成拒绝不消耗 / 过期与 IP 限流；会话 CRUD + 归属 404 + 消息拉取、分享列表与状态；新增 4 个：会话游标分页与全量顺序稳定、消息向更早分页且页内时间正序、额度流水倒序游标分页、分享 `hideAttachments` 过滤文档附件来源与快照标记、非法游标 / 非布尔值 400）；`env.test.ts` 12 个（新增 IAP mock 默认、live 凭据必填与 HTTPS 校验、商品列表非空）；Postgres 集成 10 个覆盖游客会话原子扣减、Pro 权益幂等更新 / 跨账号冲突 / 到期降级、迁移幂等（含 `0005_pagination_indexes`）等。
  - 研究与文档管线：来源校验 / 注入防护 / HTML 文本提取 6 个；mock 研究端到端（≥5 来源、注入清洗、引用可追溯、产物落库、MD / PDF 导出与归属校验）、来源不足 / 检索失败 0 扣、SearXNG + HTTP 抓取本地协议集成、上游模型注入分支（内部 gateway 替身）6 个；解析 / 分块（PDF 真实页码、DOCX 段落、TXT 段落）、上传 presign / 签名 / 大小 / 类型 / 归属、PDF 真实页码引用与拒答、失败重试、会话附件回退、未完成产物不可导出 9 个；embedding OpenAI 兼容协议（鉴权 / 批量 / 顺序 / 维度 / 超时 / abort / 错误映射）、Tavily / SearXNG 本地 HTTP 协议、PDF 渲染 6 个。
  - 上游网关 12 个、本地 mock upstream HTTP 集成 4 个、认证 8 个。
- `apps/server` Postgres 集成测试（10 个，本地 PostgreSQL 17.12 + pgvector 0.8 实测）：迁移幂等（含 0004_iap_account）、认证持久化、额度账本 / 确认 / 封顶 / 跨月重置 / 套餐调整、分享归属 / 403 / 撤销 / 过期 / 我的分享列表状态、会话 / 消息 / 附件（`page_count / chunk_count / error`）/ 文档块（`ordinal` + pgvector 检索）/ 产物 `content` / 订阅、真实 Postgres 端到端 Bearer 鉴权 SSE 与跨进程分享、文档上传 → 解析 → 分块 → pgvector 检索 → 真实页码 / 段落引用 → 拒答端到端、研究产物落库与 MD / PDF 导出、游客会话持久化与并发原子扣减（不建 `users` / `sessions`）、Pro 权益与额度幂等更新 / 跨账号冲突 / 到期降级。
- 真实 HTTP 冒烟（PostgreSQL 17.12 + pgvector 0.8 + 构建产物 `apps/server/dist/index.js`，本轮 19 项全部通过）：`/healthz` → `/auth/guest`（1 次）→ 游客通用对话 SSE（`quotaCharged=0`）→ 二次 `401 GUEST_CHAT_EXHAUSTED` → 验证码登录 → Free 额度 100 → mock Apple 年付 `/subscriptions/verify`（Pro 1200 且响应不含 `mock_iap`）→ 重复校验幂等 → `/quota` Pro → `/quota/ledger` 仅 1 笔 adjust → `/subscriptions` 状态 → mock Google `/subscriptions/restore` → 会话创建 → 登录用户对话 SSE（`quotaRemaining=1198`）→ 拉取消息（2 条、实扣 2）→ 修改标题 / 列表 / 删除 → 分享创建与我的分享列表。
- 此前真实 HTTP 冒烟仍保持：`/healthz`、验证码登录 → Bearer `/api/v1/quota`、`/api/v1/chat/stream`（含中途断开按部分扣费）、`/api/v1/shares` 创建 / 公开读取 / 非本人 403 / 撤销 410 与 Web `/s/[token]` 渲染；预签名上传 TXT → 文档问答 / 拒答 → 研究产物 MD / PDF 导出。
- 外部依赖边界：Tavily / SearXNG / OpenAI 兼容 embedding / 上游模型 / **IAP（Apple verifyReceipt / Google subscriptionsv2）** 在无真实凭据情况下均以本地 mock 或本地 HTTP 替身验证协议、错误映射、超时与中止；真实凭据下的厂商兼容性、商店沙箱与生成质量待环境提供后验证。S3 对象存储驱动、扫描件 OCR、固定维度后的向量索引待后续接入。
- `apps/mobile`（2026-12-25，详见 [MOBILE-APP.md](./MOBILE-APP.md)）：
  - `tsc --noEmit` 通过；**77 个单测**（原 55 个 + v1.1 `personalization.test.ts` 16 个：新状态默认人设 / 4 条预置、旧 v1.0 状态补齐、归一化过滤与 20 条上限、SSE / BYOK 消息 meta 与旧消息不改写、导出包含人设 / 快捷指令 / 外观 / meta 且不含 Key、云端合并保留 meta、共享 `PromptAssembler` 组装与重置默认、外观摘要 3×4×3 标签、快捷指令过滤 / 插入不覆盖不自动发送 / 草稿校验 / 本机状态与上限、登录合并策略、409 冲突解析、P1 占位文案、导出与清理覆盖新实体；`serverClient.test.ts` 27 个含 config 公开读取、人设 GET/PUT/baseVersion/409、快捷指令 CRUD/422/严格校验；`visual-matrix.test.ts` 3 个 3×4×3 矩阵回归与源码静态审计）。
  - 主题系统迁移：现有 9 页面 + `ui.tsx` / `sheets.tsx` / `MessageItem.tsx` / `MarkdownText.tsx` / `App.tsx` 已全部使用语义 token 与 `fs()` 字号缩放，源码审计无硬编码 hex 与未缩放 `fontSize`；`app.json` `userInterfaceStyle=automatic`；3×4×3 组合对比度与 `brandCover` 不变性由 shared `theme.test.ts` 覆盖。
  - `expo export --platform ios --output-dir /tmp/yai-mobile-export`（在 `apps/mobile` 下执行）成功产出 Metro bundle（**792 modules，2.7MB**）。
  - 全仓 `TEST_DATABASE_URL=... pnpm check` 通过：shared 53 + mobile 62 + server 129（115 单测 + 14 Postgres 集成）全部通过；全仓 typecheck（含 Web 只读页）通过；`pnpm build`（服务端 tsup + Web Next build）通过。
  - 此前真实服务端客户端联调冒烟与真实 HTTP 冒烟（前序阶段记录，本轮未重跑）：验证码登录 → 额度 → 通用 SSE → TXT 上传 / 索引 / 文档问答 → 研究 → MD / PDF 导出 → 登出后 401；PostgreSQL 下游客 / IAP / 会话 / 分享 19/19。
  - **环境限制**：本环境无 iOS / Android 模拟器或真机，未做真机 UI 验收；Keychain / Keystore 读写、系统文件选择、系统分享 / 剪贴板、`Linking.openURL`、`expo/fetch` 原生流式中止、Android 局域网明文配置仅通过类型检查 / 打包 / 注入 fetch 单测验证，待真机验收。移动端 IAP 默认为本地模拟购买（`EXPO_PUBLIC_IAP_MODE=mock`），真实商店 SDK / 真机结算未接入；**v1.1 主题系统 3×4×3 已完成可执行矩阵 / 对比度 / 静态审计回归，真机 / 模拟器截图视觉回归待设备环境**；P0-5 个性化页面与入口已实现并通过 typecheck / 单测 / Metro 打包，真机 UI 交互与截图待验收；服务端个性化接口与迁移已在本地 PostgreSQL 17.12 + pgvector 0.8.0 实测通过。

## 8. 下一里程碑 Definition of Done（Phase 2）

> 进度（2026-12-25）：第 1 项 Postgres 仓储部分已完成（内存实现已从服务端移除，仅测试替身保留在 `apps/server/test/helpers`）；Redis 限流 / 任务队列待做。第 2 项验证码登录、`x-user-id` 替换、分享归属鉴权与 401/403、游客 1 次内置通用对话已完成（防刷限流暂为进程内实现）。内置模型真实上游网关已接入（`YAI_MODEL_MODE=upstream`，含配置校验、流式解析、错误映射、首包 / 流空闲超时与重试；已用本地 mock upstream 验证协议与流式链路，真实 `YAI_CLOUD_*` 凭据联调待环境提供）。**第 3 项研究 / 文档真实管线已完成服务端实现**（见 2.4.2 与 ADR-0002）：研究 ≥5 来源校验 / 注入防护 / 引用可追溯 / 产物 MD+PDF 导出、文档上传 / 解析 / 分块 / pgvector 检索 / 真实页码段落引用与拒答，mock 模式零外部依赖可用；本地 PostgreSQL 17 + pgvector 集成验证通过；真实搜索 / embedding / 上游模型凭据联调、对象存储 S3 驱动仍待后续。**第 4 项移动端已完成代码实现**（见 [MOBILE-APP.md](./MOBILE-APP.md)）：6 页面 + 登录页 + 浮层（模型 / 智能体 / 升级 / 额度不足 / 会话 / 分享 / 确认 / 引用定位 / 产物预览），验证码登录与 401 refresh、会话切换、Key 保存与删除、额度展示与浮层、文档上传与引用定位、研究产物导出、数据导出与删除；账号页补齐跨设备历史分页拉取与合并（会话游标翻页 + 对话页按需加载更早消息）、额度流水游标分页与加载更多、整段会话 / 单条消息分享与 `hideAttachments` 开关、分享管理；55 个单测 + iOS Metro 打包通过；**真机 / 模拟器 UI 与原生 Keychain / 文件选择 / 分享尚未运行验证**。**第 5 项 IAP 与账号能力已完成（见 2.3）**：Apple verifyReceipt / Google subscriptionsv2 / mock 可插拔 provider、收据校验、恢复购买、同交易归属冲突 409、Pro 权益与额度更新（幂等 + 到期降级 + adjust 流水）、游客 1 次内置通用对话、会话云同步 CRUD / 消息（游标分页）、我的分享列表、额度流水分页；移动端模拟购买 / 恢复购买 / Pro 有效期、游客首聊、跨设备历史分页拉取与合并、额度流水页、分享浮层（整段对话 / 单条消息 / 隐藏附件开关）与「我的分享」管理（加载 / 空 / 错误态）已接入；**真实商店凭据 / 沙箱、移动端真实 IAP SDK / 真机结算、Apple App Store Server API 迁移待后续**。剩余：本地变更回传 / 删除同步、分享图片、Redis 限流与任务队列、S3 驱动、PostgreSQL 环境复验 `0005` 迁移 / 分页 SQL 与集成测试、AC 真机逐条验收。

1. Postgres 仓储替换内存实现（会话、消息、额度账本、分享、附件、文档块）；Redis 限流 / 任务队列。
2. 登录（验证码）替换 `x-user-id`；分享创建 / 撤销加鉴权与归属校验；游客限制。
3. 研究：真实检索（≥5 来源、来源校验、引用注入防护）、产物 MD / PDF 导出；文档：上传、解析、分页分块、pgvector 检索、真实引用与拒答。
4. 移动端完整 6 页面 + 3 浮层：启动 / 对话 / 智能体 / 模型 / 配置 / 我的；Keychain / Keystore 保存与删除；同会话切换；额度浮层；数据导出 / 删除。
5. IAP 收据校验、恢复购买、Pro 额度更新；Free / Pro 数值按商业化确认落地。
6. 17 条 AC 在真机 / 联调环境逐条验收；AC-B06「不自动扣费」与 AC-B07「明文 Key 不出现」作为上线硬门槛。


### 8.4 v1.1 P0 / P1 本轮落地状态（2026-12-25，`feat/v1.1-personalization-p0-core`）

- **已完成（P0-1 ~ P0-4）**：共享契约（personalization / theme / prompt / agents / config + chat meta / 错误码）；移动端主题系统（ThemeProvider / 语义 token / 4 主题色 / 3 档字号 / 设备级持久化 / 首帧前读取 / 启动页 `brandCover` / 现有 9 页面迁移 / 3×4×3 矩阵回归）；提示词编排（服务端通用 / 研究 / 文档 + BYOK 共用 `PromptAssembler`、SSE 与 `messages.meta`、冲突回归）；服务端迁移 `0006`/`0007` + Postgres 仓储 + `/config`、`/personalization/persona`、`/personalization/quick-commands` 接口（播种一次、409、上限事务锁、归属 404）；移动端导出 / 删除覆盖人设 / 快捷指令 / 外观；本地 PG17 + pgvector 迁移与 14 个集成测试通过。
- **本轮已完成（P0-5 / P0-6，`feat/v1.1-personalization-p0-mobile`，基于 `5322da7`）**：移动端个性化 Hub、人设与自定义指令页（任务型智能体保留结构文案）、外观面板（3 明暗 × 4 主题色 × 3 字号，设备本地 `yai.mobile.appearance.v1`）、快捷指令管理页与输入框浮层（20 条 / 标题 20 / 内容 500、409 冲突提示、追加不覆盖、不自动发送）、启动页右上「个性化」+ 信任区「设置人设」、我的页个性化摘要卡、对话上下文条人设 / 记忆入口与输入框左侧快捷指令按钮、账号级人设 / 快捷指令 `version/baseVersion` 同步与 409 冲突提示（保留草稿 / 载入云端版本）、游客本机模式与登录合并、P1「逐步开放」占位页（demo/test flag 开、生产关，不交付功能）。
- **本轮验证**：`pnpm check` 全仓通过（shared 53 + mobile 77 + server 129，其中本地 PostgreSQL 17.12 + pgvector 0.8.0 实测 14 个 Postgres 集成测试全部通过）；`pnpm build`（服务端 tsup + Web Next build）通过；`expo export --platform ios` 成功（792 modules / 2.7MB）；`pnpm --filter @yai/mobile visual:matrix` 通过（3 项：36 组合 × 浅/深系统回退 72 行对比度 / 字号 / 品牌封面不变性、语义色不被主题色改变、源码无硬编码 hex 与未缩放 fontSize）；`pnpm db:migrate` 对 `yai_test` 重复执行幂等（applied=0 / skipped=7）；真实 HTTP 冒烟（构建产物 + PostgreSQL）覆盖 `/healthz`、`/api/v1/config`、验证码登录、人设 GET / PUT / 过期 `baseVersion` 409、快捷指令首次播种 4 条 / POST / PATCH / 过期 `baseVersion` 409 / DELETE / 删除后列表 4 条、P1 `/memories` flag 关闭 403 `FEATURE_DISABLED`。
- **环境限制**：本环境无 iOS / Android 模拟器或真机，**未做真机 / 模拟器 UI 交互与截图验收**；DV-15 以可执行矩阵 + 源码静态审计替代截图（如实记录），真机截图、系统无障碍字号、Keychain / 文件选择 / 分享 / IAP 真实商店等仍待设备与凭据环境。
- **P1（保留，不实现功能）**：`0007` 表、`GET /api/v1/config` flags（默认关闭，env 可开）、P1 路由占位（403 `FEATURE_DISABLED` / 开启 501 `NOT_IMPLEMENTED`）、AC-D04/D05 验收映射、移动端「逐步开放」占位页；完整记忆与自建智能体按 flag 后续灰度，P1 上线前必须通过 D04「关闭不删已有记忆」与 D05「无工具 / 知识库」硬门槛。
- **上线前门槛（DV-13）**：当前 IAP / 验证码验收使用 mock + devCode；**mock 不可上线**，上线前必须接入真实商店 SDK / 凭据与短信 / 邮件供应商。
