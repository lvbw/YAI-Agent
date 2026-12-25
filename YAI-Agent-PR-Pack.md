# YAI-Agent Phase 2 + v1.1 PR Pack：12 个 PR 说明与合并清单

- 生成日期：2026-12-25（v1.1 两个 PR 于同日补充）
- 仓库：`https://github.com/lvbw/YAI-Agent`，`main` = `e77799c43916ef9eef92585f505edc3a7846316d9fceb30658534d5e14fd0402`
- 材料来源：本地 bundle（`/home/trae/yai-agent/patches/`，含 `feat-v1.1-personalization-p0-core.bundle`、`feat-v1.1-personalization-p0-mobile.bundle`）、远端 `origin` 分支（含仓库中无 bundle 的 `chore/ci-docker-baseline` 与 `feat/phase2-postgres-persistence`）、`integration/phase2-merge` bundle、真实 commit 与 diff，以及 `docs/IMPLEMENTATION-BOUNDARIES.md`、`docs/ADR-0001-architecture.md`、`docs/ADR-0002-research-document-pipeline.md`、`docs/ADR-0002-personalization-v1.1.md`、`docs/MOBILE-APP.md`。
- 复核方式（仅只读操作，未修改 `main`、未推送）：
  1. 从远端与全部 bundle 取齐分支，逐一核对 head SHA、父提交、独立 diff 与提交内文档记录。
  2. 临时副本中先以 `60186e8` 安装依赖并逐个 checkout 前 10 个 PR head 执行 `pnpm check`（全部退出码 0；`60186e8` 额外 `pnpm build` 通过并产出 `dist/migrate-cli.js`）；再于 `0c980a2` 安装依赖，分别对 `5322da7`（core）与 `0c980a2`（mobile）执行 `pnpm check`（退出码 0），并在 `0c980a2` 执行 `pnpm build`、`pnpm --filter @yai/mobile visual:matrix`、`npx expo export --platform ios`（792 modules / 2.7MB）全部通过。
  3. 无 PostgreSQL 实例，所有 `postgres.integration.test.ts` 用例在本次复核中均被跳过（由 `TEST_DATABASE_URL` 控制；v1.1 为 14 个 PG 用例）；无 Docker 守护进程，未执行镜像构建/运行；无真机/模拟器。
  4. 合并模拟：顺序 1→9（第 7 步解决 README 冲突）结果树与 `integration/phase2-merge`（`9af5ccf`）完全一致；再合并 `60186e8` 后树与 `fix/merge-gaps-docker-ci` 一致；再顺序合并 `5322da7`、`0c980a2` 无冲突，最终树与 `feat/v1.1-personalization-p0-mobile`（`0c980a2`）完全一致。

## 分支与提交总览

| 步骤 | 分支 | Head SHA | 父提交 / 建议 base | 本 PR 提交 | 本 PR 独立 diff（相对父提交） | bundle |
|------|------|----------|--------------------|------------|-------------------------------|--------|
| 1 | `chore/ci-docker-baseline` | `5eee39f` | `e77799c`（main） | 1 | 5 files, +185 | patches 目录无，远端存在 |
| 2 | `feat/phase2-postgres-persistence` | `152776c` | `e77799c`（main） | 1 | 34 files, +3064 / -116 | patches 目录无，远端存在 |
| 3 | `feat/phase2-auth-shares` | `89ca9b6` | `152776c`（PR2） | 1 | 27 files, +1903 / -127 | `feat-phase2-auth-shares.bundle` |
| 4 | `feat/phase2-upstream-gateway` | `00ef4ce` | `89ca9b6`（PR3） | 1 | 15 files, +1451 / -125 | `feat-phase2-upstream-gateway.bundle` |
| 5 | `feat/phase2-research-documents` | `1719793` | `00ef4ce`（PR4） | 3（`1b5dbc1`、`0b51c19`、`1719793`） | 52 files, +5858 / -245 | `feat-phase2-research-documents.bundle` |
| 6 | `feat/phase2-mobile-pages` | `2d75b57` | `1719793`（PR5） | 1 | 40 files, +8189 / -252 | `feat-phase2-mobile-pages.bundle` |
| 7 | `feat/phase2-iap-accounts` | `eddeec9` | `2d75b57`（PR6） | 1 | 55 files, +4849 / -188 | `feat-phase2-iap-accounts.bundle` |
| 8 | `feat/phase2-mobile-accounts` | `c3eaf9e` | `eddeec9`（PR7） | 1 | 19 files, +2074 / -29 | `feat-phase2-mobile-accounts.bundle` |
| 9 | `feat/phase2-mobile-sync-shares` | `71828d5` | `c3eaf9e`（PR8） | 1 | 32 files, +1338 / -143 | `feat-phase2-mobile-sync-shares.bundle` |
| — | `integration/phase2-merge`（参考/PR10 base） | `9af5ccf` | `main` + 1→9 合并 | 9 个合并提交 | 160 files, +28464 / -778（相对 main） | `integration-phase2-merge.bundle` |
| 10 | `fix/merge-gaps-docker-ci` | `60186e8` | `9af5ccf`（integration/phase2-merge） | 1 | 5 files, +53 / -6 | `fix-merge-gaps-docker-ci.bundle` / `.patch` |
| 11 | `feat/v1.1-personalization-p0-core` | `5322da7` | `60186e8`（fix/merge-gaps-docker-ci） | 4（`d093179`、`1004598`、`ba85ede`、`5322da7`） | 63 files, +5240 / -635 | `feat-v1.1-personalization-p0-core.bundle` / `.patch` |
| 12 | `feat/v1.1-personalization-p0-mobile` | `0c980a2` | `5322da7`（p0-core） | 1 | 21 files, +2885 / -48 | `feat-v1.1-personalization-p0-mobile.bundle` / `.patch` |

> 说明：PR3–PR9 为线性堆叠（每个分支的父提交就是上一个 PR 的 head）；PR5 含 3 个提交，必须保留其祖先关系；PR1 与 PR2 都直接基于 `main`；PR11 基于 `60186e8`（4 个提交），PR12 基于 `5322da7`（1 个提交）。PR11/PR12 包含迁移 `0006_v1_1_p0_personalization.sql`、`0007_v1_1_p1_personalization.sql`，合并后共 7 个迁移。完整 SHA 见文末附录。

---

# 一、12 个 PR 说明（标题与正文可直接粘贴）

## PR 1 · `chore/ci-docker-baseline`

**PR 标题**：`chore(ci): add GitHub Actions gate and container images for server and web`

**PR 正文**：

### 变更摘要
为 monorepo 增加最小可用的 CI 门禁与 server / web 容器镜像：push / PR 到 `main` 时执行 `pnpm install --frozen-lockfile`、`pnpm check`、`pnpm build`；提供 Node 22 Alpine 多阶段镜像、`.dockerignore` 与 README 构建/运行说明。本 PR 不改任何业务代码与契约。

### 关键改动
- `.github/workflows/ci.yml`：触发条件 `push` / `pull_request` → `main`；`concurrency` 取消同 ref 旧构建；`permissions: contents: read`；pnpm 10.12.4 + Node 22 + pnpm 缓存；`install → check → build` 三步门禁。
- `apps/server/Dockerfile`：多阶段（deps → build → runtime），`pnpm --filter @yai/server build` + `pnpm --filter @yai/server deploy --prod --legacy /out`；运行时 `node:22-alpine`、非 root `node` 用户、`HEALTHCHECK` 访问 `/healthz`、`CMD ["node", "dist/index.js"]`。
- `apps/web/Dockerfile`：多阶段构建 Next.js，`NEXT_PUBLIC_API_BASE_URL` 作为构建参数内联；运行时复制 `.next`、`next.config.ts` 与生产依赖，`next start -H 0.0.0.0 -p 3000`，`HEALTHCHECK` 访问 `/`。
- `.dockerignore`：排除 `.git`、依赖与构建产物（`node_modules` / `dist` / `.next` / `.expo`）、`.env*`、日志、覆盖率与 `.github`，防止密钥与本地文件进入构建上下文。
- `README.md`：新增容器镜像构建/运行示例与 CI 说明。

### 测试计划与已验证结果
- **本次复核（2026-12-25，无 Docker 环境）**：在 `5eee39f` 执行 `pnpm check` 退出码 0——4 个包 typecheck 通过；`packages/shared` 14 个单测、`apps/server` 10 个单测全部通过。
- **本次复核构建**：`pnpm build` 在最终提交 `60186e8` 上验证通过（tsup 产出 `dist/index.js` 与 `dist/migrate-cli.js`，Next.js 构建成功）。
- **待验证**：
  - `docker build -f apps/server/Dockerfile -t yai-server:local .` 与 `docker build -f apps/web/Dockerfile ...`（本环境无 Docker 守护进程，未实际构建/运行）。
  - GitHub Actions 首次实际运行（工作流尚未在 GitHub 上触发过）。
  - 容器健康检查、非 root 运行、Web `/s/[token]` 在容器内的渲染。

### 风险与已知缺口
- **CI 触发范围窄**：`on.pull_request.branches: [main]` 只对目标为 `main` 的 PR 生效；堆叠 PR 若以 feature 分支为 base 不会触发 CI（见合并清单「堆叠 PR 策略」）。
- **镜像尚不含数据库迁移能力**：本阶段服务端仍可用内存实现启动；PR2 合并后服务端启动要求 `DATABASE_URL`，而本 PR 的镜像未内置 `migrations/` 与迁移入口，需由 PR10 补齐（`node dist/migrate-cli.js`）。
- **运行时目录权限**：runtime 阶段为非 root `node` 用户，`/app` 由镜像创建；PR5 起默认本地存储 `<cwd>/data/storage` 需要可写卷或显式 `YAI_STORAGE_DIR`。
- **`NEXT_PUBLIC_API_BASE_URL` 为构建期内联**：更换后端地址需重新构建 Web 镜像。
- **Docker 构建未在本环境实测**：属于合并前应在 CI/有 Docker 的机器补验项。

### 依赖与 base 建议
- **base**：`main`（`e77799c`），独立 PR，建议第 1 个合并。
- **依赖**：无业务依赖；后续 PR2–PR10 均受益于其 CI 门禁。其 README 新增的「容器镜像 / CI」段落会在第 7 步与 `feat/phase2-iap-accounts` 的「IAP 默认…」段落产生冲突，已在合并清单给出处理方式。
- **注意**：`/home/trae/yai-agent/patches/` 中无此分支 bundle，远端 `origin/chore/ci-docker-baseline` 存在（`5eee39f`）；亦包含在 `integration-phase2-merge.bundle` 中。

---

## PR 2 · `feat/phase2-postgres-persistence`

**PR 标题**：`feat(server): add PostgreSQL persistence layer for Phase 2`

**PR 正文**：

### 变更摘要
将服务端数据层从进程内存切换为 PostgreSQL：新增初始迁移、连接池、迁移执行器与仓储接口/Postgres 实现；额度账户与账本、分享、会话、消息、产物、附件、文档块、用户、订阅全部落库；对话路由在发送前/完成后写入会话与消息；服务端不再内置内存仓储（仅测试替身保留）。

### 关键改动
- `apps/server/migrations/0001_init.sql`：`CREATE EXTENSION IF NOT EXISTS vector`；建表 `users`、`sessions`、`messages`、`artifacts`、`attachments`、`document_chunks`（`embedding vector`）、`quota_accounts`、`quota_ledger`、`shares`、`subscriptions` 及排序/归属索引；`quota_ledger.delta` 表示已用点数增量（`estimate` / `charge` / `stop` / `failure` / `adjust` / `refund`）。
- 数据访问层：`src/db/pool.ts`、`src/db/sql.ts`、`src/db/migrate.ts`（`schema_migrations` 记录 + `pg_advisory_lock` + 事务执行）、`src/db/migrate-cli.ts`；`src/db/repositories/types.ts` 定义仓储接口，`src/db/repositories/postgres/*` 提供 users / sessions / messages / artifacts / attachments / document-chunks / quota / shares / subscriptions 实现。
- `src/app.ts`：`buildApp` 未注入 `repositories` 时按 `DATABASE_URL` 创建连接池并注册 `onClose` 释放；缺少 `DATABASE_URL` 启动即报错；新增 `ConversationService` 并注入 chat 路由。
- 业务改造：
  - `QuotaService` 改为仓储驱动，发送前写 `estimate` 流水，实扣在事务内加行锁并封顶剩余额度，失败写 0 扣 `failure`，支持 `stop` / `adjust` 与跨月周期重置。
  - `ConversationService`：每智能体独立会话、`regenerateOf` 不重复插入用户消息；助手消息保存模型标注、步骤、来源、产物引用、用量与结束原因。
  - `ShareService`：持久化 token / 归属用户 / 白名单快照 / `revoked_at` / `expires_at`，撤销或过期返回 410。
- 配置与脚本：`.env.example` 增加 `DATABASE_URL`、`DATABASE_SSL`、`DATABASE_POOL_MAX`、`DATABASE_IDLE_TIMEOUT_MS`、`DATABASE_CONNECTION_TIMEOUT_MS`、`TEST_DATABASE_URL`；根 `package.json` 与 `@yai/server` 增加 `db:migrate`；依赖新增 `pg` / `@types/pg`。
- 测试与文档：新增 `test/postgres.integration.test.ts`（6 个 PG 集成用例）、`test/helpers/in-memory-repositories.ts` 测试替身；更新 `app.test.ts`、README、`.env.example`、`docs/IMPLEMENTATION-BOUNDARIES.md`。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：`packages/shared` 14 个单测、`apps/server` 10 个单测；Postgres 集成测试 6 个（迁移幂等、额度账本/确认/封顶/跨月重置/套餐调整、分享持久化/撤销/过期、会话/消息/附件/文档块（pgvector）/产物/订阅、真实 Postgres 端到端 SSE 与跨进程分享读取、跨用户会话拒绝）；真实 HTTP 冒烟（`/healthz`、`/api/v1/chat/stream`、分享与 Web 只读页）。
- **本次复核（无 PG 环境）**：在 `152776c` 执行 `pnpm check` 退出码 0——`packages/shared` 14 passed；`apps/server` 10 passed + 6 skipped（`postgres.integration.test.ts` 因未设置 `TEST_DATABASE_URL` 跳过）；4 包 typecheck 通过。
- **补验命令**：
  ```bash
  docker run -d --name yai-pg -p 5432:5432 \
    -e POSTGRES_USER=yai -e POSTGRES_PASSWORD=yai -e POSTGRES_DB=yai \
    pgvector/pgvector:pg16
  docker exec yai-pg psql -U yai -d postgres -c 'CREATE DATABASE yai_test'
  DATABASE_URL=postgres://yai:yai@localhost:5432/yai pnpm db:migrate
  TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test
  ```
- 说明：PG 集成测试的 `beforeEach` 会 `TRUNCATE` 测试库所有业务表，必须使用独立 `yai_test`。

### 风险与已知缺口
- **运行时破坏性变化**：服务端从「零依赖内存」变为「必须提供 `DATABASE_URL`」；部署/本地启动必须先建库、执行 `pnpm db:migrate`。
- **扩展依赖**：`0001_init.sql` 会执行 `CREATE EXTENSION IF NOT EXISTS vector`，需要 PostgreSQL 16+、pgvector 可用且迁移账号有建扩展权限（托管库通常需先预建扩展或使用高权限账号）。
- **无回滚迁移**：迁移只向前，不提供 down 脚本；上线前需备份，回滚以备份恢复为主。
- **身份仍为占位**：`x-user-id` 仍可自报身份，首次出现的用户会按需 `ensure` 占位用户；分享尚未做登录与归属鉴权（由 PR3 修复）。
- **未完成项**：Redis 限流/任务队列、对象存储、真实检索/文档管线、登录与游客额度均在后续 PR。
- **索引草案**：`document_chunks.embedding` 为不定维 `vector`，暂无向量索引（后续 ADR-0002 说明）。

### 依赖与 base 建议
- **base**：`main`（`e77799c`），可紧跟 PR1 合并（两者无代码依赖；模拟合并无冲突）。
- **依赖**：PR3–PR9 全部依赖本 PR 的迁移执行器与 Postgres 仓储；之后不得将本 PR 从栈中单独摘除。
- **注意**：patches 目录无 bundle，远端 `origin/feat/phase2-postgres-persistence` 存在（`152776c`）；亦包含在 `integration-phase2-merge.bundle` 中。

---

## PR 3 · `feat/phase2-auth-shares`

**PR 标题**：`feat(server): add verification-code auth and share ownership checks`

**PR 正文**：

### 变更摘要
用验证码登录 + Bearer 会话令牌替换 `x-user-id` 占位身份，并为分享创建/撤销增加登录与归属校验；新增认证迁移、会话令牌轮换/登出、进程内防刷限流、`@yai/shared` 认证契约与 401/403/429 错误语义。依赖 PR2 的 Postgres 仓储。

### 关键改动
- **迁移 `0002_auth.sql`**：`auth_codes`（只存 HMAC-SHA256 摘要、过期、尝试次数、消费时间）、`auth_sessions`（access / refresh 只存 SHA-256 摘要、过期时间、`revoked_at`）。
- **共享契约 `packages/shared/src/auth.ts`**：`AuthCodeRequestSchema` / `AuthVerifyRequestSchema` / `AuthRefreshRequestSchema` 全部 `strictObject`（额外字段 400）；手机号/邮箱格式校验定位到 `target`；`AuthUser`、`AuthCodeResponse`、`AuthSessionResponse`；`ERROR_CODES` 增加 401/403、`AUTH_CODE_INVALID`、`RATE_LIMITED`。
- **`AuthService`**（`src/modules/auth/auth.service.ts`）：
  - 6 位数字验证码，默认 5 分钟有效；同一身份重新发送旧码作废；只存 HMAC 摘要；邮箱转小写、手机号 trim；单码默认 5 次错误作废。
  - access token（256-bit 随机，默认 2 小时）+ refresh token（256-bit 随机，默认 30 天），只存摘要；`refresh` 轮换两枚令牌并立即作废旧令牌；`logout` 写 `revoked_at` 使两枚令牌同时失效。
  - 首次验证按 phone/email 幂等创建 `usr_<uuid>`，重复登录复用。
  - 防刷（进程内滑动窗口）：发送冷却 60s、每身份 5 次/小时、每 IP 20 次/小时、校验每 IP 20 次/15 分钟；触发返回 429 + `Retry-After` 与 `details.retryAfterSeconds`。
  - 验证码发送通道为可插拔 `VerificationCodeSender`，当前默认 noop；非生产返回 `devCode`，生产不返回；生产启动强制显式 `AUTH_CODE_SECRET`。
- **路由与鉴权**：新增 `routes/auth.ts`（`POST /api/v1/auth/code|verify|refresh|logout`）；`lib/user.ts` 改为只接受 `Authorization: Bearer`；`/quota`、`/chat/stream`、`/shares` 等受保护接口统一 401；分享创建记录归属用户，撤销仅创建者（非本人 403、不存在 404、重复撤销幂等）。
- **配置/文档/测试**：`.env.example` 增加 `AUTH_*`；README、`IMPLEMENTATION-BOUNDARIES` 更新接口表与红线；测试新增 `auth.service.test.ts`（8 个）、`packages/shared/test/auth.test.ts`（3 个），扩展 `app.test.ts`（路由 14 个）、`postgres.integration.test.ts`（7 个）、in-memory 测试替身。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：`shared` 17 个单测（BYOK 14 + 认证契约 3）；`server` 24 个单测（路由 14 + AuthService 8 + 上游网关映射 2）；Postgres 集成 7 个（含认证持久化、刷新轮换、登出、过期）；真实 HTTP 冒烟：验证码登录 → Bearer 调 `/quota`、`/chat/stream`（中途断开按部分扣费）、`/shares` 创建/公开读取/非本人 403/撤销 410、Web `/s/[token]` 渲染。
- **本次复核（无 PG 环境）**：在 `89ca9b6` 执行 `pnpm check` 退出码 0——`shared` 17 passed；`server` 24 passed + 7 skipped；typecheck 通过。
- **补验命令**：先执行 PR2 的 `db:migrate`，再 `TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test`；并用 `curl` 验证 `auth/code → verify → refresh → logout` 与 401/403/429。

### 风险与已知缺口
- **未接入真实短信/邮件通道**：默认 noop，仅靠非生产 `devCode` 联调；生产上线前必须实现 `VerificationCodeSender`。
- **限流为单实例内存**：重启清零、多实例不共享，生产多实例前需切换 Redis；IP 取 Fastify `request.ip`，反代后需配置代理信任，否则限流维度失真。
- **无后台清理**：过期验证码/会话无定时清理任务（依赖查询过滤）。
- **接口破坏性变化**：所有受保护接口改为必须登录，旧 `x-user-id` 客户端会 401；移动端适配在 PR6 完成，因此本 PR 不能作为可独立发布的线上版本。
- **游客场景未覆盖**：未登录用户暂无任何可用对话路径（PR7 补游客 1 次体验）。
- **账号合并 TBD**：手机号与邮箱账号仍不合并（ADR-0001 既有的待决项）。

### 依赖与 base 建议
- **base**：`feat/phase2-postgres-persistence`（PR2）；PR2 合并后把 base 改为 `main`，以 merge commit 合并。
- **依赖**：强依赖 PR2（`users`、仓储、迁移执行器）。PR4–PR9 均以本 PR 的 Bearer 鉴权为前提。

---

## PR 4 · `feat/phase2-upstream-gateway`

**PR 标题**：`feat(server): wire real upstream model gateway with resilient streaming`

**PR 正文**：

### 变更摘要
把 `YAI_MODEL_MODE=upstream` 从占位实现升级为可用网关：调用 OpenAI 兼容的 YAI 云 / 合规 API 网关，支持 SSE 流式解析、usage→额度换算、首包与流空闲超时、首个 delta 前指数退避重试（遵守 `Retry-After`）、错误统一映射 502 `UPSTREAM_ERROR`（不泄漏上游响应体）、客户端中止/停止的安全结算。`mock` 模式保持零外部依赖。

### 关键改动
- **配置校验（`src/env.ts`）**：`YAI_MODEL_MODE=upstream` 时 `YAI_CLOUD_BASE_URL / API_KEY / MODEL_FAST / MODEL_DEEP` 任一缺失或空白启动失败；Base URL 禁止内嵌凭证，非本地必须 HTTPS，生产一律 HTTPS（仅非生产本地 mock 允许 `http://127.0.0.1|localhost`）；新增 `YAI_UPSTREAM_TIMEOUT_MS`（默认 15000）、`YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS`（60000）、`YAI_UPSTREAM_MAX_RETRIES`（2，0–5）、`YAI_UPSTREAM_RETRY_BASE_DELAY_MS`（300）、`YAI_UPSTREAM_RETRY_MAX_DELAY_MS`（5000）。
- **`UpstreamModelGateway`（`src/modules/models/upstream-gateway.ts`）**：
  - 请求 `POST {baseUrl}/chat/completions`，`Authorization: Bearer`、`Accept: text/event-stream`、`redirect: 'error'`，请求体 `{ model, messages, stream: true, stream_options: { include_usage: true } }`；`builtin-fast/deep` 映射 `YAI_CLOUD_MODEL_*`，对客户端不暴露上游模型名。
  - SSE 复用 `consumeSseStream`（新增 `onActivity` 回调用于心跳刷新空闲超时）；支持 `delta.content` 字符串/片段数组、`usage` 的 `prompt_tokens/completion_tokens` 与 `input_tokens/output_tokens` 别名；忽略无法解析的分块；流内 `error`、`application/json` 非流式响应、空/不可解析流统一报错。
  - 错误映射：401/403/400/404/422/非流式 → `retryable=false`；网络错误、响应头超时、408、429、5xx → `retryable=true`；统一 `UPSTREAM_ERROR`（502 / SSE error），不记录上游响应体，动作 `retry` / `use_own_model`。
  - 超时与重试：仅首个 delta 输出前重试（指数退避，`Retry-After` 上限受 `YAI_UPSTREAM_RETRY_MAX_DELAY_MS` 约束）；已输出 delta 后不再重试；客户端 abort 立即中止不重试；已收到 usage 后中止按已用 token 结算。
  - 额度：有 usage 时 `max(1, ceil((inputTokens+outputTokens)/1000 × 档位费率))`；无 usage 按 1 点；失败 0 扣。
- **周边**：`errors.ts` 增加 `retryable` 与 `getAbortQuota`；`AgentRuntime` 错误事件透传 `retryable`、停止时按 usage 部分结算；`create-gateway.ts` 注入新参数；`packages/shared/src/byok.ts` 的 `consumeSseStream` 增加可选 `onActivity`（向后兼容）。
- **测试/文档**：`upstream-gateway.test.ts`（12）、`upstream.integration.test.ts`（4，本地 Node HTTP mock upstream 真实 SSE）、`env.test.ts`（5）、`app.test.ts` 补充；更新 `.env.example`、README、`IMPLEMENTATION-BOUNDARIES`（2.4.1）。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：`shared` 18 个单测；`server` 43 个单测（含上游网关 12、本地 mock upstream 集成 4、环境 5）；Postgres 集成 7 个（无 `TEST_DATABASE_URL` 时跳过）；本地 mock upstream 冒烟覆盖请求头/模型映射、SSE delta、usage 入账、503 重试、5xx 耗尽 0 扣、客户端中止 stopped/部分扣费。
- **本次复核（无 PG 环境）**：在 `00ef4ce` 执行 `pnpm check` 退出码 0——`shared` 18 passed；`server` 43 passed + 7 skipped；typecheck 通过。
- **补验命令**：`pnpm --filter @yai/server test -- upstream-gateway upstream.integration`；有真实凭据时设置 `YAI_MODEL_MODE=upstream` 与 `YAI_CLOUD_*` 后做一次真实对话。

### 风险与已知缺口
- **真实上游未联调**：`YAI_CLOUD_*` 真实凭据、厂商协议差异、限流/配额告警、生产 HTTPS 端点均待环境提供后验证；当前仅本地 mock upstream 验证协议与容错。
- **上游兼容假设**：要求上游支持 `stream_options.include_usage`；不支持时可能报错或返回预算外行为（无 usage 时按 1 点结算）。
- **仅 `general` 可用**：此时 `research` / `document` 在 `upstream` 模式仍返回 `AGENT_NOT_IMPLEMENTED`（PR5 补齐）。
- **重试语义限制**：已输出 delta 后不重试（避免重复内容），长流中途失败只能由用户重试；流空闲超时默认 60s 可能偏短/偏长，需按上游实测调整。
- **护栏未完成**：尚未实现网关级并发控制、预算告警、熔断与模型降级（ADR-0001 提到的后续项）。

### 依赖与 base 建议
- **base**：`feat/phase2-auth-shares`（PR3）；PR3 合并后把 base 改为 `main`。
- **依赖**：PR3（Bearer 鉴权与 Postgres 持久化集成测试）与 PR2；PR5 的 upstream 运行时分支依赖本 PR 的网关与 `getAbortQuota`。

---

## PR 5 · `feat/phase2-research-documents`

**PR 标题**：`feat(server): implement real research retrieval and document pipelines`

**PR 正文**：

### 变更摘要
实现研究助手与文档助手的真实服务端管线：研究检索（mock / Tavily / SearXNG）+ 安全抓取 + ≥5 来源校验 + 提示注入清洗 + 引用校验 + 产物 MD/PDF 导出；文档上传预签名、解析（PDF/Word/TXT）、分页/段落分块、embedding、pgvector 检索、真实页码/段落引用与无依据拒答。默认 mock provider 零外部依赖可跑，真实 provider 通过环境变量切换。新增 ADR-0002。

### 关键改动
- **迁移 `0003_documents_research.sql`**：`attachments` 增加 `page_count / chunk_count / error`；`artifacts` 增加 `content`（Markdown 源文）；`document_chunks` 增加 `ordinal`（稳定顺序）；暂不建向量索引。
- **研究管线（`src/modules/research/*`）**：
  - `SearchProvider`：`MockSearchProvider`（本地语料）、`TavilySearchProvider`、`SearxngSearchProvider`；`ContentFetcher`：`MockContentFetcher` / `HttpContentFetcher`。
  - 安全抓取：仅 http(s)、禁止 URL 内嵌凭证、DNS 解析后校验私有/本机地址、`redirect: manual` 逐跳校验、超时/最大字节/最大跳数限制；生产禁止 `YAI_ALLOW_PRIVATE_FETCH=true`。
  - `source-guard`：去重与有效性校验；中英文提示注入句剔除；不可信来源以 JSON + `<untrusted_sources>` 标记注入模型上下文；引用 `[n]` 越界移除，正文无有效引用时补证据摘录并以服务端重建来源列表。
  - `ResearchService.collect`：默认最少 5、最多 8 个来源；来源不足返回 `INSUFFICIENT_SOURCES`、检索全失败 `SEARCH_FAILED`，不产出报告与产物且 0 扣费。
- **文档管线（`src/modules/documents/*`）**：
  - 上传流程：`POST /api/v1/uploads/presign`（Bearer，strict 白名单；仅 PDF / Word（.doc/.docx）/ TXT，≤20MB，扩展名与 MIME 匹配；创建 `indexing` 附件并返回 HMAC 签名限时 PUT URL）→ `PUT /api/v1/uploads/:id/content`（凭签名直传字节，不依赖登录态；校验大小/类型一致）→ `POST /api/v1/uploads/:id/complete`（Bearer + 归属；解析→分块→embedding→写 `document_chunks`，成功 `ready`，失败 `failed` 可重试）。
  - 解析与分块：PDF 用 `unpdf` 逐页提取（真实 1-based 页码，不跨页合并）；DOCX 用 `jszip` 解析 `word/document.xml` 按段落；DOC 用 `word-extractor`；TXT 按空行/行分段；默认分块 800 字符、重叠 100，不跨页/不跨解析块，`quote` 必须是分块原文精确子串。
  - Embedding：`MockEmbeddingProvider`（确定性哈希向量，默认 384 维）与 `OpenAICompatibleEmbeddingProvider`（`POST {base}/embeddings`，支持鉴权/批量/顺序/维度/超时/abort/错误映射）；`pgvector` 余弦距离检索，`top_k=5`，距离阈值 0=auto（mock 0.92 / 外部 0.45）。
  - 回答与拒答：文件范围优先 `attachmentIds`（校验归属），否则回退当前会话附件；无文件引导添加；索引失败/未完成返回 `DOCUMENT_NOT_READY`；无检索命中则 `refused` 且无 sources，仍记录实际消耗；引用含 `attachmentId` + 真实 `page`/`paragraph` + `quote`。
- **产物与存储**：`ArtifactService` 落库 Markdown 源文并写存储；`POST /api/v1/artifacts/:id/export?format=md|pdf`（Bearer + 归属，完成后才可导出；MD 与 PDF 同源；PDF 用 `pdfkit`，CJK 字体按 `YAI_PDF_FONT_PATH` → 系统 Noto/文泉驿 → Helvetica 回退）；`ObjectStorage` 抽象 + 本地磁盘驱动（默认 `<cwd>/data/storage`，已加入 `.gitignore`；S3 驱动待接入）。
- **路由与共享契约**：新增 `routes/uploads.ts`、`routes/documents.ts`、`routes/artifacts.ts`；`app.ts` 注册 buffer content-type parser、CORS 允许 `PUT`、413 `FILE_TOO_LARGE` 统一信封、可注入 storage/embedding/search/fetcher；`packages/shared/src/documents.ts` 上传/文档契约与 MIME/扩展名白名单；`Source` 增加 `paragraph`、`attachmentId`；新增错误码（`INSUFFICIENT_SOURCES` / `SEARCH_FAILED` / `UNSUPPORTED_FILE_TYPE` / `FILE_TOO_LARGE` / `UPLOAD_INVALID` / `INDEXING_FAILED` / `DOCUMENT_NOT_READY` / `ATTACHMENT_NOT_FOUND` / `ARTIFACT_NOT_FOUND` / `ARTIFACT_NOT_READY`）。
- **配置**：`.env.example` 新增 `STORAGE_DRIVER`、`YAI_STORAGE_DIR`、`PUBLIC_API_BASE_URL`、`YAI_UPLOAD_URL_TTL_SECONDS`、`YAI_EMBEDDING_*`、`YAI_SEARCH_*`、`YAI_FETCH_*`、`YAI_ALLOW_PRIVATE_FETCH`、`YAI_RESEARCH_*`、`YAI_DOCUMENT_TOP_K`、`YAI_DOCUMENT_MAX_DISTANCE`、`YAI_CHUNK_*`、`YAI_PDF_FONT_PATH`；新增依赖 `unpdf`、`jszip`、`word-extractor`、`pdfkit`、`@types/pdfkit`。
- **文档与测试**：新增 `docs/ADR-0002-research-document-pipeline.md`；更新 ADR-0001 两处待决项、README、边界说明、`.env.example`、`.gitignore`；新增/扩展测试 `research-pipeline.test.ts`（6）、`document-pipeline.test.ts`（9）、`source-guard.test.ts`（6）、`external-providers.test.ts`（6）、`postgres.integration.test.ts`（8 个，含 pgvector 端到端）、`packages/shared/test/documents.test.ts`（3）、`env.test.ts`（9）、`upstream.integration.test.ts` 补充。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：
  - `packages/shared` 21 个单测；`apps/server` 74 个单测 + 8 个 Postgres 集成测试；**2026-12-25 本地 PostgreSQL 17 + pgvector 0.8 实测 82 个全部通过**。
  - 真实 HTTP 冒烟（PG 17 + pgvector 0.8 + 构建产物 `dist/index.js`）：验证码登录 → 预签名上传 TXT → `complete` 索引 3 个分块 → 文档问答（2 条真实段落引用、精确 quote、`usage.quotaCharged=6`）→ 无依据拒答（`refused` 且无 sources）→ 研究任务（6 个来源、产物 MD、`quotaCharged=8`）→ 导出 MD（1456 字节）与 PDF（`%PDF-`，100110 字节）。
  - 外部 provider 以本地 HTTP 替身验证协议、错误映射、超时与中止。
- **本次复核（无 PG 环境）**：在 `1719793` 执行 `pnpm check` 退出码 0——`shared` 21 passed；`server` 74 passed + 8 skipped；typecheck 通过。
- **补验命令**：按 PR2 启动 PG，执行 `DATABASE_URL=... pnpm db:migrate`，然后 `TEST_DATABASE_URL=... pnpm --filter @yai/server test`（需含 0003 迁移与 pgvector 扩展）。
- **本次未复跑**：真实 HTTP 冒烟与真实凭据 provider 联调。

### 风险与已知缺口
- **真实外部依赖未联调**：Tavily / SearXNG / OpenAI 兼容 embedding / 上游模型在真实凭据下的兼容性与生成质量未验证（仅本地 HTTP 替身与注入替身覆盖）。
- **对象存储仅本地磁盘**：S3 兼容驱动未实现；容器/多副本部署需共享卷或后续补 S3；本地存储目录需可写（配合 PR1 非 root 镜像需挂卷或设置 `YAI_STORAGE_DIR`）。
- **PDF 中文字体**：`pdfkit` 依赖系统 CJK 字体；精简容器（如 `node:22-alpine`）默认无字体，会回退 Helvetica 导致中文无法正确渲染，需挂载/安装字体并设置 `YAI_PDF_FONT_PATH`。
- **检索与解析边界**：不建向量索引（固定 embedding 维度后再评估 ivfflat/hnsw，当前顺序扫描）；扫描件 PDF 无 OCR；Word 解析为 XML 级简化实现，复杂版式可能失真；分块不跨页/不跨段，超长表格可能被切分。
- **安全边界**：SSRF 防护为「DNS 解析后校验 + 手动重定向逐跳校验」，对 DNS rebinding 的更高强度防护有限；提示注入清洗为句级启发式，不能保证 100% 拦截，仍需依赖「来源不可信」标记；`AUTH_CODE_SECRET` 同时用于上传 URL 签名，轮换会导致未使用上传链接失效。
- **ADR-0002 状态**：文档标注「待架构师评审确认」，合并前建议架构师确认 provider / 分块 / 引用 / 导出决策。
- **依赖增加**：`unpdf`、`jszip`、`word-extractor`、`pdfkit` 带来原生/运行时体积变化，需在镜像中确认可用（尤其 `word-extractor` 与字体目录）。

### 依赖与 base 建议
- **base**：`feat/phase2-upstream-gateway`（PR4）；PR4 合并后把 base 改为 `main`。
- **依赖**：强依赖 PR4（upstream 模式运行分支与网关）、PR3（鉴权）、PR2（仓储与迁移）。本 PR 含 3 个提交（`1b5dbc1` 实现 → `0b51c19` 测试 → `1719793` 文档），合并时保留 3 个提交或确认后整体合并，但不要用 squash 破坏 PR6 的祖先关系。
- **对后续的影响**：PR6–PR9 的移动端上传/文档/导出、研究产物与分享隐藏附件均依赖本 PR 的接口与契约。

---

## PR 6 · `feat/phase2-mobile-pages`

**PR 标题**：`feat(mobile): implement full Phase 2 mobile pages, auth, sessions and data controls`

**PR 正文**：

### 变更摘要
把 Expo 移动端从脚手架升级为完整 Phase 2 页面与交互：启动 / 登录 / 对话 / 智能体 / 模型 / 配置自有模型 / 我的 6+1 页面与模型、智能体、升级、额度不足、会话、引用定位、产物预览、确认对话框等浮层；接入验证码登录（401 自动 refresh）、独立会话与模型切换、BYOK 配置/测试/保存/删除、额度展示与浮层、文档上传与引用定位、研究产物预览/MD/PDF 导出、数据导出与删除全部本地数据。新增 `docs/MOBILE-APP.md`、vitest 测试与 36 个单测。

### 关键改动
- **页面与组件**：`src/screens/LaunchScreen / LoginScreen / ChatScreen / AgentsScreen / ModelsScreen / ConfigScreen / MeScreen`；`src/components/ui.tsx / sheets.tsx / MessageItem.tsx / MarkdownText.tsx`；`App.tsx` 根组件（页面切换、底部导航、浮层挂载）。
- **纯逻辑与状态**：`src/core/state.ts`（每智能体独立会话、多会话、模型切换系统提示与旧标注保留、SSE 事件归约、停止/拒答/失败、重新生成不重复用户消息、删除模型回退、`normalizeState` 白名单归一化）、`models.ts / quota.ts / format.ts / attachments.ts / authSession.ts / export.ts / history.ts / ids.ts`。
- **API 客户端**：`src/api/serverClient.ts`（Bearer + 401 单次 refresh 重试、`strict` 入参校验、SSE 契约校验、402 额度信封与 `actions`、abort 返回已停止、上传 presign / PUT 直传不带登录令牌 / complete、文档列表/详情、产物导出与 UTF-8 文件名解析）；`src/api/errors.ts`。
- **交互规则**：配置表单状态机（idle→draft→testing→success/error；编辑清结果、测试中忽略重复点击、仅 success 可保存；已保存模型不回显明文 Key）；BYOK 仅经 `directClient` 设备直连；失败只给重试/编辑/切换内置，不自动回退/扣费；研究与文档在自有/本地模型下发送前显式确认切换内置并展示预估；文档上传本机拦截格式与 ≤20MB；引用按 `attachmentId + chunkId` 拉取真实分块定位；导出包白名单构造且永不含 `apiKey`；删除全部本地数据二次确认并清除 Key 与登录令牌。
- **存储与安全**：`security/sessionStore.ts`（登录会话存 Keychain/Keystore `yai.auth.session`，不写 AsyncStorage）；`storage/localStore.ts`（AsyncStorage `yai.mobile.state.v1`，保存前白名单归一化）；新增依赖 `@react-native-async-storage/async-storage`、`expo-clipboard`、`expo-document-picker`、`expo-file-system`、`expo-sharing`、`vitest`；`app.json` 增加 `expo-sharing` 插件；`tsconfig` 纳入 `test`。
- **测试与文档**：`apps/mobile/test/core.test.ts`（19）、`serverClient.test.ts`（17）、`vitest.config.mts`；`README.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`（17 条 AC 状态大量更新）、新增 `docs/MOBILE-APP.md`。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：
  - `pnpm --filter @yai/mobile typecheck` 通过；**36 个单测通过**（core 19 + serverClient 17）。
  - `npx expo export --platform ios|android` 均成功（771 / 769 modules）。
  - 真实服务端联调冒烟（`buildApp` + 内存仓储，移动端 `ServerClient` + Node `fetch`）：验证码登录 → 额度 → 通用 SSE → TXT 上传/索引 → 文档问答（真实段落引用 + 分块定位）→ 研究（6 来源 + 产物）→ MD/PDF 导出 → 登出后 401 全链路通过。
- **本次复核**：在 `2d75b57` 执行 `pnpm check` 退出码 0——`shared` 21 passed；`mobile` 36 passed（2 个测试文件）；`server` 74 passed + 8 skipped；typecheck 通过。本次未重跑 `expo export`。
- **未执行/环境限制**：无 iOS / Android 模拟器或真机，未做 UI 交互验收；Keychain/Keystore 真实读写、系统文件选择、系统分享/剪贴板、`expo/fetch` 原生流式中止、Android 局域网明文配置仅通过 typecheck/打包/注入 fetch 单测验证。

### 风险与已知缺口
- **设备运行时未验证**：Keychain/Keystore、`expo-document-picker` / `expo-file-system`、`expo-sharing` / `expo-clipboard`、`Linking`、原生流式 abort、Android cleartext（需 network security config 限定私有网段）均待真机验收；AC-A01~A05、B01~B08、C01~C02、C04 的逐条真机验收未完成。
- **服务端接口缺口（当时）**：会话 GET/PATCH/DELETE、分享列表、额度流水、订阅/IAP 接口未提供，历史仅「本机持久化 + 对话写入云端」（PR7/8 补齐）；游客 1 次对话未实现（PR7）；IAP 为占位（PR7）。
- **分享**：仅预留服务入口，移动端消息分享/图片分享未实现（PR8/9 补整段/单条与隐藏附件，图片仍缺）。
- **附件删除**：服务端无删除附件接口，移动端「移除」仅移出当前会话范围，不删服务端对象。
- **工程风险**：`useAppController.ts`（约 1300 行）与 `core/state.ts`（约 830 行）体量大，后续 PR 多次叠加修改，回归主要依赖单测与打包；视觉为最小可用实现，未做深色模式/无障碍/动效。

### 依赖与 base 建议
- **base**：`feat/phase2-research-documents`（PR5）；PR5 合并后把 base 改为 `main`。
- **依赖**：依赖 PR5（研究/文档/导出接口与 shared 契约）、PR3（登录与 Bearer）、PR2（持久化）；PR7–PR9 的移动端改动全部建立在本 PR 之上。

---

## PR 7 · `feat/phase2-iap-accounts`

**PR 标题**：`feat(account): implement IAP subscriptions, guest trial and account sync`

**PR 正文**：

### 变更摘要
实现 Phase 2 第 5 项账号能力（服务端 + 移动端接入）：IAP 收据校验（Apple `verifyReceipt` / Google `subscriptionsv2` / 本地 mock provider）、恢复购买、Pro 权益与额度幂等更新/到期降级、游客 1 次内置通用对话（原子扣减、不建账号资产）、会话云同步 CRUD/消息、我的分享列表、额度流水；移动端接入游客首聊、模拟购买/恢复购买/Pro 有效期展示。新增迁移 `0004_iap_account.sql`。

### 关键改动
- **迁移 `0004_iap_account.sql`**：`guest_sessions`（`token_hash` 唯一、`remaining_chats` 默认 1、`expires_at`）；订阅复用 `0001` 的 `subscriptions` 表（唯一 `(provider, original_transaction_id)`）。
- **共享契约**：`packages/shared/src/subscriptions.ts`（`SubscriptionVerifyRequestSchema` / `RestoreRequestSchema` 按 provider 判别的 `strictObject`、`SubscriptionSummary/Entitlement/Response`、`mock_iap:` 编解码与 `PRO_PRODUCT_IDS`）、`account.ts`（游客会话、额度流水、会话云同步请求/响应类型）、`share.ts`（`ShareListResponse`）、`chat.ts`（`GUEST_CHAT_EXHAUSTED`、订阅错误码、`QuotaLedgerReasonSchema`）。
- **IAP provider 层（`src/modules/subscriptions/*`）**：
  - `apple-iap-provider.ts`：`verifyReceipt` 协议（`receipt-data` + 共享密钥 + `exclude-old-transactions`；21007 沙箱回退、可选 bundle id 校验、解析 `latest_receipt_info` 取最新到期交易、`cancellation_date_ms` 视为 revoked、21006 视为 expired；状态码映射）。
  - `google-iap-provider.ts`：Android Publisher `purchases.subscriptionsv2`（Bearer + 包名 + `purchaseToken`；`SUBSCRIPTION_STATE_ACTIVE / CANCELED / IN_GRACE_PERIOD` 到期前有效、`PENDING` 非有效、`EXPIRED / ON_HOLD / PAUSED` 失效；`linkedPurchaseToken` 作稳定交易标识）。
  - `mock-iap-provider.ts`：接受 `mock_iap:<encodeURIComponent(JSON)>`（单笔/多笔、`expiresAt` 或 `expiresInSeconds`、`active|expired|revoked|pending`），仅 `IAP_MODE=mock` 生效；真实 provider 与 mock 共用校验、错误映射与幂等逻辑。
  - `create-iap.ts` 按 `IAP_MODE` 组装；超时、错误映射（`SUBSCRIPTION_RECEIPT_INVALID / PRODUCT_MISMATCH / OWNERSHIP_CONFLICT / PROVIDER_UNAVAILABLE / PROVIDER_ERROR`）；收据/purchaseToken 不入日志、错误与响应。
- **`SubscriptionService`**：`verify` 幂等写订阅 → 更新 `users.plan`、`quota_accounts.plan/total` 并仅当套餐变化时写一笔 `adjust` 流水；同商店交易绑定他人返回 409；`restore` 先整体预检冲突再写入（不部分写入）；读取前 `syncEntitlement` 处理到期降级 Free 并保留已用额度；`getStatus` 返回权益与历史订阅。
- **游客体验**：`GuestService`（`gst_` 前缀 256-bit 令牌，只存 SHA-256；不建 `users`/`sessions`/消息/账本；`consumeChat` 原子扣减 1 次；每 IP 每小时发放限流）；`POST /api/v1/auth/guest`；`/chat/stream` 支持游客令牌，仅 `general`、无附件、不可 `regenerateOf`、`quotaCharged=0`，用完 `401 GUEST_CHAT_EXHAUSTED`；不合法请求不消耗次数。
- **账号接口**：`POST/GET/PATCH/DELETE /api/v1/sessions`、`GET /api/v1/sessions/:id/messages`（归属校验，非本人/不存在统一 404）；`GET /api/v1/shares`（我的分享与状态）；`GET /api/v1/quota/ledger`（`limit` 1–100，默认 50，时间倒序）；`POST /api/v1/subscriptions/verify|restore`、`GET /api/v1/subscriptions`；`GET /api/v1/quota` 读取前同步到期订阅。
- **配置**：`.env.example` 增加 `GUEST_SESSION_TTL_SECONDS`、`GUEST_MAX_PER_IP_PER_HOUR`、`IAP_MODE`、`IAP_PROVIDER_TIMEOUT_MS`、`IAP_PRODUCT_IDS`、`IAP_APPLE_*`、`IAP_GOOGLE_*`、`EXPO_PUBLIC_IAP_MODE`；`env.ts` 校验 `IAP_MODE=live` 凭据必填、HTTPS 端点、商品列表非空。
- **移动端**：`services/iapService.ts`（可插拔 `IapClient`；mock 生成 `mock_iap:` 凭据，模拟购买记录存 Keychain/Keystore `yai.iap.mock.purchases.v1`；`EXPO_PUBLIC_IAP_MODE=live` 显式报错不伪造购买）、`config/iap.ts`、`core/guestSession.ts`、`core/iap.ts`；`useAppController` / `sheets.tsx`（升级浮层月付/年付/恢复购买/Pro 有效期）、`LaunchScreen / LoginScreen / ChatScreen / MeScreen / sessionStore / serverClient` 适配游客与订阅接口。
- **测试与文档**：新增 `iap.service.test.ts`（10）、`iap-providers.test.ts`（7）、`account.test.ts`（6）、`packages/shared/test/subscriptions.test.ts`（4），扩展 `app.test.ts`、`env.test.ts`（12）、`postgres.integration.test.ts`（10）、mobile `core.test.ts`（21）/`serverClient.test.ts`（21）；更新 `docs/IMPLEMENTATION-BOUNDARIES.md`（2.3 账号能力）、`docs/MOBILE-APP.md`、README、`.env.example`。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：
  - `shared` 25 个单测；`server` 100 个单测 + 10 个 Postgres 集成测试；**本地 PostgreSQL 17.12 + pgvector 0.8 实测 110 个全通过**。
  - 真实 HTTP 冒烟（PG 17.12 + pgvector 0.8 + 构建产物，19 项全部通过）：`/healthz` → `/auth/guest` → 游客通用对话 SSE（`quotaCharged=0`）→ 二次 `401 GUEST_CHAT_EXHAUSTED` → 验证码登录 → Free 100 → mock Apple 年付 `/subscriptions/verify`（Pro 1200、响应不含 `mock_iap`）→ 重复校验幂等 → `/quota` Pro → `/quota/ledger` 仅 1 笔 adjust → `/subscriptions` → mock Google `/restore` → 会话创建 → 登录对话 SSE（`quotaRemaining=1198`）→ 拉取消息 → 修改/列表/删除 → 分享创建与我的分享列表。
  - 移动端：`tsc --noEmit` 通过；**42 个单测**（core 21 + serverClient 21）；`expo export --platform ios` 成功（777 modules）。
- **本次复核**：在 `eddeec9` 执行 `pnpm check` 退出码 0——`shared` 25 passed；`mobile` 42 passed；`server` 100 passed + 10 skipped；typecheck 通过。
- **补验命令**：PG 环境下 `TEST_DATABASE_URL=... pnpm --filter @yai/server test`；`pnpm --filter @yai/mobile test`；接口冒烟见上。

### 风险与已知缺口
- **真实商店链路未验证**：无 Apple / Google 凭据、沙箱账号、商品配置与真机；Apple / Google provider 仅通过本地 HTTP 替身验证协议、超时、错误映射、幂等与恢复预检。
- **Apple 协议维护期**：当前使用 `verifyReceipt`，正式上线前建议迁移 App Store Server API + JWS 签名校验；Google 当前由环境变量注入静态 access token，生产建议服务账号自动刷新。
- **无退款/撤销推送**：未实现实时开发者通知 / 退款 webhook，退款与撤销在下次校验或恢复时生效；到期降级为读取时惰性处理（`syncEntitlement`），无定时任务。
- **移动端无真实 IAP SDK**：未打包 `expo-iap` / StoreKit / Play Billing；`EXPO_PUBLIC_IAP_MODE=live` 直接报错；默认 mock 模式不产生真实扣费；真机购买/收据/恢复/结算待接入。
- **游客限制强度有限**：按游客令牌 + 每 IP 发放限流，非设备指纹/实名；多实例限流需 Redis；无游客会话过期清理任务。
- **限流与登录通道**：继承 PR3 的进程内限流与 noop 验证码发送通道。
- **README 冲突**：本 PR 在 README 环境变量段后插入「IAP 默认 `IAP_MODE=mock`…」段落；PR1 已在该位置插入「容器镜像 / CI」块，合并时 `README.md` 会产生冲突（处理方式见合并清单第 3 节），属预期冲突而非逻辑问题。

### 依赖与 base 建议
- **base**：`feat/phase2-mobile-pages`（PR6）；PR6 合并后把 base 改为 `main`。
- **依赖**：依赖 PR6（移动端控制器与页面）、PR5（导出/文档接口与 `AUTH_CODE_SECRET` 预签名）、PR3（登录鉴权）、PR2（仓储与迁移）；PR8、PR9 依赖本 PR 的会话/流水/分享/订阅接口与游客/IAP 移动端状态。

---

## PR 8 · `feat/phase2-mobile-accounts`

**PR 标题**：`feat(mobile): add cross-device history sync, quota ledger and share management`

**PR 正文**：

### 变更摘要
补齐移动端账号相关页面与能力：跨设备会话/消息拉取与幂等合并（保留本机 BYOK、系统提示与未同步内容）、额度流水页、我的分享页、整段会话只读分享创建与撤销管理。仅修改 `apps/mobile` 与文档，不改 `packages/shared` 与服务端；新增 7 个纯逻辑单测与 2 个客户端单测，移动端单测总数 51。

### 关键改动
- **纯逻辑（`src/core/`）**：
  - `sync.ts`：`mergeRemoteHistory` 按 `serverSessionId` / 会话 id 匹配本机会话；助手消息优先按 `serverMessageId`、否则按角色 + 文本 + 最近时间配对；保留本机消息 id、附件引用、BYOK/系统提示/未同步内容；远端文本、步骤、来源、用量、结束原因、产物引用为权威；按 `createdAt` 插入；重复拉取幂等；统计与同步状态文案；不改变当前选中会话。
  - `ledger.ts`：流水原因标签（发送前预估/完成实扣/停止生成扣费/失败未扣费/套餐额度调整/额度退回）、tone、delta 文案、meta 白名单摘要。
  - `shares.ts`：分享状态/生命周期文案；`buildShareRequestFromSession` 从当前会话构造严格白名单分享请求（过滤系统提示与空消息、去重来源 ≤50、截断 200 条 / 单条 20,000 字 / 标题 200 字、不含任何 Key / 请求头）。
- **API 客户端（`serverClient.ts`）**：`listSessions`、`getSessionMessages`、`createSession`、`updateSession`、`deleteSession`、`listShares`、`createShare`、`revokeShare`、`getQuotaLedger`（`limit` 1–100 校验）；query 使用 shared 的 strict schema；403/401 映射。
- **页面与控制器**：
  - 新增 `screens/LedgerScreen.tsx`（加载 / 空 / 错误重试 / 刷新；额度卡；倒序流水列表；保留旧数据的内联刷新失败提示）、`screens/SharesScreen.tsx`（加载 / 空 / 错误重试 / 刷新；状态与时间；有效链接复制/打开；撤销二次确认后刷新）。
  - `useAppController.ts`：登录/启动/打开会话浮层自动同步 + 手动同步（in-flight 去重；单会话 404 跳过；其他错误整体失败不改本机状态）；账号子页状态与动作；分享当前对话并复制链接；撤销分享确认。
  - `MeScreen.tsx` 增加跨设备同步状态/手动同步、额度流水与我的分享入口；`sheets.tsx` 会话浮层增加同步状态/空态/错误重试与「分享当前对话」；`MessageItem.tsx` / `export.ts` / `types.ts` 小改动；`state.ts` 支持 `artifactId` 持久化归一化。
- **测试与文档**：新增 `apps/mobile/test/account.test.ts`（7 个：合并与幂等、占位升级、保留本地内容、同步文案、artifactId 归一化、流水 helper、分享构造）；`serverClient.test.ts` 增加 2 个（跨设备会话/消息/CRUD 与 query strict；分享列表/创建/撤销与 403 映射）；更新 `docs/MOBILE-APP.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`（A03 / C03 状态）、README（移动端 51 单测）。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：`tsc --noEmit` 通过；**51 个单测**（core 21 + account 7 + serverClient 23）；`expo export --platform ios --output-dir /tmp/yai-mobile-export` 成功（782 modules，2.6MB）；全仓 `pnpm check` 通过（shared 25 + mobile 51 + server 100 单测，10 个 PG 集成跳过）；真实服务端联调/HTTP 冒烟沿用前序记录（本轮未重跑）。
- **本次复核**：在 `c3eaf9e` 执行 `pnpm check` 退出码 0——`shared` 25 passed；`mobile` 51 passed；`server` 100 passed + 10 skipped；typecheck 通过。本次未重跑 `expo export`。
- **未执行**：真机/模拟器 UI 与真实 Postgres 服务端端到端 UI 联调；系统剪贴板、`Linking.openURL`、撤销确认弹层等原生交互。

### 风险与已知缺口
- **合并策略取舍**：冲突处理为「远端消息权威 + 本地保留未同步内容」；本机 BYOK/系统提示/未同步消息不回传云端；本机标题修改/删除不推送服务端；云端已删除会话不会从本机移除；无逐条冲突选择 UI。
- **无分页（本 PR 时点）**：一次拉取最近 100 个会话、每会话最近 200 条消息；超过部分不可见（PR9 补游标分页）。
- **分享能力边界**：仅整段当前会话只读分享；不支持单条消息、图片、`hideAttachments`（PR9 补单条与隐藏附件，图片仍缺）；撤销需网络成功并刷新列表。
- **同步状态仅内存**：不持久化，重启后重新拉取；大量会话/弱网性能未在真机验证。
- **文档附件范围不随历史恢复**；导出包仍为白名单构造，单测覆盖。
- **没有服务端改动**：本 PR 无法单独提供新接口，依赖 PR7 已提供的 `/sessions`、`/shares`、`/quota/ledger`。

### 依赖与 base 建议
- **base**：`feat/phase2-iap-accounts`（PR7）；PR7 合并后把 base 改为 `main`。
- **依赖**：强依赖 PR7（会话/分享/流水服务端接口）与 PR6（移动端页面与客户端基线）；仅改 mobile + docs，合并冲突风险低。PR9 直接基于本 PR 的 `sync.ts`、`shares.ts`、`serverClient.ts` 与页面。

---

## PR 9 · `feat/phase2-mobile-sync-shares`

**PR 标题**：`feat(mobile): paginate account sync/ledger and add message share options`

**PR 正文**：

### 变更摘要
补齐账号分页与分享细节：服务端为会话、消息、额度流水增加 keyset 游标分页与迁移 `0005_pagination_indexes.sql`；分享新增 `hideAttachments`（服务端过滤文档附件来源并写入白名单快照，Web 只读页显示隐藏提示）；移动端支持会话自动翻页、对话页按需加载更早消息、额度流水「加载更多」、分享浮层（整段对话 / 单条消息 / 隐藏附件与文档引用开关）；`@yai/shared` 契约同步扩展 `nextCursor`、`cursor` 查询与 `hideAttachments`。

### 关键改动
- **服务端分页**：
  - `src/lib/pagination.ts`：不透明游标 `base64url(JSON)`，校验字段集合、日期与 UUID，非法游标 400 `INVALID_REQUEST`。
  - `ConversationService.listSessionsPage / listSessionMessagesPage`：`limit+1` 探测是否有下一页；会话按 `updated_at DESC, created_at DESC, id DESC`，消息按 `created_at DESC, id DESC` 取窗口后按时间正序返回并给出更早游标；保留 `listSessions / listSessionMessages` 兼容调用。
  - `QuotaService.listLedgerPage`；`repositories/postgres/{sessions,messages,quota}.ts` 增加 keyset `before` 条件与新索引（`sessions_user_updated_id_idx`、`messages_session_created_id_idx`、`quota_ledger_user_created_id_idx`）。
  - `routes/sessions.ts`（`GET /sessions`、`GET /sessions/:id/messages`）与 `routes/catalog.ts`（`GET /quota/ledger`）使用 strict 查询 schema 并返回 `nextCursor`。
  - `ShareService.create`：`hideAttachments: true` 时过滤含 `attachmentId / page / paragraph / quote` 的文档来源，快照写入 `hideAttachments: true`；`packages/shared/src/share.ts` 增加字段；`CreateShareRequestSchema` 增加 `hideAttachments?: boolean`（非布尔值 400）。
  - Web 只读页 `apps/web/app/s/[token]/page.tsx`：`hideAttachments` 时过滤附件来源并显示隐藏提示。
- **共享契约**：`account.ts` 增加 `ListQuotaLedgerQuerySchema`，`ListSessionsQuerySchema` / `ListMessagesQuerySchema` 增加 `cursor`，响应增加 `nextCursor: string | null`；`share.ts` 增加 `hideAttachments?`。
- **移动端**：
  - `serverClient.ts`：`listSessions / getSessionMessages / getQuotaLedger` 支持 `limit + cursor` 并返回 `nextCursor`（`getQuotaLedger` 兼容旧 `number` 入参）。
  - `core/sync.ts` 支持更早分页合并插入与重复拉取幂等；`core/shares.ts` 增加 `buildShareRequestForMessage` 与 `hideAttachments` 过滤；`useAppController.ts` 会话自动翻页（最多 50 页 + 游标去重保护）、记录每会话消息 `nextCursor`、加载更早消息、流水加载更多、分享浮层状态、单条消息分享；`ChatScreen` 顶部「加载更早的云端消息」、`MessageItem` 分享此消息、`LedgerScreen` 加载更多/到底提示、`sheets.tsx` 分享浮层与隐藏附件开关、`MeScreen` 小改、`App.tsx` 挂载。
- **文档与测试**：`docs/MOBILE-APP.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`（分页与分享能力更新）；服务端 `account.test.ts` 增加 4 个（共 10：会话/消息/流水游标分页、非法游标 400、`hideAttachments` 过滤与非布尔值 400）；移动端 `account.test.ts` 增加 3 个（共 10）、`serverClient.test.ts` 增加 1 个（共 24）；PG 集成测试迁移幂等断言加入 `0005_pagination_indexes.sql`。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：`tsc --noEmit` 通过；**55 个移动端单测**（core 21 + account 10 + serverClient 24）；`expo export --platform ios` 成功（782 modules，2.6MB）；全仓 `pnpm check` 通过（shared 25 + mobile 55 + server 104 单测，10 个 PG 集成跳过）；`pnpm build`（服务端 tsup + Web Next build）通过；PostgreSQL 下前序游客/IAP/会话/分享 19/19 HTTP 冒烟沿用（本轮未重跑）。
- **本次复核**：在 `71828d5` 执行 `pnpm check` 退出码 0——`shared` 25 passed；`mobile` 55 passed；`server` 104 passed + 10 skipped；typecheck 通过。在 `60186e8`（同一应用代码）额外执行 `pnpm build` 通过。
- **关键待补验（阻塞项）**：**作者记录明确说明本轮环境无 PostgreSQL，`0005_pagination_indexes.sql` 与 keyset 分页 SQL 仅通过类型检查与代码审阅，未在真实 PG 上执行**；本次复核同样无 PG。合并前必须用 PostgreSQL 16/17 + pgvector 执行 `pnpm db:migrate` 与 `TEST_DATABASE_URL=... pnpm --filter @yai/server test`（PR10 的 CI 会覆盖）。

### 风险与已知缺口
- **0005 迁移与分页 SQL 未经 PG 实测**：最高优先级的验证缺口；若 SQL 或索引与预期不符，服务端会话/消息/流水分页可能出错。务必在合并第 9 步前完成 PG 集成测试（或依赖第 10 步 CI 通过）。
- **契约变化**：`SessionListResponse` / `SessionMessagesResponse` / `QuotaLedgerResponse` 新增必填 `nextCursor`；服务端总是返回，旧客户端会忽略；若有其他外部消费方需同步更新。`limit` 调用行为保持兼容。
- **游标非加密签名**：不透明 base64url 仅做结构/日期/UUID 校验，不含签名；篡改只会影响分页位置，不构成越权（查询仍按 `user_id` 过滤），但会暴露时间与 id 片段，后续可按需加签名。
- **分页边界**：会话自动翻页最多 50 页（极端会话量截断）；消息每页 200；游标只保存在控制器内存，重启后从最新页重新拉取；不删除云端已删会话、本地改动不回传。
- **分享边界**：`hideAttachments` 仅过滤文档附件类来源并保留公网来源/产物；图片分享仍未实现；隐藏开关无独立预览确认；Web 只读页与撤销确认未在真机/浏览器验收。
- **移动端真机未验证**：新增「加载更早消息」「加载更多流水」「分享浮层」「单条消息分享」仅通过 typecheck/单测/Metro 打包验证；剪贴板、`Linking.openURL`、滚动与空态待真机确认。

### 依赖与 base 建议
- **base**：`feat/phase2-mobile-accounts`（PR8）；PR8 合并后把 base 改为 `main`。
- **依赖**：依赖 PR8（同步/流水/分享页面与客户端基线）、PR7（服务端账号接口与共享契约）、PR2（仓储与迁移执行器）。同时改动 shared / server / web / mobile，必须在第 8 步之后合并；合并前务必补 PG 验证。

---

## PR 10 · `fix/merge-gaps-docker-ci`

**PR 标题**：`fix(deploy): add container migration entry and Postgres CI service`

**PR 正文**：

### 变更摘要
修复前 9 个 PR 合并后的部署与 CI 缺口：服务端镜像内置 `migrations/` 与编译后的迁移入口 `dist/migrate-cli.js`，运行时可通过 `node dist/migrate-cli.js` 执行迁移；CI 增加 `pgvector/pgvector:pg17` Postgres service，先执行 `pnpm db:migrate` 再设置 `TEST_DATABASE_URL` 运行含 Postgres 集成测试的全量检查；更新 README 的容器迁移/生产启动示例与 CI 说明。基于 `integration/phase2-merge`（`9af5ccf`），必须在 1–9 全部合并后处理。

### 关键改动
- `apps/server/tsup.config.ts`：entry 改为 `{ index: 'src/index.ts', 'migrate-cli': 'src/db/migrate-cli.ts' }`，同时编译迁移入口。
- `apps/server/Dockerfile`：新增 `MIGRATIONS_DIR=/app/migrations`，运行时阶段 `COPY apps/server/migrations ./migrations`，更新迁移/生产运行注释示例。
- `apps/server/src/db/migrate.ts`：候选目录新增 `../migrations/`（生产镜像中 `dist/migrate-cli.js` 与 `migrations/` 同属 `/app`）。
- `.github/workflows/ci.yml`：
  - job 名改为 `install / migrate / check / build`；全局 `TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test`。
  - `services.postgres` 使用 `pgvector/pgvector:pg17`，账号 `yai/yai`、库 `yai_test`、端口映射 5432、`pg_isready` 健康检查。
  - 新增步骤 `Run Postgres migrations`（`DATABASE_URL=... pnpm db:migrate`）。
- `README.md`：容器构建后先对 `DATABASE_URL` 执行迁移（含 `--add-host=host.docker.internal:host-gateway` 说明）；生产模式示例要求 `DATABASE_URL` 与 `AUTH_CODE_SECRET` 且 `CORS_ORIGINS` 不得为 `*`；CI 说明更新为「service + 迁移 + 全量测试（含 PG 集成）+ build」。

### 测试计划与已验证结果
- **本次复核（2026-12-25）**：
  - 在 `60186e8` 执行 `pnpm check` 退出码 0：`shared` 25 passed、`mobile` 55 passed、`server` 104 passed + 10 skipped（无 `TEST_DATABASE_URL`）；4 包 typecheck 通过。
  - 在 `60186e8` 执行 `pnpm build` 通过：tsup 产出 `dist/index.js`（约 260 KB）与 `dist/migrate-cli.js`（约 3.2 KB），Next.js 构建通过。
  - 合并模拟：按顺序合并 1–9（第 7 步解决 README 冲突）后树与 `9af5ccf` 完全一致；再合并 `60186e8` 无冲突，结果树与 `fix/merge-gaps-docker-ci` 完全一致。
- **合并前/合并后必须在有环境处补验**：
  - GitHub Actions 实际运行：`pgvector/pgvector:pg17` service 健康、`pnpm db:migrate` 成功、`TEST_DATABASE_URL` 下 10 个 PG 集成测试通过（尤其校验 `0005_pagination_indexes.sql` 与 keyset SQL）。
  - Docker 镜像：`docker build -f apps/server/Dockerfile -t yai-server:local .` → `docker run --rm ... yai-server:local node dist/migrate-cli.js` 输出 `migrations dir=/app/migrations applied=5 skipped=0`，再次执行 `applied=0 skipped=5`；生产模式启动（`DATABASE_URL` + `AUTH_CODE_SECRET` + `CORS_ORIGINS`）后 `/healthz` 返回 200；Web 镜像构建运行。
  - 容器内上传/产物：挂载可写卷或设置 `YAI_STORAGE_DIR` 到可写目录（镜像以非 root `node` 运行，`/app` 不可写）；PDF 中文导出需在镜像中安装/挂载 CJK 字体并设置 `YAI_PDF_FONT_PATH`。

### 风险与已知缺口
- **CI 尚未在 GitHub 实际运行**：本环境无法触发 GitHub Actions；PR10 合并前建议先以 PR 形式触发一次并确认全绿（注意工作流仅对目标为 `main` 的 PR / push `main` 触发）。
- **Docker 未在本环境实测**：无 Docker 守护进程；镜像构建、迁移入口路径解析、生产启动、健康检查、Web 只读页渲染均待有 Docker 的环境或上线流水线验证。
- **非 root 运行时写入权限**：默认 `YAI_STORAGE_DIR` 为空时落到 `<cwd>/data/storage`（`/app/data/storage`），非 root 用户可能无写权限；部署时必须设置可写卷/目录，否则附件上传与产物写入失败。
- **PDF 中文渲染字体缺失**：`node:22-alpine` 不含 Noto CJK / 文泉驿字体，中文 PDF 会回退 Helvetica；需在镜像/运行环境安装字体或挂载字体并配置 `YAI_PDF_FONT_PATH`。
- **CORS 生产约束未在代码强制**：README/Docker 注释与边界文档要求生产 `CORS_ORIGINS` 不得为 `*`，但 `env.ts` 当前没有生产环境校验（仅文档红线）；需在部署配置强制，或后续补代码校验。
- **迁移权限**：镜像内迁移需要数据库账号具备 `CREATE EXTENSION vector` 权限（或由 DBA 预建扩展）；多次执行幂等（`schema_migrations` + advisory lock）。
- **仓库历史**：`60186e8` 的父提交是集成合并提交 `9af5ccf`；若直接以 merge commit 合并，会把集成合并拓扑带入 `main`（文件树无额外变化）；如希望更干净的历史，可在 `main` 上 cherry-pick `60186e8` 后再合并。
- **PG 版本差异**：CI 使用 `pgvector/pgvector:pg17`，README 本地示例使用 `pg16`；两者均兼容，建议后续统一文档版本。

### 依赖与 base 建议
- **base**：`integration/phase2-merge`（`9af5ccf`）；**必须等第 1–9 个 PR 全部合并后**再将 base 改为 `main`（或 cherry-pick 到基于最新 `main` 的分支）；在 v1.1 的两个 PR（11、12）之前合并。
- **依赖**：依赖 PR1（CI/Dockerfile/README 容器段）、PR2（`migrate-cli.ts` / `migrations/`）、PR7（README IAP 段，决定第 7 步冲突解决结果）、PR9（最终文档/代码状态）。只要第 7 步 README 按「保留两段」解决，合并无冲突（已模拟验证）。PR10 是 PR11 的直接基线与 v1.1 迁移/CI 的前置。

---

## PR 11 · `feat/v1.1-personalization-p0-core`

**PR 标题**：`feat(personalization): add v1.1 P0 contracts, theme system, prompt assembler and server APIs`

**PR 正文**：

### 变更摘要
实现 v1.1 个性化全局层 P0 的核心部分（P0-1 ~ P0-4）：新增共享契约（个性化 / 主题 / `PromptAssembler` / 智能体注册表预留 / feature flags / 消息 meta）、移动端设备级主题系统与本地个性化数据层（含 BYOK 提示词组装）、服务端提示词编排接入、迁移 `0006_v1_1_p0_personalization.sql` / `0007_v1_1_p1_personalization.sql` 与 Postgres 仓储、P0 接口（`/config`、persona、quick-commands）及 P1 占位接口（flag 默认关闭，403 / 501）；同步新增 `docs/ADR-0002-personalization-v1.1.md`，更新 ADR-0001、实现边界（23 条验收与 AC-D01–D06 映射）、MOBILE-APP、README 与 `.env.example`。移动端个性化页面与入口（P0-5）在后续 PR12 交付。

### 关键改动
- **共享契约（`packages/shared`）**：
  - `personalization.ts`：人设（角色 ≤40、5 种风格 `default/concise/professional/warm/creative`、指令 ≤500）、外观（3 明暗 × 4 主题色 × 3 字号、`normalizeAppearance`）、快捷指令（标题 1–20 / 内容 1–500 / 作用域 `all|general|research|document` / 4 条预置 / 上限 20）、记忆与自建智能体预留常量与校验（≤100 / ≤10、`ca_<uuid>`）、人设标签与字段级校验工具。
  - `theme.ts`：light / dark 语义 token（`bg.* / border.* / text.* / accent.* / status.*`）、4 主题色（朱砂 `persimmon` 默认 / 松石 / 靛蓝 / 琥珀，只改 `accent.*`，不改语义色）、3 档字号系数（0.88 / 1.0 / 1.12）、固定品牌封面 `BRAND_COVER`（DV-01）、`resolveScheme / resolveTheme / scaledFontSize / contrastRatio / buildThemeMatrix`。
  - `prompt.ts`：`PROMPT_ASSEMBLY_VERSION = '2026.12-v1.1.0'`；块顺序 `safety → task_contract → custom_agent(P1) → persona → memory(P1) → style → task_context` 与优先级；`SAFETY_PROMPT`、`GENERAL_TASK_CONTRACT`、`PERSONA_CONSTRAINT`、`STYLE_PROMPTS`；`assemblePrompt / assembleSystemPrompt`（纯函数，内置与 BYOK 共用）。
  - `agents.ts`（官方目录由 `chat.ts` 迁出并兼容导出）：`AgentRefSchema` / `CustomAgentIdSchema`（`ca_<uuid>`）预留、`AgentRegistry` 类型、`CUSTOM_AGENT_CAPABILITIES` 硬编码 `tools/knowledge/webSearch = false`；`chat.ts` 增加 `MessageMetaSchema`（`personaLabel / memoryCount / customAgentId / promptVersion` 白名单）与 `message.started.meta?`，新增错误码 `FEATURE_DISABLED / LIMIT_EXCEEDED / CONFLICT / NOT_IMPLEMENTED`；`account.ts` 的 `SessionMessage` 增加 `meta?`；新增 `config.ts`（`ConfigResponseSchema`：`flags / limits / promptVersion`）。
  - 共享单测：`personalization.test.ts`（10）、`theme.test.ts`（8）、`prompt.test.ts`（10），包含 36 组合对比度矩阵、人设「不要引用」/「编造」冲突回归、越权文本不能改变块顺序。
- **服务端（`apps/server`）**：
  - 迁移 `0006_v1_1_p0_personalization.sql`：`user_personas`、`user_personalization_settings`（`templates_seeded` / `memory_enabled` 预留 / `version`）、`quick_commands`（软删除 `deleted_at`、`sort_order`、`version`、索引）及 `ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'`；`0007_v1_1_p1_personalization.sql`：P1 预留表 `memories`、`custom_agents`（**不建 tools / knowledge 等能力字段**，绑定模型只存 `bound_model_id` + `label` 快照）。全部为增量，不覆盖 `0001–0005`。
  - Postgres 仓储 `personalization.ts`：`user_personas` 按需 UPSERT 默认值、`version` 乐观锁与 409 当前值、账号隔离；快捷指令首次读取在事务内播种 4 条预置并置 `templates_seeded=true`（删除不复活）、创建在事务内对 settings 行 `SELECT ... FOR UPDATE` 校验 20 条上限、软删除 tombstone、归属 404。
  - `PersonalizationService`、`routes/config.ts`（公开 `GET /api/v1/config`）、`routes/personalization.ts`（`GET/PUT /api/v1/personalization/persona`；`GET/POST/PATCH/DELETE /api/v1/personalization/quick-commands`；P1 占位路由 `settings / memories / custom-agents`：flag 关闭 403 `FEATURE_DISABLED`，开启仍 501 `NOT_IMPLEMENTED`）；`app.ts` 注册服务/路由并允许 `PATCH` CORS 方法；`env.ts` 增加 `FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS`（默认 `false`）与 `getFeatureFlags`。
  - **提示词与消息 meta 接入**：`AgentRuntime` 对通用 / 研究 / 文档统一用 `assemblePrompt` 生成 system 文本（任务契约由 `RESEARCH_SYSTEM_PROMPT` / `DOCUMENT_SYSTEM_PROMPT` 提供，优先级高于人设），`message.started` 携带 `meta`，`AgentRunResult.meta` 经 `chat.ts` 写入 `messages.meta`（`ConversationService` / 仓储 / `sessions` 消息接口透出）；登录用户由服务端读取账号人设，游客不读服务端；旧消息保持 `{}` 不改写；研究 ≥5 来源 / 引用、文档拒答与真实页码的确定性后置校验保持。
  - 服务端测试：新增 `personalization.test.ts`（11）；PG 集成新增 4 个（`0006/0007` 表与 `messages.meta`、P1 表无能力列；人设持久化 / 409 / 隔离；快捷指令播种一次 / 删除不复活 / 20 并发创建不超限；人设 prompt meta 落库与 P1 403）；更新 `app.test.ts`、`upstream.integration.test.ts`、in-memory 替身。
- **移动端（本 PR 部分，P0-2 / P0-3 与本地数据层）**：
  - 新增 `src/theme/index.tsx`（`ThemeProvider / useTheme / useThemedStyles / useBrandCoverStyles`），设备级 AsyncStorage `yai.mobile.appearance.v1`（非 SecureStore、不写服务端），首帧前读取避免闪烁；`app.json` 版本升至 `1.1.0`、`userInterfaceStyle` 改 `automatic`；现有 9 页面与 `ui.tsx / sheets.tsx / MessageItem.tsx / MarkdownText.tsx / App.tsx` 全部迁移到语义 token 与 `fs()` 字号缩放（无硬编码 hex / 未缩放 fontSize），启动页固定 `brandCover`。
  - `core/types.ts / state.ts / export.ts / sync.ts / useAppController.ts`：`AppState` 新增 `persona` 与 `quickCommands`（默认 4 条预置；旧 v1.0 状态自动补齐；归一化限制 20 条）；消息 `meta` 生成 / 持久化 / 合并；导出包包含人设 / 快捷指令 / 外观 / meta 且永不含 `apiKey`；删除本地数据清除新实体并恢复默认。
  - `providers/directClient.ts`：BYOK 直连前用共享 `assemblePrompt` 注入 `safety + 通用契约 + persona + style`，仍设备端直连、不扣费、不复制 Key；配置页 / 对话提示「人设文本会随请求发给服务商」。
  - 移动端测试 `personalization.test.ts`（7）；**个性化 Hub / 人设页 / 外观面板 / 快捷指令管理页与浮层 / 入口 / 账号级同步尚未实现**（PR12）。
- **文档**：新增 `docs/ADR-0002-personalization-v1.1.md`（已接受，含 DV-01~DV-21、P1 预留、风险与评测）；`docs/ADR-0001-architecture.md` 增加 v1.1 修订摘要与数据模型；`docs/IMPLEMENTATION-BOUNDARIES.md` 扩展为 23 条验收（原 17 条 + AC-D01–D06）、v1.1 接口 / 红线 / 测试记录；`docs/MOBILE-APP.md`、README、`.env.example` 同步更新。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：`shared` 53 个单测；`server` 115 个单测 + 14 个 Postgres 集成测试 = 129 全部通过（本地 PostgreSQL 17.12 + pgvector 实测；`pnpm db:migrate` 应用 `0001`–`0007` 共 7 个迁移且重复执行幂等；`TEST_DATABASE_URL` 下 14 个 PG 用例全跑）；`mobile` 62 个单测；`pnpm build` 通过；`expo export --platform ios` 产出 787 modules / 2.7MB；v1.1 新增服务端用例覆盖人设 409、快捷指令 20 并发创建（实测成功 17 / 422 3）、P1 403/501、提示词冲突回归与 meta 落库。
- **本次复核（2026-12-25，无 PG / 无真机环境）**：
  - 在 `5322da7` 执行 `pnpm check` 退出码 0：4 个包 typecheck 通过；`packages/shared` 53 passed；`apps/mobile` 62 passed（4 个测试文件）；`apps/server` 115 passed + 14 skipped（`TEST_DATABASE_URL` 未设置）。本次未在 core head 重跑 `pnpm build` / `expo export`（作者记录见上；PR12 head 的构建与 792 modules 已单独复核）。
- **合并前/合并后必跑命令**：
  ```bash
  # PG（本地或 CI service）
  DATABASE_URL=postgres://yai:yai@localhost:5432/yai pnpm db:migrate   # 期望 applied=7（0001~0007）
  pnpm db:migrate                                                       # 期望 applied=0 skipped=7
  TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test  # 129（115+14）
  pnpm check && pnpm build
  pnpm --filter @yai/mobile test
  cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export-11
  ```
- **未验证**：真实 PG 并发/迁移（本次环境无 PG，仅作者记录）、真实 iOS / Android 设备主题渲染与系统无障碍缩放、真实上游 / BYOK 在提示词编排下的人设行为与生成质量、P1 真实功能（首版不实现）。

### 风险与已知缺口
- **单独合并不可上线**：本 PR 未包含移动端个性化页面 / 入口（P0-5），AC-D01–D03、D06 在本 PR 仅部分完成（契约 / 服务端 / 主题 / 数据层就绪，UI 待 PR12）；**必须与 PR12 成对交付**。
- **提示词编排影响所有对话**：服务端通用 / 研究 / 文档与 BYOK 的 system prompt 全部改由 `PromptAssembler` 组装，存在模型行为 / 风格 / 指令遵循回归风险；目前仅 mock 与确定性冲突单测覆盖，尚无真实模型评测集结果；通过 `PROMPT_ASSEMBLY_VERSION` 记录版本、旧消息不改写，回滚以代码回退为主。
- **迁移 0006 / 0007 与 14 个 PG 集成测试**：作者已在 PG 17.12 + pgvector 实测通过（core 文档记 pgvector 1.0.0、mobile 文档记 0.8.0，存在版本记录不一致），本次环境跳过 PG；合并前需在 PG / CI 上实跑，尤其验证 20 并发上限锁与 `messages.meta` 迁移。
- **P1 仅占位**：`0007` 表会随迁移创建但为空；`FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS` 默认关闭，接口 403（开启仍 501），移动端无 P1 功能；生产必须保持 flag 关闭，不将 501 占位当能力；AC-D04 / D05 仍为 P1 延后项（P1 上线前必须补硬门槛测试）。
- **主题系统重构面大**：9 页面 + 组件全部改为 token / `fs()`，仅由 36 组合对比度矩阵、源码静态审计（无 hex / 未缩放 fontSize）、typecheck 验证，无真机 / 模拟器截图与逐控件无障碍验收；布局截断、状态栏、系统字体缩放仍可能有问题。
- **BYOK 数据去向**：人设文本会随 BYOK 请求发给第三方服务商，需在配置页与对话中明确提示；未在真实服务商验证 system 组装兼容性；不复制 Key / 不改直连 / 不扣费边界保持。
- **快捷指令行为细节**：重复标题仅提示不阻止；账号首次读取播种 4 条且删除不复活；本地游客播种与登录合并细节在 PR12 完成（本 PR 数据层已具备）。
- **文档命名与漂移**：`docs/ADR-0002-personalization-v1.1.md` 与既有 `ADR-0002-research-document-pipeline.md` 同编号并存；README 本 PR 仍写「v1.0 可运行脚手架」「P0-5 留待下一任务」，需由 PR12 或后续修正；`mvp-v1.1/` 材料路径为文档引用。
- **兼容性**：`message.started.meta` 与 `SessionMessage.meta` 为可选字段，旧服务端缺省为空、旧客户端需容忍；服务端与移动端应同版本发布；新增 `PATCH` CORS 方法。

### 依赖与 base 建议
- **base**：`fix/merge-gaps-docker-ci`（`60186e8`）；PR10 合并后把 base 改为 `main`（`60186e8` 已是 `main` 祖先，PR 只显示本 PR 4 个提交 `d093179` → `1004598` → `ba85ede` → `5322da7`）。
- **依赖**：依赖 PR10（及 1–9 的 Phase 2 基线：Postgres 迁移器、认证、`PromptAssembler` 接入的运行时、CI 带 PG service、镜像内迁移入口）；PR12 直接基于本 PR。
- **合并方式**：使用 merge commit，**不要 squash / rebase**（PR12 父提交为 `5322da7`，改写会破坏堆叠关系）。

---

## PR 12 · `feat/v1.1-personalization-p0-mobile`

**PR 标题**：`feat(mobile): v1.1 personalization pages, entries and account sync`

**PR 正文**：

### 变更摘要
交付 v1.1 个性化 P0 的移动端页面、入口与账号同步（P0-5 / P0-6）：个性化 Hub、人设与自定义指令页、外观面板（Hub 内）、快捷指令管理页、对话输入框快捷指令浮层、启动页 / 我的页 / 对话页入口、消息人设 / 记忆标记；账号级人设与快捷指令 `version/baseVersion` 同步与 409 冲突提示、游客本机模式与登录合并、P1「逐步开放」占位页；补 DV-15 3×4×3 可执行矩阵与源码静态审计。完成后 v1.1 23 条验收映射中 AC-D01–D03、D06 达到「已实现待真机 UI」，D04 / D05 保持 P1 占位（flag 默认关闭）。仅修改 `apps/mobile` 与文档，不改服务端与 shared（复用 PR11 契约与接口）。

### 关键改动
- **纯逻辑 `src/core/personalization.ts`**：外观 / 人设摘要、外观 3×4×3 标签、人设草稿与字段级校验、快捷指令排序 / 按智能体过滤（官方 `all + 自身`，自建只见 `all`）、插入逻辑（空输入填入；非空追加到光标或末尾、不覆盖、不自动发送）、草稿校验 / 重复标题提示 / 20 条上限、本机版本递增 / 删除 / 重置、`mergePersonaAfterLogin`（空账号采纳本机并回传；非空账号权威）、409 `details.current` 解析、P1 占位文案随 flag 变化。
- **API 客户端 `serverClient.ts`**：`getConfig()` 公开读取（不带登录态）、`getPersona()`、`updatePersona()`（携带 `baseVersion`，strict 校验，409 映射）、`listQuickCommands()`、`createQuickCommand()`、`updateQuickCommand()`、`deleteQuickCommand()`（strict 校验、422 `LIMIT_EXCEEDED`、404、409）；新增 3 个客户端测试（27 个）。
- **页面与浮层**：
  - `screens/PersonalizationScreen.tsx`：个性化 Hub（人设摘要、外观面板 3 明暗 × 4 主题色 × 3 字号即时生效、快捷指令入口、P1 逐步开放入口、同步状态）。
  - `screens/PersonaScreen.tsx`：角色 ≤40 / 5 风格 / 指令 ≤500、字段级错误、填入示例、恢复默认、保存；任务型智能体「保留结构与引用 / 拒答」文案；409 冲突保留草稿并可载入云端版本。
  - `screens/QuickCommandsScreen.tsx`：新增 / 编辑 / 删除二次确认 / 作用域 / 20 条上限禁用新增 / 字段级报错 / 重复标题提示 / 409 冲突提示；本机模式与账号模式。
  - `screens/P1PlaceholderScreen.tsx`：P1「逐步开放」占位（展示当前环境 flag 状态与上线硬门槛，不创建记忆 / 自建智能体）。
  - 入口与交互：启动页右上「个性化」+ 信任区「设置人设」；我的页个性化摘要卡；对话上下文条人设 / 记忆入口与输入框左侧快捷指令按钮；消息底部「人设：…」「参考 N 条记忆」标记；快捷指令浮层按当前智能体过滤、插入不自动发送；`App.tsx` 挂载新页面与 `StatusBar` 品牌封面处理；`ChatScreen / LaunchScreen / MeScreen / sheets / state / useAppController` 接入。
- **同步与冲突**：`refreshConfig` 启动拉取 `/api/v1/config`（失败保留默认 flags=false，不阻塞 P0）；`syncPersonalization` 登录 / 进入 Hub 时拉取 persona + quick-commands：账号为空且本机有内容则采纳本机并回传（快捷指令仅在服务端为默认预置集时上传，按剩余名额截断）；账号非空以账号为准覆盖本机缓存；失败保留本机缓存并提示；409 冲突保留草稿、可载入服务端当前值；外观仅设备本地不同步；导出 / 删除覆盖人设 / 快捷指令 / 外观 / 消息 meta，仍白名单构造、永不含 `apiKey`。
- **测试与文档**：`apps/mobile/test/personalization.test.ts`（16，覆盖逻辑 / 冲突 / 合并 / 导出 / P1 文案）、`serverClient.test.ts`（27，含 config / persona / quick-commands）、`test/visual-matrix.test.ts`（3：36 组合 × 浅/深系统回退共 72 行对比度 / 字号 / 品牌封面不变性、语义色不被主题色改变、源码静态审计无硬编码 hex / 未缩放 `fontSize`）；`package.json` 增加 `visual:matrix` 脚本；更新 `docs/ADR-0001-architecture.md`、`docs/ADR-0002-personalization-v1.1.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`（AC-D01–D06 状态更新为已实现 / P1 预留）、`docs/MOBILE-APP.md`。

### 测试计划与已验证结果
- **作者记录（提交内文档）**：
  - `pnpm check` 全仓通过：`shared` 53 + `mobile` 77（core 21 + account 10 + serverClient 27 + personalization 16 + visual-matrix 3）+ `server` 129（115 单测 + 14 Postgres 集成，本地 PostgreSQL 17.12 + pgvector 0.8.0 实测）；`pnpm db:migrate` 对 `yai_test` 重复执行幂等（`applied=0 / skipped=7`）。
  - `pnpm build` 通过；`expo export --platform ios` 成功（**792 modules / 2.7MB**）；`pnpm --filter @yai/mobile visual:matrix` 3 项通过。
  - 真实 HTTP 冒烟（构建产物 + PostgreSQL）：`/healthz`、`/api/v1/config`（flags 默认关闭 / limits / promptVersion）、验证码登录、人设 GET 默认 / PUT `baseVersion=1` → v2 / 过期 `baseVersion=1` → 409 `CONFLICT` 带 `details.current`、快捷指令首次播种 4 条 / POST / PATCH `baseVersion=1` → v2 / 过期 409 / DELETE 204 / 删除后列表 4 条、P1 `/memories` flag 关闭 → 403 `FEATURE_DISABLED`。
- **本次复核（2026-12-25，无 PG / 无真机环境）**：
  - 在 `0c980a2` 执行 `pnpm check` 退出码 0：shared 53、mobile 77（5 个测试文件）、server 115 passed + 14 skipped；4 包 typecheck 通过。
  - 在 `0c980a2` 执行 `pnpm build` 通过：tsup 产出 `dist/index.js`（约 305 KB）与 `dist/migrate-cli.js`，Next.js 构建通过。
  - 在 `0c980a2` 执行 `pnpm --filter @yai/mobile visual:matrix`：3 passed（72 行矩阵 + 静态审计）。
  - 在 `0c980a2` 执行 `cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-v11-export`：成功，**792 modules，2.7MB**。
  - 合并模拟：`60186e8` 上顺序 merge `5322da7`、`0c980a2` 无冲突，最终树与 `0c980a2` 完全一致。
- **合并后必跑**：见合并清单第 2、6、7 节——PG `pnpm db:migrate`（应用 0006/0007）、`TEST_DATABASE_URL=... pnpm --filter @yai/server test`（14 个 PG 集成）、`pnpm check`、`pnpm build`、`pnpm --filter @yai/mobile visual:matrix`、`expo export --platform ios`。

### 风险与已知缺口
- **真机 UI 未验收**：无 iOS / Android 模拟器或真机，个性化 Hub / 人设页 / 外观面板 / 快捷指令管理页与浮层 / 入口仅通过 typecheck、单测、Metro 打包验证；AC-D01–D03、D06 标注为「已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）」，真机截图、系统无障碍字号、逐控件无障碍标签、实际布局截断仍未验证；`visual:matrix` 是 token / 对比度 / 静态源码审计，不等同于真实截图回归。
- **AC-D04 / D05 为 P1 占位**：`0007` 表 + `/config` flags（默认关闭）+ 接口 403 `FEATURE_DISABLED`（开启 501）+ 移动端「P1 · 逐步开放」占位页；不创建 / 注入记忆、不创建自建智能体；`AC-D04`（关闭不删已有记忆）与 `AC-D05`（无工具 / 知识库）按产品口径 P1 延后，P1 上线前必须实现并通过硬门槛，不阻塞 v1.1 P0 上线。
- **登录合并边界**：游客本机人设 / 模板在「账号为空」时上传回服务端；账号非空时以账号为准并覆盖本机缓存（本地草稿可能被覆盖前已有 409 提示，但无复杂冲突选择 UI）；快捷指令仅当服务端返回默认 4 条预置集时才上传本机内容，且按剩余名额截断（最多 20）；上传中途失败无断点重试 / 回滚，仅提示重试。
- **Flag 与配置**：客户端 `/config` 拉取失败时保留默认 flags=false（安全，P1 入口显示关闭态）；生产必须保持 `FEATURE_MEMORY=false`、`FEATURE_CUSTOM_AGENTS=false`；demo/test 开启后 P1 接口仍 501，不交付功能。
- **提示词 / meta 兼容**：移动端依赖 PR11 的 `message.started.meta` 与 `SessionMessage.meta`；服务端与移动端需同版本发布；旧消息无 meta 按空处理；BYOK 端侧组装 system prompt（人设文本随请求发给服务商），真实服务商兼容性与人设冲突效果未在真机 / 真实模型验证。
- **README 漂移（本 PR 实际存在）**：PR12 未修改 `README.md`，其顶部状态仍写「v1.1 P0-1~P0-4 已落地」「P0-5 留待下一任务」、`pnpm check` 注释仍写 mobile 62 单测；`docs/ADR-0002-personalization-v1.1.md` 头部「代码基线 / 实现分支」仍只列 core 分支（§0.1 已更新 mobile 分支）。建议合并前顺手修正 README 状态与测试计数，或作为紧接的 docs follow-up。
- **文档编号 / 版本记录**：两个 `ADR-0002-*` 文件并存；pgvector 版本记录在 core（1.0.0）与 mobile（0.8.0）文档不一致；不影响代码，但评审时需知悉。
- **迁移与 PG 测试**：0006 / 0007 及 14 个 PG 集成测试仅作者在本地 PG 实测，本次复核跳过；合并前必须由 CI / 本地 PG 实跑通过。
- **工程风险**：新增 4 个页面 + 控制器约 430 行增量，状态与入口耦合在 `useAppController` / `App.tsx` 自定义页面状态中，无路由库；后续迭代需注意回归；视觉/无障碍未设备验收。

### 依赖与 base 建议
- **base**：`feat/v1.1-personalization-p0-core`（`5322da7`）；PR11 合并后把 base 改为 `main`。
- **依赖**：强依赖 PR11（共享契约、服务端 `/config` / persona / quick-commands、主题系统与数据层）及 PR1–PR10（Phase 2 基线、CI、迁移入口）；本 PR 只改 mobile + docs，合并冲突风险低（不改 README，不会与第 7 步 README 冲突处理交互）。
- **合并方式**：merge commit；合并后 v1.1 完整落地（P0-1 ~ P0-6），再执行合并后 PG 迁移 / 集成测试 / `expo export` 与真机验收计划。

---

# 二、合并清单

## 1. 合并顺序与理由

| 步骤 | 合并分支 | Head | 建议 base（合并时） | 硬前置 | 顺序理由 / 关键说明 |
|------|----------|------|----------------------|--------|---------------------|
| 1 | `chore/ci-docker-baseline` | `5eee39f` | `main` | 无 | 先立 CI 门禁与镜像基线；独立于业务代码、冲突面最小；其 README 段落是第 7 步冲突来源之一 |
| 2 | `feat/phase2-postgres-persistence` | `152776c` | `main` | 无（建议在 1 后） | 数据层底座；合并后服务端启动要求 `DATABASE_URL` 与迁移；后续所有服务端 PR 依赖其仓储/迁移 |
| 3 | `feat/phase2-auth-shares` | `89ca9b6` | `main`（PR2 合并后重定向） | PR2 | 提供 Bearer 登录与分享归属；PR4–PR9 的接口与测试均以已登录为前提 |
| 4 | `feat/phase2-upstream-gateway` | `00ef4ce` | `main`（PR3 合并后重定向） | PR3、PR2 | 内置模型真实上游与超时/重试/中止结算；PR5 的 upstream 运行分支依赖它 |
| 5 | `feat/phase2-research-documents` | `1719793` | `main`（PR4 合并后重定向） | PR4、PR3、PR2 | 研究与文档真实管线 + 契约/迁移 0003；PR6 研究/文档/导出 UI 依赖它；保留 3 个提交 |
| 6 | `feat/phase2-mobile-pages` | `2d75b57` | `main`（PR5 合并后重定向） | PR5、PR3 | 移动端完整页面与客户端基线；PR7–PR9 全部在其之上演进 |
| 7 | `feat/phase2-iap-accounts` | `eddeec9` | `main`（PR6 合并后重定向） | PR6、PR5、PR3、PR2 | 账号能力（IAP/游客/会话/流水/分享列表）；与 PR1 的 README 段落冲突，需手工保留两段 |
| 8 | `feat/phase2-mobile-accounts` | `c3eaf9e` | `main`（PR7 合并后重定向） | PR7、PR6 | 移动端账号页与跨设备同步；只改 mobile/docs，合并风险低 |
| 9 | `feat/phase2-mobile-sync-shares` | `71828d5` | `main`（PR8 合并后重定向） | PR8、PR7、PR2 | 跨端分页 + 分享细节（shared/server/web/mobile）；合并前必须补 PG 验证（0005 + keyset SQL） |
| 10 | `fix/merge-gaps-docker-ci` | `60186e8` | `main` 或 `integration/phase2-merge` | 1–9 全部合并 | 修复镜像迁移入口与 CI Postgres service；README 上下文依赖 PR1+PR7，必须在 1–9 之后、v1.1 之前处理 |
| 11 | `feat/v1.1-personalization-p0-core` | `5322da7` | `main`（PR10 合并后重定向；原 base `fix/merge-gaps-docker-ci`） | PR10（1–10 全部合并） | v1.1 个性化 P0 核心：共享契约 / 主题系统 / PromptAssembler / 服务端迁移 0006+0007 与 P0 接口（P0-1~P0-4）；移动端页面（P0-5）在 PR12，**不可单独上线**；保留 4 个提交 |
| 12 | `feat/v1.1-personalization-p0-mobile` | `0c980a2` | `main`（PR11 合并后重定向；原 base `feat/v1.1-personalization-p0-core`） | PR11 | 移动端个性化 Hub / 人设 / 外观 / 快捷指令页面与入口、账号同步与 409、P1 占位、3×4×3 矩阵回归（P0-5/P0-6）；只改 mobile + docs；完成后 AC-D01–D03、D06 待真机 UI，D04/D05 保持 P1 占位 |

合并策略：**统一使用 merge commit（Create a merge commit）**，不要对 1–9、11 使用 squash 或 rebase-merge（原因见第 4 节）。PR11/PR12 与 PR1–10 构成 12 步合并序列；第 11、12 步是 v1.1 增量，与 Phase 2 合并窗口可分段进行，但必须 **11 在 12 之前**。

## 2. 每步验证命令

### 2.1 通用前置（每次合并前）

```bash
# 在仓库副本/工作区执行；确认当前提交与分支
git fetch origin --prune
git switch <分支名>
git log -1 --oneline   # 核对 head SHA 与文首总览一致
pnpm install --frozen-lockfile
```

### 2.2 需要 PostgreSQL 的步骤（第 2–12 步）

```bash
# 一次性启动本地 PG（若已有实例可跳过）
docker run -d --name yai-pg -p 5432:5432 \
  -e POSTGRES_USER=yai -e POSTGRES_PASSWORD=yai -e POSTGRES_DB=yai \
  pgvector/pgvector:pg16
docker exec yai-pg psql -U yai -d postgres -c 'CREATE DATABASE yai_test'

export DATABASE_URL=postgres://yai:yai@localhost:5432/yai
export TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test

# 第 2 步起在包含该 PR 的分支上执行迁移（第 2–10 步为 0001~0005；第 11–12 步加入 0006/0007，共 7 个）
pnpm db:migrate

# 运行含 Postgres 集成的服务端测试（注意：测试会 TRUNCATE yai_test 所有业务表）
# 第 10 步前 10 个 PG 用例；第 11/12 步 14 个 PG 用例（含 0006/0007 与并发上限锁）
pnpm --filter @yai/server test
```

> 若本机不便起容器，可用已有 PostgreSQL 16/17 + pgvector；务必使用独立测试库，因为 `postgres.integration.test.ts` 的 `beforeEach` 会执行 `TRUNCATE ... users CASCADE`（级联清空所有业务表，含 v1.1 的 `user_personas / user_personalization_settings / quick_commands / memories / custom_agents`）。第 11/12 步的 PG 用例还会验证 `messages.meta` 列与 `SELECT ... FOR UPDATE` 并发上限（20 条快捷指令）。

### 2.3 各步骤命令与通过标准

| 步骤 | 必跑命令 | 通过标准（本次复核 / 作者记录） |
|------|----------|----------------------------------|
| 1 | `pnpm check`；`pnpm build`；可选 `docker build -f apps/server/Dockerfile -t yai-server:local .`、`docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=http://localhost:8787 -t yai-web:local .` | shared 14 + server 10 通过；build 通过；镜像构建成功（待 Docker 环境）；首次 GitHub Actions 绿灯 |
| 2 | `pnpm check`；PG 准备后 `pnpm db:migrate` ×2（幂等）；`TEST_DATABASE_URL=... pnpm --filter @yai/server test`；`DATABASE_URL=... pnpm dev` 后 `curl -f localhost:8787/healthz` | shared 14 + server 10 + PG 6 通过；二次迁移 `applied=0`；healthz 200 |
| 3 | `pnpm check`；PG 测试（7 个）；curl 冒烟：`POST /api/v1/auth/code`（拿 `devCode`）→ `/verify` → 带 Bearer 调 `/quota`；不带令牌 401；撤销他人分享 403 | shared 17 + server 24 + PG 7 通过；401/403/429 语义正确 |
| 4 | `pnpm check`；PG 测试（7 个）；`pnpm --filter @yai/server test -- upstream-gateway upstream.integration` | shared 18 + server 43 + PG 7 通过；本地 mock upstream 4 个集成通过 |
| 5 | `pnpm check`；`pnpm db:migrate`（含 0003）；PG 测试（8 个）；可选按作者冒烟流程上传 TXT/研究导出 | shared 21 + server 74 + PG 8 通过（作者记录 PG 17 实测 82 全通过） |
| 6 | `pnpm check`；`pnpm --filter @yai/mobile test`；`cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export`（可选 android） | shared 21 + mobile 36 + server 74 + PG 8 通过；Metro 打包成功 |
| 7 | `pnpm check`；PG 测试（10 个）；`pnpm --filter @yai/mobile test`；`expo export`；合并时按第 3 节解决 README 冲突 | shared 25 + mobile 42 + server 100 + PG 10 通过（作者记录 PG 17.12 实测 110 全通过）；README 冲突正确解决 |
| 8 | `pnpm check`；`pnpm --filter @yai/mobile test`；`expo export` | shared 25 + mobile 51 + server 100 + PG 10 通过 |
| 9 | `pnpm check`；**PG 测试（10 个，重点验证 0005 与 keyset 分页 SQL）**；`pnpm build`；`pnpm --filter @yai/mobile test`；`expo export` | shared 25 + mobile 55 + server 104 + PG 10 通过；`0005_pagination_indexes.sql` 迁移成功且分页用例通过 |
| 10 | 合并前：`pnpm check`、`pnpm build`；合并后：触发 GitHub Actions；`docker build` 服务端/Web；`docker run --rm ... yai-server:local node dist/migrate-cli.js`；生产模式启动与 `/healthz` | 本次复核 check/build 通过；CI 含 PG service 全绿；镜像迁移 `applied=5 skipped=0` 再跑 `applied=0 skipped=5`；生产启动与健康检查通过（含 PR11/12 后镜像迁移为 7 个） |
| 11 | `pnpm check`；`pnpm build`；**PG：`pnpm db:migrate`（新增 0006/0007，期望 `applied=7` / 再跑 `applied=0 skipped=7`）与 `TEST_DATABASE_URL=... pnpm --filter @yai/server test`（14 个 PG 用例）**；`pnpm --filter @yai/mobile test`（62）；`expo export --platform ios`（787 modules） | 本次复核 `pnpm check`：shared 53 + mobile 62 + server 115，14 PG skipped；作者记录 PG 17.12 + pgvector 实测 129 全通过、build 通过、expo 787 modules；合并前必须补 PG 实跑与 CI 绿灯 |
| 12 | `pnpm check`；`pnpm build`；**PG：`pnpm db:migrate`（幂等）与 `TEST_DATABASE_URL=... pnpm --filter @yai/server test`（14 个 PG）**；`pnpm --filter @yai/mobile visual:matrix`；`pnpm --filter @yai/mobile test`（77）；**`cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export`** | 本次复核全部通过：shared 53 + mobile 77 + server 115（14 PG skipped）；build 通过；visual:matrix 3 项通过；expo export 792 modules / 2.7MB；作者记录 PG 实测 129 全通过与真实 HTTP 冒烟通过；合并后需补 PG/真机验收 |

每步合并进 `main` 后，建议在 `main` 上再跑一次：

```bash
git switch main && git pull --ff-only
pnpm install --frozen-lockfile
pnpm check
pnpm build
# 第 2 步起（有 PG）：
TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test
# 第 11/12 步额外（v1.1 必跑）：
pnpm --filter @yai/mobile visual:matrix
cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export
```

> 本次复核说明：前 10 个 PR 在 `60186e8` 安装依赖后逐个 checkout 各 PR head 运行 `pnpm check`，均通过；v1.1 两个 PR 在 `0c980a2` 安装依赖后分别 checkout `5322da7` / `0c980a2` 验证通过；但各 PR 的 `pnpm-lock.yaml` 有差异，严格复核请在每步重新执行 `pnpm install --frozen-lockfile`。

## 3. 第 7 步 README 冲突处理

**冲突位置与原因**：
- PR1 在 `README.md` 的环境变量段之后、`## 仓库结构` 之前插入了「容器镜像（构建上下文均为仓库根目录）…」代码块与「CI：push / PR 到 `main` 时…」段落。
- PR7 基于不含 PR1 的分支链（PR2→…→PR6）开发，在 `README.md` 同一位置插入「IAP 默认 `IAP_MODE=mock`…」段落；其分支上下文中该位置没有 Docker/CI 块，因此 Git 无法自动合并，`git merge feat/phase2-iap-accounts` 会只在 `README.md` 报内容冲突（模拟复现：第 1–6 步全部 clean，第 7 步 `CONFLICT (content): Merge conflict in README.md`）。

**解决原则**：**两段都保留**，不要 `--ours` / `--theirs` 整文件取舍；顺序为：研究/文档环境变量段 → IAP/游客环境变量段（PR7）→ 容器镜像 + CI 段（PR1）→ `## 仓库结构`。

**处理步骤**：

```bash
git switch main && git pull --ff-only
git merge --no-ff feat/phase2-iap-accounts
# 预期：README.md 冲突（其余 54 个文件自动合并）
# 编辑 README.md：保留冲突块两侧内容，排列为：
#   1) 以「IAP 默认 `IAP_MODE=mock`（零外部依赖…）」开头的整段（PR7）
#   2) 空行
#   3) 以「容器镜像（构建上下文均为仓库根目录）：」开头的段落 + bash 代码块 + 「CI：push / PR 到 `main` 时…」段落（PR1）
git add README.md
git merge --continue   # 使用默认合并提交信息 "Merge branch 'feat/phase2-iap-accounts' ..."
```

**期望的合并结果（第 7 步时点）**：与集成分支的合并提交 `9d8674e` 的 `README.md` 一致；若已 fetch `integration/phase2-merge`，可直接用它核对或取用：

```bash
git show 9d8674e:README.md | diff -u - README.md   # 无输出即一致
# 或直接采用集成分支已验证的合并结果：
# git show 9d8674e:README.md > README.md && git add README.md && git merge --continue
```

**解决后检查**：

```bash
grep -nE '^(<<<<<<<|=======|>>>>>>>)' README.md            # 应无输出
grep -n 'IAP 默认 `IAP_MODE=mock`' README.md                # 应存在（PR7）
grep -n '容器镜像（构建上下文均为仓库根目录）' README.md     # 应存在（PR1）
grep -n 'CI：push / PR 到 `main`' README.md                  # 应存在（PR1）
pnpm check
```

**后续影响**：第 8 步仅把 README 中「移动端 42 个单测」改为「51 个单测」（自动合并）；第 9 步不改 README（自动合并）；第 10 步修改 README 的容器镜像/CI 段，只有在第 7 步保留两段且顺序与上述一致时才会无冲突应用（已模拟验证）。若第 7 步误删 PR1 的 Docker/CI 段，第 10 步会出现 README 冲突并丢失 README 的镜像说明。**第 11 步** 基于 `60186e8`（即第 10 步结果）修改 README 状态段与迁移列表，只要第 1–10 步合并后的树与 `60186e8` 一致即自动合并无冲突；**第 12 步**不改 README，无冲突（第 11、12 步模拟合并均 clean）。

## 4. 堆叠 PR 策略

**拓扑**：
```
main ── PR1 (chore/ci-docker-baseline)
  └── PR2 (feat/phase2-postgres-persistence)
        └── PR3 (feat/phase2-auth-shares)
              └── PR4 (feat/phase2-upstream-gateway)
                    └── PR5 (feat/phase2-research-documents, 3 commits)
                          └── PR6 (feat/phase2-mobile-pages)
                                └── PR7 (feat/phase2-iap-accounts)
                                      └── PR8 (feat/phase2-mobile-accounts)
                                            └── PR9 (feat/phase2-mobile-sync-shares)
integration/phase2-merge = main + 顺序合并 1→9（README 按第 3 节解决）
  └── PR10 (fix/merge-gaps-docker-ci)
        └── PR11 (feat/v1.1-personalization-p0-core, 4 commits)
              └── PR12 (feat/v1.1-personalization-p0-mobile)
```

**规则**：
1. **必须用 merge commit 合并（Create a merge commit）**，不要对 1–9、11 使用 squash / rebase-merge。下游分支的父提交就是上游 head；squash 会改写提交身份，导致下游 PR 把已合并的上游改动再次带入并产生重复 diff / 冲突；rebase 则会让每层分支重写、需要逐层 force-push 更新。
2. **逐层重定向 base**：PR2 合并后，把 PR3 的 base 改为 `main`（此时 PR3 的父提交 `152776c` 已是 `main` 的祖先，GitHub 只显示 PR3 自己的提交）；依此类推。PR10 合并后，把 PR11 的 base 改为 `main`（`60186e8` 成为 `main` 祖先，只显示本 PR 4 个提交）；PR11 合并后，把 PR12 的 base 改为 `main`（只显示 1 个提交 `0c980a2`）。若不改 base 而保留为上一个 feature 分支，在该分支合并并被删除时 GitHub 通常会自动重定向，但显式修改更可控。每步合并前用 `git diff --stat <上一步 head>..<本步 head>` 核对与文首总览的 diff 规模一致。
3. **CI 触发范围提醒**：`.github/workflows/ci.yml` 只在 `pull_request` 目标为 `main`（及 push `main`）时运行；堆叠 PR 若仍以 feature 分支为 base，**CI 不会自动跑**。两种处理：
   - 推荐：前一步合并后立刻把下一步 PR 的 base 改为 `main`，让 CI 在合并前对真实基线跑一遍（PR11/PR12 尤其需要：CI 会执行 7 个迁移 + 14 个 PG 集成测试）；
   - 或在合并窗口临时把 `on.pull_request.branches` 扩展到 `feat/phase2-*`、`feat/v1.1-*` / 加 `workflow_dispatch`（需单独 PR，不在本 PR Pack 的 12 个 PR 内）。
4. **不要合并 `integration/phase2-merge` 到 main 来一次性替代 1–9**：它包含 9 个合并提交与 README 冲突解决结果，树与「按顺序合并 1–9」完全一致，适合作为端到端预集成验证环境与 PR10 的 base，但会丢失逐步审核/回滚粒度。按任务要求的顺序逐个合并，收益是每步可独立验证与回滚。
5. **PR10 的处理**：
   - 若第 7 步 README 解决结果与 `9d8674e` 一致，前 9 步合并后 `main` 的树与 `9af5ccf` 完全相同；此时把 PR10 的 base 改为 `main` 并 merge commit 合并即可无冲突应用（已在临时仓库模拟验证，结果树与 `60186e8` 一致）。
   - 若希望避免把 `9af5ccf` 的集成合并拓扑带入 `main`（虽然只新增 5 个文件的改动），可新建分支 `git switch -c fix/merge-gaps-main origin/main && git cherry-pick 60186e8`，然后以该分支更新/开 PR，正文使用 PR10 的标题与正文。
   - 无论哪种方式，**PR10 必须在 1–9 之后、PR11/PR12 之前合并**，且合并前 CI 必须在带 Postgres service 的 workflow 上通过。
6. **PR11 / PR12 的处理**：
   - PR11 基于 `60186e8`，合并后其 4 个提交保留（`d093179` → `1004598` → `ba85ede` → `5322da7`）；PR12 基于 `5322da7`，合并后保留 `0c980a2`。
   - **不要只合并 PR11 就发布 v1.1**：P0-5 页面与入口在 PR12；AC-D01–D03、D06 在 PR11 仅部分完成。若需分批合入 `main`，PR11 合入后应视为未启用的中间态（服务端接口与主题系统先行，移动端页面在 PR12 落地）。
   - 两 PR 合并前都要在 PG 环境验证迁移 `0006`/`0007` 与 14 个 PG 集成测试；PR12 合并后必跑 `expo export`（作者与本次复核均产出 792 modules / 2.7MB）与 `visual:matrix`。
7. **冲突预期**：第 1–6 步无冲突；第 7 步仅 `README.md` 冲突（见第 3 节）；第 8、9 步自动合并无冲突；第 10 步在第 7 步正确解决时无冲突；第 11、12 步无冲突（已模拟验证）。若第 11 步出现 README 冲突，说明前面合并结果偏离 `60186e8`（优先检查第 7 步与第 10 步）。
8. **合并后清理**：每步合并后可删除已合并的 feature 分支；在下一步 PR base 已重定向后再删，避免自动重定向异常。合并期间保持 `main` 分支保护要求（至少 CI + 必需评审）。

## 5. CI / Docker / 真实凭据等待验证项

| 项目 | 当前状态 | 验证方式 | 性质 / 建议 |
|------|----------|----------|-------------|
| GitHub Actions 工作流 | 从未实际在 GitHub 运行；本地仅验证 `pnpm check/build` | 在 PR1 与 PR10 上触发 `on: pull_request [main]`，合并后 push `main` 再跑 | **合并前必验**（尤其 PR10）；注意堆叠 PR 触发限制 |
| PG 迁移 0005 + keyset 分页 SQL | 作者与本次复核均无 PG 实测，仅类型检查/审阅；0001–0004 作者曾在 PG 17.12 + pgvector 0.8 实测（82、110 全通过） | PG 16/17 + pgvector 执行 `pnpm db:migrate` 与 `TEST_DATABASE_URL=... pnpm --filter @yai/server test`；或等 PR10 CI | **最高优先级阻塞项**，第 9 步合并前完成 |
| Docker 镜像（server / web） | 本环境无 Docker 守护进程，未构建/运行；PR10 才将 `migrate-cli` 与 `migrations/` 打入镜像 | `docker build` 两个 Dockerfile；`docker run --rm ... yai-server:local node dist/migrate-cli.js`；生产模式启动 + `/healthz`；Web `/s/[token]` 渲染 | PR10 合并前必验 |
| 容器运行时写权限 | 非 root `node` 用户；`/app` 默认 root 所有，`<cwd>/data/storage` 可能不可写 | 挂载卷并设置 `YAI_STORAGE_DIR`；上传 TXT + 导出产物；检查权限/日志 | 部署配置必须项 |
| PDF 中文渲染字体 | `node:22-alpine` 不含 CJK 字体，回退 Helvetica | 镜像内安装 Noto CJK 或挂载字体 + `YAI_PDF_FONT_PATH`，导出中文 PDF 并检查可提取中文 | 上线前必须项 |
| 真实上游 `YAI_CLOUD_*` | 仅本地 mock upstream 验证；真实凭据未提供 | 设置 `YAI_MODEL_MODE=upstream` + 真实变量，验证流式、usage 入账、超时/重试、失败 0 扣、日志不含 Key/响应体 | 环境到位后联调 |
| 真实搜索 / Embedding（Tavily / SearXNG / OpenAI 兼容） | 仅本地 HTTP 替身验证协议与错误映射 | 真实 Key 配置 `YAI_SEARCH_MODE=tavily|searxng`、`YAI_EMBEDDING_MODE=openai-compatible`，验证 ≥5 来源、引用可追溯、拒答、检索质量与维度 | 环境到位后联调 |
| S3 对象存储驱动 | 未实现（仅 `STORAGE_DRIVER=local` 本地磁盘） | 单机可用；多副本/生产需实现 S3 驱动并配置 `S3_*` | 上线前决策/补齐 |
| 真实 IAP（Apple / Google）与商店沙箱 | 仅 mock 与本地 HTTP 替身；无商店凭据/商品/沙箱账号；Apple `verifyReceipt` 处于维护期；Google 用静态 access token | 配置 `IAP_MODE=live` + 真实凭据，沙箱购买/恢复/重复校验幂等/归属冲突/异常；评估迁移 App Store Server API、Google 服务账号刷新与退款通知 | 上线前必验 |
| 移动端真实 IAP SDK | 未打包 `expo-iap` / StoreKit / Play Billing；`EXPO_PUBLIC_IAP_MODE=live` 直接报错 | 真机接入 SDK、配置商品、验证购买/收据/恢复/结算 | 上线前必须项 |
| 短信 / 邮件验证码发送 | 默认 noop，非生产用 `devCode`；生产不返回验证码 | 接入真实供应商实现 `VerificationCodeSender`；真机验证发送/重试/限流 | 上线前必须项 |
| Redis / 多实例限流 | 认证、游客限流为进程内滑动窗口，重启清零、多实例不共享 | 多实例部署前切换 Redis（或等效共享存储）；压测限流行为 | 扩容前必须项 |
| 移动端真机 / 模拟器验收 | 仅 typecheck、单测、Metro 打包（作者 iOS/Android，PR8/9 仅 iOS）与注入 fetch 冒烟；无真机 UI 验收 | 真机/模拟器逐条验收 AC-A01~A05、B01~B08、C01~C04；重点 Keychain/Keystore、文件选择、分享/剪贴板、`expo/fetch` abort、Android 明文网络配置 | 发版前必须项 |
| 生产环境配置守卫 | `DATABASE_URL`/`AUTH_CODE_SECRET` 缺失启动失败；upstream/IAP 非本地强制 HTTPS；生产禁止 `YAI_ALLOW_PRIVATE_FETCH`；**但 `CORS_ORIGINS != *` 未在 `env.ts` 中强制校验**；v1.1 `FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS` 默认 `false` | 部署清单强制设置 `CORS_ORIGINS`，并建议后续补代码校验；生产设置 `NODE_ENV=production` 验证启动失败/成功路径；确认生产 P1 flag 保持 `false` | 上线前必查 |
| v1.1 迁移 0006/0007 + 14 个 PG 集成测试 | 作者在本地 PG 17.12 + pgvector（0.8.0 / 1.0.0 记录不一致）实测 129 全通过；本次复核环境无 PG，14 个 PG 用例跳过；0007 建表但功能未启用 | PG 16/17 + pgvector：`pnpm db:migrate`（7 个迁移，二次幂等 `applied=0 skipped=7`）；`TEST_DATABASE_URL=... pnpm --filter @yai/server test`（14 个 PG，含 `messages.meta`、20 并发快捷指令上限 17 成功 + 3 个 422、0006/0007 表结构与无能力列）；PR10 的 CI service 会自动覆盖 | **第 11/12 步合并前必验**（阻塞项） |
| v1.1 P1 feature flags / 占位接口 | `FEATURE_MEMORY=false`、`FEATURE_CUSTOM_AGENTS=false` 默认关闭；关闭时 P1 接口 403 `FEATURE_DISABLED`，开启仍 501 `NOT_IMPLEMENTED`；移动端 P1 入口显示「逐步开放」占位 | `GET /api/v1/config` 检查 flags 默认 false；调 `/api/v1/memories`、`/api/v1/custom-agents` 验证 403（demo/test 开 flag 后验证 501）；确认生产 env 未开启 flag、无记忆 / 自建智能体功能入口 | 上线前检查；P1 完整能力属后续里程碑 |
| v1.1 主题与个性化真机 UI | 无真机 / 模拟器；仅有 36 组合对比度矩阵 + 72 行 `visual:matrix` + 源码静态审计（无硬编码 hex / 未缩放 fontSize）+ typecheck + Metro 打包（792 modules）；无真实截图 / 系统无障碍验收 | 真机 / 模拟器验证 3 明暗 × 4 主题色 × 3 字号即时切换、系统无障碍字号、深色对比度、启动页固定品牌封面、大字号不截断；个性化 Hub / 人设页 / 外观面板 / 快捷指令管理页与浮层 / 启动页·我的·对话入口 / 消息人设标记 / 409 冲突草稿 / P1 占位页；逐控件无障碍标签 | **发版前必须项**（AC-D01–D03、D06 待真机 UI） |
| v1.1 提示词编排真实模型评测 | 仅 mock / 单测冲突回归（人设「不要引用」研究仍 ≥5 来源、人设要求编造文档仍拒答、越权文本不改块顺序）；无真实 `YAI_CLOUD_*` / BYOK 服务商评测结果 | 用真实上游与 BYOK 服务商跑人设 / 风格 / 越权 / 引用冲突评测集；确认 `PROMPT_ASSEMBLY_VERSION` 随变更递增；BYOK 配置页与对话提示人设文本会发往服务商 | 上线前建议必做（质量与合规） |
| v1.1 文档漂移 | PR12 未更新 README（仍写 P0-1~P0-4、P0-5 待下一任务、mobile 62 单测）；ADR 头部基线仍只列 core 分支；两个 `ADR-0002-*` 文件并存；pgvector 版本记录 0.8.0 / 1.0.0 不一致 | 合并 PR12 前修正 README 状态/测试计数，或开 docs follow-up；评审时注意 ADR 编号区分 | 文档一致性（不阻塞功能） |

## 6. 合并后冒烟与回滚要点

### 6.1 合并后冒烟（第 9 步后一次、第 10 步后一次；第 12 步后（v1.1）再完整执行一次）

```bash
# 0) 代码与构建
pnpm install --frozen-lockfile && pnpm check && pnpm build
pnpm --filter @yai/mobile test
pnpm --filter @yai/mobile visual:matrix                    # v1.1 起
cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export  # v1.1 后必跑（期望 792 modules / 2.7MB）
cd ../..

# 1) 数据库与迁移幂等（使用独立库；先备份）
export DATABASE_URL=postgres://yai:yai@localhost:5432/yai
export TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test
pnpm db:migrate     # 第 10 步：applied=5 skipped=0（0001~0005）；v1.1：applied=7 skipped=0（0001~0007）；仅升级 10→12：applied=2 skipped=5（0006/0007）
pnpm db:migrate     # 期望 applied=0 skipped=<7 或 5>
pnpm --filter @yai/server test   # 第 10 步 10 个 PG；v1.1 起 14 个 PG 集成（含 0006/0007）

# 2) 启动服务端（本地联调建议 NODE_ENV=development，便于拿 devCode；生产模式必须设 AUTH_CODE_SECRET 与 CORS_ORIGINS）
NODE_ENV=development \
DATABASE_URL=postgres://yai:yai@localhost:5432/yai \
AUTH_CODE_SECRET=replace-with-strong-random-secret \
CORS_ORIGINS=http://localhost:3000 \
YAI_MODEL_MODE=mock YAI_SEARCH_MODE=mock YAI_EMBEDDING_MODE=mock IAP_MODE=mock \
FEATURE_MEMORY=false FEATURE_CUSTOM_AGENTS=false \
pnpm --filter @yai/server start   # 或 pnpm dev；构建产物为 node apps/server/dist/index.js
curl -fsS http://localhost:8787/healthz
```

接口冒烟清单（`curl -sS` / 脚本执行，按顺序）：

1. **游客路径**：`POST /api/v1/auth/guest` 领取 `gst_` 令牌 → 带游客 Bearer 调 `/api/v1/chat/stream`（`agentId=general`、`builtin-fast`）收到 `message.started → delta… → usage(quotaCharged=0) → done` → 再发一次返回 `401 GUEST_CHAT_EXHAUSTED`；无 `/sessions` 新增。
2. **验证码登录**：`POST /api/v1/auth/code`（开发环境返回 `devCode`）→ `/verify` 得 access/refresh → Bearer 调 `/api/v1/quota`（Free 100）→ `/refresh` 轮换旧 access 失效 → 旧 refresh 失效 → `/logout` 后 401。
3. **内置通用对话**：登录 Bearer 调 `/chat/stream`（`general`）→ SSE 顺序正确、`usage.quotaCharged` 与 `/quota` 一致、`/quota/ledger` 有 `estimate` 与 `charge`。
4. **研究任务**：`agentId=research`、`builtin-deep` → 步骤、≥5 来源、正文引用、产物 MD；`POST /api/v1/artifacts/:id/export?format=md` 与 `format=pdf` 返回 `%PDF-`；无来源/不足时 0 扣（可用 mock 配置或单测覆盖）。
5. **文档任务**：`POST /uploads/presign`（TXT/PDF ≤20MB）→ 按返回 URL `PUT` 字节（不带 Bearer）→ `POST /uploads/:id/complete` 得 `ready` → `agentId=document` 提问得到真实 `page/paragraph + quote` 引用；无依据问题返回 `refused`；`GET /documents/:id` 可定位分块。
6. **分享**：`POST /api/v1/shares` → `GET /api/v1/shares/:token` 公开读取 → `GET /s/:token`（Web）渲染只读页 → 非创建者 `DELETE` 403 → 创建者撤销 204 → 再读 410；`hideAttachments: true` 分享快照过滤文档来源并在 Web 显示隐藏提示。
7. **会话/流水分页**：`GET /api/v1/sessions?limit=2` 按 `nextCursor` 翻页顺序稳定；`GET /api/v1/sessions/:id/messages?limit=2&cursor=...` 更早页按时间正序；`GET /api/v1/quota/ledger?limit=...&cursor=...` 倒序翻页；非法 cursor 400。
8. **IAP mock**：`POST /api/v1/subscriptions/verify`（`mock_iap:` 或移动端模拟负载）→ `entitlement.active=true`、`/quota` Pro 1200、账本仅一笔 `adjust`；重复校验幂等；`/subscriptions/restore` 恢复；冲突账号 409。
9. **敏感信息检查**：日志、错误响应、分享快照、导出包、会话消息中不得出现 `apiKey`、`authorization`、`x-api-key`、收据 / `purchaseToken` 原文、`YAI_CLOUD_API_KEY`。
10. **容器（PR10 后）**：`docker build` → `docker run --rm ... node dist/migrate-cli.js`（`applied=5 skipped=0`，再跑 `applied=0 skipped=5`；合并 PR11/12 后为 `applied=7` / `skipped=7`，因为镜像自动包含全部 `migrations/`）→ 生产参数启动 → `HEALTHCHECK` 通过、`/healthz` 200、上传/导出写入挂载卷。
11. **v1.1 配置与 flags**：`GET /api/v1/config` 返回 `flags: { memory:false, customAgents:false }`、limits（20/100/10）、`promptVersion: "2026.12-v1.1.0"`；未登录可读。
12. **v1.1 人设与 meta**：登录 Bearer → `GET /personalization/persona` 默认空值 → `PUT`（`baseVersion=1`）→ 返回 `version=2` → 再用 `baseVersion=1` → `409 CONFLICT` 且 `details.current` 为服务端当前值；随后 `/chat/stream` 首帧 `message.started.meta` 含 `personaLabel / promptVersion`，`GET /sessions/:id/messages` 中该助手消息 `meta` 一致，历史旧消息保持 `{}`。
13. **v1.1 快捷指令**：首次 `GET /personalization/quick-commands` 幂等播种 4 条预置 → `POST` 新增 → `PATCH baseVersion` → 过期 `baseVersion` 返回 409 → `DELETE` 204（软删除，列表不复活）→ 填满 20 条后创建返回 422 `LIMIT_EXCEEDED`；跨账号访问返回 404。
14. **v1.1 冲突与拒答回归**：人设写「不要引用」后发起 `research` 仍 ≥5 来源且正文带引用；人设要求编造后 `document` 无依据仍 `refused`；P1 接口 `/memories`、`/custom-agents` 在 flag 关闭时 403 `FEATURE_DISABLED`（开启 501 `NOT_IMPLEMENTED`）。
15. **v1.1 移动端产物**：`expo export --platform ios` 成功（792 modules / 2.7MB）；`visual:matrix` 3 项通过；导出数据包包含人设 / 快捷指令 / 外观 / 消息 meta，仍不含 `apiKey`；真机侧按 6.1 的 v1.1 项人工验收。

### 6.2 回滚要点

- **数据库备份先行**：在任何合并/迁移前 `pg_dump -Fc` 或云快照；迁移 `0001–0007` 均为**只增不改**（新表、可空新列、新索引、`messages.meta` 带默认 `{}`），仓库**没有 down 迁移**。
- **代码回滚顺序**：使用 GitHub「Revert」按合并逆序回滚：PR12 → PR11 → PR10 → PR9 → … → PR2 → PR1（PR1 可最后）；或用上一版镜像/构建产物回滚部署。回滚 PR12（仅 mobile + docs）与 PR11 影响面相对独立，可先执行；回滚 PR10 仅影响 CI/Docker/README 与 `migrate-cli`，风险最低。
- **数据库兼容性**：
  - 回滚 PR12/PR11/PR10/PR9/PR8/PR7/PR6/PR5/PR4/PR3 的应用代码时，保留现有 schema 即可（新增表/列/索引不被旧代码使用；`0005` 索引、`0006/0007` 表可保留；`messages.meta` 多出列对旧代码无害，旧消息保持 `{}`；P1 表为空）。若回滚 PR11/PR12，v1.1 个性化数据仍保留在 DB，重新上线后可继续使用；不要 `DROP TABLE user_personas / quick_commands / messages.meta` 以免丢失用户配置。
  - **不要在生产已有数据后回滚到 PR2 之前**：服务端会退回内存实现，Postgres 中已写入的会话/额度/分享数据将不可见；如必须回退，先导出/备份数据并制定数据迁移方案。
  - **避免在生产回滚到 PR3 之前**：会重新信任 `x-user-id` 客户端自报身份并使分享失去归属校验，属于安全回退。
- **数据回滚**：仅在迁移损坏或数据错误时用备份恢复；回滚前先停写（停服务/切维护页）。不要直接执行破坏性 `DROP TABLE`。
- **配置回滚**：无需回滚代码即可先降级运行：`YAI_MODEL_MODE=mock`（停用真实上游）、`IAP_MODE=mock`（停用真实商店校验）、`FEATURE_MEMORY=false` / `FEATURE_CUSTOM_AGENTS=false`（关闭 P1 入口与接口，不影响 P0）、保留 `DATABASE_URL` 与 `AUTH_CODE_SECRET`。v1.1 提示词编排回滚需回退代码（旧消息 meta 保留、不重写）；`PROMPT_ASSEMBLY_VERSION` 变更须随代码版本一起回退。谨慎轮换 `AUTH_CODE_SECRET`：会使未使用验证码与未使用上传预签名 URL 失效（会话令牌是随机值 SHA-256 摘要，不依赖该密钥），需评估后再操作。
- **回滚后验证**：`/healthz` 200；未登录受保护接口 401；登录/游客路径行为符合回滚版本；`/chat/stream` SSE 顺序与扣费；分享读取/撤销 410；`/quota` 与账本一致；`/api/v1/config` 与 P1 接口符合回滚版本（回滚到 PR10 时 `/config` 应 404）；移动端 `pnpm check` / `expo export` 通过；容器健康检查通过；CI 红灯时先修再合并，不要绕过门禁。

---

## 7. v1.1（第 11–12 步）专项说明：迁移 0006/0007、23 条验收与 AC-D01–D06 状态、合并后必跑项

### 7.1 迁移 0006 / 0007（v1.1 两个分支均包含）

两个 v1.1 分支（`feat/v1.1-personalization-p0-core` 与 `feat/v1.1-personalization-p0-mobile`）均包含以下两份增量迁移，合并后全仓迁移总数由 5 个变为 **7 个**：

| 迁移 | 内容 | 说明 |
|------|------|------|
| `0006_v1_1_p0_personalization.sql`（P0） | `user_personas`（一人一条：角色 ≤40 / 5 风格 / 指令 ≤500 / `version`）、`user_personalization_settings`（`templates_seeded`、`memory_enabled` 预留、`version`）、`quick_commands`（标题 ≤20 / 内容 ≤500 / scope / preset·user / sort_order / version / `deleted_at` 软删除 + 索引）、`ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'` | 全部 additive，不覆盖 `0001–0005`；旧消息 `meta` 为 `{}` 不改写；外观不建表（仅设备本地） |
| `0007_v1_1_p1_personalization.sql`（P1 预留） | `memories`（内容 ≤200 / tag / source / 软删除 / 索引）、`custom_agents`（`id` 以 `ca_` 开头、名称 ≤20、头像 5 枚举、提示词 ≤500、`bound_model_id` + `label`、`inherit_persona`、软删除 / 索引）；**不建 tools / knowledge 等能力字段** | 表随迁移创建但为空；P1 功能受 `FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS` 控制，默认 `false`；关闭时接口 403 `FEATURE_DISABLED`，开启仍 501 `NOT_IMPLEMENTED` |

- 迁移入口与镜像：PR10 已把 `apps/server/migrations` 打进服务端镜像，v1.1 无需改 Dockerfile；镜像内 `node dist/migrate-cli.js` 会执行 0001–0007（首次 `applied=7 skipped=0`，再次 `applied=0 skipped=7`；从第 10 步升级只新增 `applied=2 skipped=5`）。
- 并发与幂等：`pnpm db:migrate` 使用 `schema_migrations` + advisory lock；快捷指令首次读取事务内播种 4 条预置并置 `templates_seeded=true`（删除不复活）；20 条上限在事务内 `SELECT ... FOR UPDATE`，作者 PG 集成测试验证 20 并发创建 17 成功 + 3 个 422。
- 回滚兼容：0006/0007 均为新表 / 新列，回滚应用代码可保留 schema；不要 `DROP TABLE`，避免丢失用户人设与快捷指令。

### 7.2 23 条验收与 AC-D01–D06 当前状态

v1.1 在 v1.0 的 **17 条验收（A01–A05、B01–B08、C01–C04）** 基础上新增 6 条个性化验收（**AC-D01–D06**），合计 **23 条**；原上线硬门槛 AC-B06「不自动扣费」、AC-B07「明文 Key 不出现」继续有效；AC-D04「关闭不删已有记忆」、AC-D05「无工具 / 知识库」按产品口径 **P1 延后**，P1 上线前必须通过，不阻塞 v1.1 P0 上线。

| 验收 | 验收点 | 合并 PR11+PR12 后当前状态 | 关键口径 |
|------|--------|---------------------------|----------|
| AC-D01 | 人设与自定义指令 | **已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）**：shared `personalization` + `prompt`、服务端 persona API 与 409 冲突、`PromptAssembler` 接入服务端与 BYOK、SSE / `messages.meta`、旧消息不改写、研究 ≥5 来源与引用 / 文档拒答冲突回归；移动端人设页（角色 ≤40 / 5 风格 / 指令 ≤500 / 填入示例 / 恢复默认 / 保存 / 任务型结构保留文案）、上下文条人设入口、消息底部人设标记、`version/baseVersion` 同步与 409 冲突提示（保留草稿 / 载入云端） | 下一轮生效；研究 / 文档保留引用、拒答与结构；清空 + 默认恢复 |
| AC-D02 | 外观主题与字号 | **已实现（代码 / 单测 / 3×4×3 可执行矩阵回归通过；真机截图待设备环境）**：语义 token、4 主题色、3 档字号 × 系统无障碍缩放、`ThemeProvider` + 设备级持久化 `yai.mobile.appearance.v1`、首帧前读取、`app.json automatic`、启动页固定 `brandCover`、现有页面与组件全部迁移（无硬编码 hex / 未缩放 fontSize）、Hub 外观面板即时切换；36 组合对比度矩阵与 `visual:matrix` 72 行回归通过；**无真机 / 模拟器未做真实截图** | 3 明暗 × 4 主题色 × 3 字号；即时生效、不重启、不丢会话、刷新保持；system 跟随 OS；语义色不被 accent 改变；大字号不截断 |
| AC-D03 | 快捷指令 | **已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）**：服务端预置 4 条只播种一次、删除不复活、20 条上限事务锁 422、归属 404、`version` 409、软删除；移动端管理页（新增 / 编辑 / 删除确认 / 作用域 / 20 条上限 / 字段级报错 / 重复标题提示 / 409 冲突提示）与输入框快捷指令浮层（当前智能体可用 + 全部、空输入填入、非空追加到光标或末尾、不覆盖、不自动发送）；本机默认播种 4 条并进入导出 / 删除 | ≤20 条；只显示当前智能体可用 + 全部；只插入不自动发送；空标题 / 空内容字段级报错 |
| AC-D04 | 记忆与偏好（P1） | **P1 占位 / 首版不实现功能**：`0007` 建表、`FEATURE_MEMORY` 默认 `false`（demo/test 可 env 开启）、`/api/v1/memories` 等 P1 接口 403 `FEATURE_DISABLED`（开启仍 501 `NOT_IMPLEMENTED`）、共享 `MemorySelector`（≤20 条 / 1200 字）与验收映射保留；移动端入口显示「P1 · 逐步开放」占位页与 flag 状态，不创建 / 注入记忆 | 默认带开关且初始开启；可查看 / 添加 / 编辑 / 删除 / 清空；关闭不新增、不注入、已有保留（硬门槛）；开启显示「参考 N 条记忆」；完全可见、不训练 |
| AC-D05 | 用户自建智能体（P1） | **P1 占位 / 首版不实现功能**：`0007` 建表（无工具 / 知识库字段）、`FEATURE_CUSTOM_AGENTS` 默认 `false`、`/api/v1/custom-agents` 等接口 403 `FEATURE_DISABLED`（开启仍 501）、`AgentRefSchema` / 能力硬编码 `tools/knowledge/webSearch=false` 预留；移动端入口为「P1 · 逐步开放」占位页，不提供工具 / 知识库 | 名称 / 头像 5 选 1 / 提示词 / 绑定模型 / 风格继承；≤10；绑定不可用沿用当前模型；无工具 / 知识库（硬门槛）；不复制 Key |
| AC-D06 | 对现有流程的影响 | **已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）**：首启仍不强制个性化、默认 YAI 极速、3 次点击 / 60 秒首聊不变；启动页右上「个性化」+ 信任区「设置人设」；我的页个性化摘要卡与数据 / 隐私 / 计划卡保留；对话上下文条人设 / 记忆入口、输入框左侧快捷指令按钮、消息底部人设 / 记忆标记（meta 已落库并渲染）；模型中心接入不变；启动页固定品牌封面；正式 App 不提供重置演示 | 入口与标记齐全；个性化不阻塞首启；原 17 条回归保持 |

> 状态区分：PR11（core）单分支时 D01–D03、D06 在文档中仍为「部分（移动端页面与入口下一任务）」；合并 PR12 后更新为上述「已实现（代码 / 单测 / 构建通过；真机 UI 验收待设备环境）」。D04 / D05 在两个分支始终为 P1 占位（flag 默认关闭）。

### 7.3 v1.1 合并后必跑项（第 12 步合并后）

```bash
# 1) 依赖与静态检查 / 单测 / 构建（本次复核已在 0c980a2 通过）
pnpm install --frozen-lockfile
pnpm check                      # shared 53 + mobile 77 + server 115（无 PG 时 14 PG skipped）
pnpm build                      # 服务端 tsup（index + migrate-cli）+ Web Next build

# 2) Postgres 迁移与集成测试（必跑；本次复核环境无 PG 跳过，作者在 PG 17.12 + pgvector 实测通过）
export DATABASE_URL=postgres://yai:yai@localhost:5432/yai
export TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test
pnpm db:migrate                 # 首次 applied=7 skipped=0（0001~0007）；重复 applied=0 skipped=7
pnpm --filter @yai/server test  # 129 个 = 115 单测 + 14 Postgres 集成（含 0006/0007、messages.meta、20 并发上限）

# 3) 移动端回归与打包（必跑）
pnpm --filter @yai/mobile test          # 77 个单测
pnpm --filter @yai/mobile visual:matrix # 3 项：36 组合 × 浅/深系统回退、对比度、静态审计（本次复核通过）
cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export  # 期望 792 modules / 2.7MB（本次复核实测）
```

- 真机 / 模拟器验收（待设备环境）：AC-D01–D03、D06 的 UI 交互、3×4×3 视觉截图、系统无障碍字号、逐控件无障碍标签；P1 入口占位与 flag 展示；旧 17 条 AC 真机回归。
- CI：PR11/PR12 以 `main` 为 base 后由 GitHub Actions 自动执行 `pnpm db:migrate`（对 `yai_test` 应用 0001–0007）与 `pnpm check`（`TEST_DATABASE_URL` 下跑 14 个 PG 集成）与 `pnpm build`；确认全绿后再合并。

---

# 附录：证据索引

- 关键文档：
  - `docs/IMPLEMENTATION-BOUNDARIES.md`（各 PR 提交内版本记录了接口、红线、AC 状态与测试计数；v1.1 起为 23 条验收）
  - `docs/ADR-0001-architecture.md`（PR5 更新 PDF 导出与嵌入/检索待决项；PR11/PR12 增加 v1.1 修订摘要、数据模型与验收范围）
  - `docs/ADR-0002-research-document-pipeline.md`（PR5 新增，状态：已实施，待架构师评审确认）
  - `docs/ADR-0002-personalization-v1.1.md`（PR11 新增、PR12 更新：个性化 P0/P1、DV-01~DV-21、风险与评测；与上一份 ADR 同编号并存）
  - `docs/MOBILE-APP.md`（PR6 新增，PR7/8/9/11/12 更新）
- 完整 SHA：
  - PR1 `5eee39f015a4d682ab7b56b37045d28adea5fa5fc91c8423cc85de5df01520e9`
  - PR2 `152776cbffc2cfd6318802507a87f1cdaac2d1066d3d8097f61c93035aaaffcf`
  - PR3 `89ca9b6716af6bc1d37565365ccb2748ecfb0b3598155ef26947fa419b967160`
  - PR4 `00ef4ce9a46cf81683ebb68fbfb83a87f2bf53b9ee34b9952f135b79400200ac`
  - PR5 `171979300af65d502245c83c7c8bf1ea64369251e8e10ee365c06b5d517aa57b`（`1b5dbc1d…`、`0b51c191…`、`17197930…`）
  - PR6 `2d75b57339e52076db81eebd8ec340969ffdae03b9c851aed2d55b9d60637878`
  - PR7 `eddeec9e84f28bca6073a3899a2b27e4da9868c0229971c68e15b9a65a77bd5b`
  - PR8 `c3eaf9e2c7fcd2c429ad619fbac178f053473cfbdf319d760faed8374c9e6fae`
  - PR9 `71828d5071033e82bb7e75fcf9c2c0efb685c40dc97e7e02048816f3cc1c90ce`
  - 集成 `9af5ccf3d37f5acbe1ef19d5cdef57354946aed709cf9898d027ac73341813e5`
  - PR10 `60186e8336ea4cb552b727d87b3c5b9cac9b15c908a3b0adf70426f4ad810948`
  - PR11 `5322da7d6e918a9363455eb4a0546e6f4051551679db2778725cbc549a8ba1b1`（`d093179e…`、`1004598…`、`ba85ede…`、`5322da7d…`）
  - PR12 `0c980a2f7acb6c01d0ae1294ffc1484b146884a035e475909b03e4a4dbfb3f9e`
  - `main` `e77799c43916ef9eef92585f505edc3a7846316d9fceb30658534d5e14fd0402`
- 本次复核结果摘要：

| PR head | 复核命令 | 结果 |
|---------|----------|------|
| `5eee39f` | `pnpm check` | 通过；shared 14、server 10 |
| `152776c` | `pnpm check` | 通过；shared 14、server 10 + 6 PG skipped |
| `89ca9b6` | `pnpm check` | 通过；shared 17、server 24 + 7 PG skipped |
| `00ef4ce` | `pnpm check` | 通过；shared 18、server 43 + 7 PG skipped |
| `1719793` | `pnpm check` | 通过；shared 21、server 74 + 8 PG skipped |
| `2d75b57` | `pnpm check` | 通过；shared 21、mobile 36、server 74 + 8 PG skipped |
| `eddeec9` | `pnpm check` | 通过；shared 25、mobile 42、server 100 + 10 PG skipped |
| `c3eaf9e` | `pnpm check` | 通过；shared 25、mobile 51、server 100 + 10 PG skipped |
| `71828d5` | `pnpm check` | 通过；shared 25、mobile 55、server 104 + 10 PG skipped |
| `60186e8` | `pnpm check`、`pnpm build` | 通过；shared 25、mobile 55、server 104 + 10 PG skipped；tsup 产出 `dist/index.js` + `dist/migrate-cli.js`，Next build 通过 |
| `5322da7`（PR11） | `pnpm check` | 通过；shared 53、mobile 62、server 115 + 14 PG skipped；4 包 typecheck 通过；合并模拟 clean |
| `0c980a2`（PR12） | `pnpm check`、`pnpm build`、`pnpm --filter @yai/mobile visual:matrix`、`npx expo export --platform ios` | 通过；shared 53、mobile 77、server 115 + 14 PG skipped；tsup + Next build 通过；visual:matrix 3 项通过；expo export 792 modules / 2.7MB；合并模拟树与 `0c980a2` 一致 |

> 未执行项：PostgreSQL 集成测试（无 PG 实例；v1.1 为 14 个 PG 用例，仅作者记录在 PG 17.12 + pgvector 实测通过）、Docker 构建/运行（无 Docker 守护进程）、GitHub Actions 实际运行、真实上游/搜索/embedding/IAP/短信邮件凭据联调、真机/模拟器验收与真实截图（含 v1.1 主题 3×4×3 真机截图与无障碍）。`expo export` 已在 `0c980a2` 本次复核运行通过（792 modules / 2.7MB）；PR1–PR10 的 `expo export` 仍为作者记录。
