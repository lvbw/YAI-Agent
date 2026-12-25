# YAI-Agent

移动优先的「可自带模型 AI 智能体」：内置模型开箱即用，自有模型不被锁定。

首版 MVP 只赢两条主线：

- **内置模型对话**：YAI 极速 / YAI 深度两档，零配置，扣平台额度。
- **配置并使用自有模型**：OpenAI、Anthropic、DeepSeek、OpenAI 兼容、Ollama 本地五个入口；密钥仅保存在本机、请求直连、不扣平台额度。

> 当前状态：**v1.0 可运行脚手架**（2026-12-24）；**Phase 2 已落地 Postgres 数据层、验证码认证与分享归属鉴权、内置模型真实上游网关、研究与文档真实管线、移动端完整页面与交互、IAP 与账号能力**（2026-12-25）；**v1.1 个性化 P0 契约层 / 主题系统 / 提示词编排 / 服务端持久化与接口（P0-1 ~ P0-4）已落地**（`feat/v1.1-personalization-p0-core`，基线 `60186e8`），移动端个性化页面与入口（P0-5）留待下一任务，P1 记忆 / 自建智能体仅保留入口 / 验收映射、迁移表与 feature flag（默认关闭），详见 [ADR-0002-personalization-v1.1](docs/ADR-0002-personalization-v1.1.md)。服务端会话、消息、额度账本、分享、附件、文档块、订阅、游客会话等已切换为 Postgres 持久化；`x-user-id` 占位已替换为验证码登录（Bearer 会话令牌），分享创建 / 撤销已加登录与归属校验；`YAI_MODEL_MODE=upstream` 已接入 OpenAI 兼容的 YAI 云 / 合规 API 网关（含超时 / 重试 / 错误映射 / SSE 流式解析，已用本地 mock upstream 验证，真实 `YAI_CLOUD_*` 凭据联调待环境提供）；研究助手已接入真实检索管线（≥5 来源校验、注入防护、引用可追溯、产物 MD / PDF 导出），文档助手已接入上传 / 解析 / 分块 / pgvector 检索 / 真实页码段落引用与拒答（mock provider 零外部依赖可跑，真实搜索 / embedding 凭据待环境提供）；移动端已补齐启动 / 登录 / 对话 / 智能体 / 模型 / 配置 / 我的 / 额度流水 / 我的分享 9 页面 + 浮层，覆盖验证码登录、游客 1 次内置通用对话、会话切换、Key 保存与删除、额度浮层、文档上传与引用定位、研究产物导出、数据导出与删除、IAP 模拟购买 / 恢复购买与 Pro 有效期（详见 [移动端实现说明](docs/MOBILE-APP.md)；未在真机 / 模拟器运行，原生 Keychain、文件选择、分享与真实商店购买待设备验收）；第 5 项账号能力已实现订阅 / IAP 收据校验（Apple `verifyReceipt` / Google `subscriptionsv2` / 本地 mock 可插拔 provider）、恢复购买、Pro 权益与额度幂等更新 / 到期降级、游客 1 次内置通用对话、会话云同步 CRUD / 消息、我的分享列表与额度流水；真实商店凭据 / 沙箱与真机结算待后续。详见 [实现边界说明](docs/IMPLEMENTATION-BOUNDARIES.md)、[ADR-0002 个性化](docs/ADR-0002-personalization-v1.1.md) 与 [ADR-0002 研究与文档管线](docs/ADR-0002-research-document-pipeline.md)。

## 快速开始

要求：Node.js ≥ 22、pnpm 10、PostgreSQL 16+（含 `pgvector` 扩展）。

```bash
pnpm install

# 1) 启动 Postgres（本地已有实例可跳过）
docker run -d --name yai-pg -p 5432:5432 \
  -e POSTGRES_USER=yai -e POSTGRES_PASSWORD=yai -e POSTGRES_DB=yai \
  pgvector/pgvector:pg16

# 2) 配置环境变量（服务端与迁移脚本只读进程环境变量，不自动加载 .env）
cp .env.example .env
set -a && source .env && set +a   # 或在启动命令前显式 export DATABASE_URL 等变量

# 3) 建表 / 迁移（幂等；读取 DATABASE_URL）
pnpm db:migrate

# 4) 服务端（默认 Mock 模型模式，无需上游 Key）
pnpm dev
# → http://localhost:8787/healthz

# 5) Web 只读分享页
pnpm dev:web
# → http://localhost:3000

# 6) 移动端（Expo；默认连接 http://localhost:8787，可用 EXPO_PUBLIC_API_BASE_URL 覆盖）
pnpm dev:mobile
# 真机 / 模拟器联调提示：服务端需设置 PUBLIC_API_BASE_URL 为设备可达地址；移动端会自动把预签名上传地址中的
# localhost / 127.0.0.1 改写为当前 API host。
```

验证与构建：

```bash
pnpm check          # 全仓 TypeScript 类型检查 + 单元测试（shared 53 + mobile 62 + server 115 单测；设置 TEST_DATABASE_URL 后另含 14 个 Postgres 集成测试）
pnpm build          # 服务端 tsup + Web next build
pnpm --filter @yai/mobile test        # 移动端核心逻辑 + API 客户端单测（vitest）
cd apps/mobile && npx expo export --platform ios --output-dir /tmp/yai-export  # 可选：仅验证 Metro 打包

# Postgres 集成测试（独立测试库，会清空表数据；未设置 TEST_DATABASE_URL 时自动跳过）
TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test
```

环境变量：参考 [.env.example](.env.example)。`DATABASE_URL` 为服务端必填（未注入仓储时）；`DATABASE_SSL=require` 用于托管数据库强制 TLS；`AUTH_CODE_SECRET` 用于验证码 HMAC 摘要与上传预签名（生产环境必填）。服务端默认 `YAI_MODEL_MODE=mock`；切换真实上游时设为 `upstream` 并填写 `YAI_CLOUD_*`（缺失 / 空白会在启动时直接报错；`YAI_CLOUD_BASE_URL` 非本地必须 `https://`，生产环境一律 `https://`，非生产本地 mock upstream 可用 `http://127.0.0.1` / `http://localhost`）。上游超时与重试由 `YAI_UPSTREAM_TIMEOUT_MS`（默认 15000）、`YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS`（默认 60000）、`YAI_UPSTREAM_MAX_RETRIES`（默认 2）、`YAI_UPSTREAM_RETRY_BASE_DELAY_MS`（默认 300）、`YAI_UPSTREAM_RETRY_MAX_DELAY_MS`（默认 5000）控制；仅在首个 delta 输出前对网络错误 / 首包超时 / 408 / 429 / 5xx 重试并遵守 `Retry-After`，失败统一映射为 SSE `UPSTREAM_ERROR`（502，0 扣费），不记录上游响应体。开发 / 测试环境 `/api/v1/auth/code` 响应包含 `devCode` 便于联调，生产环境不返回验证码。

研究与文档管线默认 `YAI_SEARCH_MODE=mock`、`YAI_EMBEDDING_MODE=mock`，无需任何外部凭据即可跑通检索 / 上传 / 解析 / 分块 / pgvector 检索 / 引用校验 / MD+PDF 导出；切真实外部依赖时配置 `YAI_SEARCH_MODE=tavily|searxng`（`YAI_SEARCH_BASE_URL` / `YAI_SEARCH_API_KEY`）与 `YAI_EMBEDDING_MODE=openai-compatible`（`YAI_EMBEDDING_BASE_URL` / `YAI_EMBEDDING_API_KEY` / `YAI_EMBEDDING_MODEL` / `YAI_EMBEDDING_DIMENSIONS`）。附件与产物默认写入本地磁盘 `YAI_STORAGE_DIR`（留空为 `<cwd>/data/storage`，已加入 `.gitignore`；S3 兼容驱动待凭据接入）；PDF 中文字体自动探测系统 Noto Sans CJK / 文泉驿，也可用 `YAI_PDF_FONT_PATH` 指定。`YAI_ALLOW_PRIVATE_FETCH=true` 仅用于本地联调，生产环境禁止。

IAP 默认 `IAP_MODE=mock`（零外部依赖，接受 `mock_iap:` 开头的模拟收据 / `purchaseToken`，本地可验证校验、幂等、恢复购买与 Pro 额度更新）；切真实商店时设 `IAP_MODE=live` 并配置 `IAP_APPLE_SHARED_SECRET`（及可选 `IAP_APPLE_BUNDLE_ID` / 端点）、`IAP_GOOGLE_ACCESS_TOKEN`、`IAP_GOOGLE_PACKAGE_NAME` 与 `IAP_PRODUCT_IDS`（默认 `yai.pro.monthly,yai.pro.yearly`），缺失凭据或非本地 HTTP 端点会在启动时报错。游客体验默认 1 次内置通用对话（`GUEST_SESSION_TTL_SECONDS` / `GUEST_MAX_PER_IP_PER_HOUR`），令牌存 Keychain / Keystore 且不建账号资产。移动端 `EXPO_PUBLIC_IAP_MODE=mock` 为本地模拟购买（不产生真实扣费）；真实商店凭据、沙箱与真机结算待后续验证。

容器镜像（构建上下文均为仓库根目录）：

```bash
docker build -f apps/server/Dockerfile -t yai-server:local .

# 服务端镜像：先对 DATABASE_URL 指向的数据库执行迁移（幂等；镜像内已含 migrations/ 与编译后的迁移入口）
docker run --rm --add-host=host.docker.internal:host-gateway \
  -e DATABASE_URL=postgres://yai:yai@host.docker.internal:5432/yai \
  yai-server:local node dist/migrate-cli.js

# 生产模式（NODE_ENV=production）：DATABASE_URL 与 AUTH_CODE_SECRET 必填，CORS_ORIGINS 不得为 *
docker run --rm --add-host=host.docker.internal:host-gateway \
  -p 8787:8787 \
  -e DATABASE_URL=postgres://yai:yai@host.docker.internal:5432/yai \
  -e AUTH_CODE_SECRET=replace-with-strong-random-secret \
  -e CORS_ORIGINS=https://your-web-origin \
  yai-server:local

docker build -f apps/web/Dockerfile \
  --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com -t yai-web:local .
docker run --rm -p 3000:3000 yai-web:local
```

上述服务端迁移与启动示例都需把 `DATABASE_URL` 指向容器可达的 PostgreSQL；示例用 `host.docker.internal` 访问宿主机上的 `yai-pg`（Linux 依赖 `--add-host=host.docker.internal:host-gateway`，Docker Desktop 可省略）。镜像运行阶段不包含 `pnpm` / `tsx`，迁移入口为 `node dist/migrate-cli.js`。

CI：push / PR 到 `main` 时由 `.github/workflows/ci.yml` 启动 `pgvector/pgvector:pg17` service，执行 `pnpm install --frozen-lockfile`、`pnpm db:migrate`（对测试库执行迁移）、`pnpm check`（设置 `TEST_DATABASE_URL`，运行含 Postgres 集成测试的全量测试）与 `pnpm build`。

## 仓库结构

```
apps/
  mobile/    Expo（iOS / Android）：启动 / 登录 / 对话 / 智能体 / 模型 / 配置 / 我的；安全存储、BYOK 直连、会话与导出
  server/    Fastify：内置模型 SSE 对话、额度、智能体运行时、只读分享、Postgres 仓储
    migrations/   SQL 迁移脚本（0001_init.sql、0002_auth.sql、0003_documents_research.sql、0004_iap_account.sql、0005_pagination_indexes.sql、0006_v1_1_p0_personalization.sql、0007_v1_1_p1_personalization.sql）
    src/db/       连接池、迁移执行器、仓储接口与 Postgres 实现
    src/modules/auth/       验证码登录、会话令牌、刷新 / 登出与防刷限流
    src/modules/guest/      游客体验会话（1 次内置通用对话、原子扣减与 IP 限流）
    src/modules/subscriptions/  IAP 收据校验（mock / Apple verifyReceipt / Google subscriptionsv2）、恢复购买、Pro 权益与额度同步
    src/modules/personalization/  人设 / 快捷指令 / 预置播种 / 版本冲突 / 上限事务锁（P0）
    src/modules/models/     内置模型网关（mock 与真实上游 OpenAI 兼容 SSE、超时 / 重试 / 错误映射）
    src/modules/research/   研究检索（mock / Tavily / SearXNG）、安全抓取、来源校验与注入防护
    src/modules/documents/  上传 presign / 解析（PDF·Word·TXT）/ 分块 / embedding / pgvector 检索
    src/modules/artifacts/  产物落库与 Markdown / PDF 导出
    src/storage/            对象存储抽象与本地磁盘驱动（S3 驱动待接入）
  web/       Next.js：只读分享页 /s/[token]
packages/
  shared/    跨端契约：模型预设、BYOK 直连客户端、SSE 事件、额度、智能体、认证、文档上传，以及 v1.1 个性化 / 主题 / PromptAssembler / config 契约
docs/
  ADR-0001-architecture.md               技术栈、双平面模型接入、安全与成本边界
  ADR-0002-personalization-v1.1.md       v1.1 个性化影响评估、数据 / 提示词 / 接口 / 主题 / 注册表决策
  ADR-0002-research-document-pipeline.md 真实研究检索与文档管线决策（provider / 分块 / 引用 / 导出）
  MOBILE-APP.md                          移动端 9 页面 + 登录 + 浮层、v1.1 主题系统与个性化数据层、存储边界、验证情况与遗留
  IMPLEMENTATION-BOUNDARIES.md           模块接口、契约、红线、23 条 AC 映射（17 条基线 + AC-D01–D06）与待办
```

## 核心边界（不可绕过）

1. **密钥只在本机**：`apiKey` 存 iOS Keychain / Android Keystore；服务端没有任何接收 `apiKey` 的接口；不进日志、导出包、云同步、分享快照。
2. **自有模型设备端直连**：请求只去用户配置的服务商或局域网 Ollama，不经过 YAI 服务端，不扣平台额度。
3. **不自动回退、不自动扣费**：自有模型失败不自动切内置；切内置前展示预估并需确认；额度不足发送前阻断，失败不扣，停止按已产生内容扣，不静默超额。
4. **不做**：模型权重上传、手机端本地推理、Agent 市场、多 Agent、团队 RBAC、私有化、广告；自建智能体不加工具 / 知识库；不做不可见记忆。
5. **v1.1 个性化不越权**：人设 / 自建提示词 / 记忆不得覆盖平台安全与智能体任务契约（引用 / 拒答 / 结构）；外观只存设备本地；P1 记忆 / 自建智能体受 feature flag 控制，关闭时不影响 P0 主线；BYOK 端侧组装 system prompt、不改变直连与计费边界、不复制 Key。

## 服务端接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/healthz` | 健康检查 |
| GET | `/api/v1/models/builtin` | 内置两档模型 |
| GET | `/api/v1/agents` | 通用 / 研究 / 文档 + P1 写作（禁用态） |
| GET | `/api/v1/config` | feature flags（P1 默认关闭）、上限与 `promptVersion` |
| GET / PUT | `/api/v1/personalization/persona` | 账号级人设与自定义指令（需登录；`version` / `baseVersion` 409） |
| GET / POST / PATCH / DELETE | `/api/v1/personalization/quick-commands`、`/:id` | 快捷指令（≤20 条、预置只播种一次、软删除、需登录） |
| POST | `/api/v1/auth/code`、`/api/v1/auth/verify`、`/api/v1/auth/refresh`、`/api/v1/auth/logout` | 手机号 / 邮箱验证码登录、令牌轮换与登出（非生产返回 `devCode`） |
| POST | `/api/v1/auth/guest` | 领取游客体验令牌（1 次内置通用对话；不建账号资产） |
| GET | `/api/v1/quota`、`/api/v1/quota/ledger` | 当前登录用户额度（读取前同步到期订阅）与额度流水 |
| POST | `/api/v1/chat/stream` | 内置模型 SSE 流式对话（登录令牌或游客令牌；含步骤 / 来源 / 产物 / 用量事件；登录用户持久化会话与消息，游客仅 `general` 1 次 0 扣费；研究 / 文档执行真实管线） |
| POST / GET / DELETE | `/api/v1/shares`、`/api/v1/shares/:token` | 创建 / 我的分享列表 / 公开读取 / 撤销（创建与撤销需登录且仅创建者，非本人 403）只读分享 |
| GET / POST / PATCH / DELETE | `/api/v1/sessions`、`/api/v1/sessions/:id`、`/api/v1/sessions/:id/messages` | 会话云同步（需登录且仅本人；列表 / 创建 / 改名 / 删除 / 拉取消息） |
| POST / GET | `/api/v1/subscriptions/verify`、`/restore`、`/api/v1/subscriptions` | IAP 收据校验（Apple / Google / mock）、恢复购买、Pro 权益与额度更新、订阅状态 |
| POST / PUT / POST | `/api/v1/uploads/presign`、`/api/v1/uploads/:id/content`、`/api/v1/uploads/:id/complete` | 附件上传（PDF / Word / TXT ≤20MB；预签名直传 → 解析分块索引） |
| GET | `/api/v1/documents`、`/api/v1/documents/:id` | 文档助手文件范围与真实分块（需登录且仅本人） |
| POST | `/api/v1/artifacts/:id/export?format=md\|pdf` | 产物导出（需登录且仅本人；Markdown / PDF 同源，完成后才可导出） |

数据层：`apps/server/migrations/0001_init.sql`、`0002_auth.sql`、`0003_documents_research.sql`、`0004_iap_account.sql`、`0005_pagination_indexes.sql`、`0006_v1_1_p0_personalization.sql`、`0007_v1_1_p1_personalization.sql` 建表，`apps/server/src/db/repositories/types.ts` 定义仓储接口，`apps/server/src/db/repositories/postgres/` 提供 Postgres 实现；`pnpm db:migrate` 执行迁移。认证：`Authorization: Bearer <accessToken>` 会话令牌（验证码默认 5 分钟有效，access 默认 2 小时，refresh 默认 30 天）；游客使用 `gst_` 前缀游客令牌仅可访问 1 次内置通用对话；未登录返回 401，游客次数用尽返回 401 `GUEST_CHAT_EXHAUSTED`，无权限返回 403，验证码 / 登录限流返回 429。IAP 收据校验默认 mock 模式可用，真实商店凭据 / 沙箱与移动端真实 IAP SDK 待后续接入。防刷限流当前为进程内实现（多实例部署前需切换 Redis），短信 / 邮件发送供应商待接入。

接口细节、SSE 事件与错误码见 [docs/IMPLEMENTATION-BOUNDARIES.md](docs/IMPLEMENTATION-BOUNDARIES.md)。

## 文档

- [ADR-0001：技术栈与架构](docs/ADR-0001-architecture.md)
- [ADR-0002：v1.1 个性化架构评估与决策](docs/ADR-0002-personalization-v1.1.md)
- [ADR-0002：真实研究检索与文档管线](docs/ADR-0002-research-document-pipeline.md)
- [移动端实现说明（Phase 2 第 4 项）](docs/MOBILE-APP.md)
- [实现边界说明（全栈开发工程师）](docs/IMPLEMENTATION-BOUNDARIES.md)
- 需求材料：`YAI-Agent-MVP-PRD-v1.1`、`YAI-Agent-MVP-Prototype`、`YAI-Agent-MVP-v1.1-Change-Notes`（团队共享目录 `mvp-v1.1/`）；v1.0 材料见 `mvp-v1/`

## License

[Apache-2.0](LICENSE)
