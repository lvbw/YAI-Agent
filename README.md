# YAI-Agent

移动优先的「可自带模型 AI 智能体」：内置模型开箱即用，自有模型不被锁定。

首版 MVP 只赢两条主线：

- **内置模型对话**：YAI 极速 / YAI 深度两档，零配置，扣平台额度。
- **配置并使用自有模型**：OpenAI、Anthropic、DeepSeek、OpenAI 兼容、Ollama 本地五个入口；密钥仅保存在本机、请求直连、不扣平台额度。

> 当前状态：**架构与可运行脚手架**（2026-12-24）；**Phase 2 已落地 Postgres 数据层、验证码认证与分享归属鉴权、内置模型真实上游网关**（2026-12-25）。服务端会话、消息、额度账本、分享、附件、文档块等已切换为 Postgres 持久化；`x-user-id` 占位已替换为验证码登录（Bearer 会话令牌），分享创建 / 撤销已加登录与归属校验；`YAI_MODEL_MODE=upstream` 已接入 OpenAI 兼容的 YAI 云 / 合规 API 网关（含超时 / 重试 / 错误映射 / SSE 流式解析，已用本地 mock upstream 验证，真实 `YAI_CLOUD_*` 凭据联调待环境提供）；移动端页面、真实检索 / 文档管线、游客额度与 IAP 待实现。详见 [实现边界说明](docs/IMPLEMENTATION-BOUNDARIES.md)。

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

# 6) 移动端（Expo）
pnpm dev:mobile
```

验证与构建：

```bash
pnpm check          # 全仓 TypeScript 类型检查 + 单元测试
pnpm build          # 服务端 tsup + Web next build

# Postgres 集成测试（独立测试库，会清空表数据；未设置 TEST_DATABASE_URL 时自动跳过）
TEST_DATABASE_URL=postgres://yai:yai@localhost:5432/yai_test pnpm --filter @yai/server test
```

环境变量：参考 [.env.example](.env.example)。`DATABASE_URL` 为服务端必填（未注入仓储时）；`DATABASE_SSL=require` 用于托管数据库强制 TLS；`AUTH_CODE_SECRET` 用于验证码 HMAC 摘要（生产环境必填）。服务端默认 `YAI_MODEL_MODE=mock`；切换真实上游时设为 `upstream` 并填写 `YAI_CLOUD_*`（缺失 / 空白会在启动时直接报错；`YAI_CLOUD_BASE_URL` 非本地必须 `https://`，生产环境一律 `https://`，非生产本地 mock upstream 可用 `http://127.0.0.1` / `http://localhost`）。上游超时与重试由 `YAI_UPSTREAM_TIMEOUT_MS`（默认 15000）、`YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS`（默认 60000）、`YAI_UPSTREAM_MAX_RETRIES`（默认 2）、`YAI_UPSTREAM_RETRY_BASE_DELAY_MS`（默认 300）、`YAI_UPSTREAM_RETRY_MAX_DELAY_MS`（默认 5000）控制；仅在首个 delta 输出前对网络错误 / 首包超时 / 408 / 429 / 5xx 重试并遵守 `Retry-After`，失败统一映射为 SSE `UPSTREAM_ERROR`（502，0 扣费），不记录上游响应体。开发 / 测试环境 `/api/v1/auth/code` 响应包含 `devCode` 便于联调，生产环境不返回验证码。

容器镜像（构建上下文均为仓库根目录）：

```bash
docker build -f apps/server/Dockerfile -t yai-server:local .
docker run --rm -p 8787:8787 -e CORS_ORIGINS=https://your-web-origin yai-server:local

docker build -f apps/web/Dockerfile \
  --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com -t yai-web:local .
docker run --rm -p 3000:3000 yai-web:local
```

CI：push / PR 到 `main` 时由 `.github/workflows/ci.yml` 执行 `pnpm install --frozen-lockfile`、`pnpm check`、`pnpm build`。

## 仓库结构

```
apps/
  mobile/    Expo（iOS / Android）：安全存储、BYOK 设备端直连、连接测试
  server/    Fastify：内置模型 SSE 对话、额度、智能体运行时、只读分享、Postgres 仓储
    migrations/   SQL 迁移脚本（0001_init.sql、0002_auth.sql）
    src/db/       连接池、迁移执行器、仓储接口与 Postgres 实现
    src/modules/auth/  验证码登录、会话令牌、刷新 / 登出与防刷限流
    src/modules/models/ 内置模型网关（mock 与真实上游 OpenAI 兼容 SSE、超时 / 重试 / 错误映射）
  web/       Next.js：只读分享页 /s/[token]
packages/
  shared/    跨端契约：模型预设、BYOK 直连客户端、SSE 事件、额度、智能体与认证契约
docs/
  ADR-0001-architecture.md          技术栈、双平面模型接入、安全与成本边界
  IMPLEMENTATION-BOUNDARIES.md      模块接口、契约、红线、17 条 AC 映射与待办
```

## 核心边界（不可绕过）

1. **密钥只在本机**：`apiKey` 存 iOS Keychain / Android Keystore；服务端没有任何接收 `apiKey` 的接口；不进日志、导出包、云同步、分享快照。
2. **自有模型设备端直连**：请求只去用户配置的服务商或局域网 Ollama，不经过 YAI 服务端，不扣平台额度。
3. **不自动回退、不自动扣费**：自有模型失败不自动切内置；切内置前展示预估并需确认；额度不足发送前阻断，失败不扣，停止按已产生内容扣，不静默超额。
4. **不做**：模型权重上传、手机端本地推理、Agent 市场、多 Agent、团队 RBAC、私有化、广告。

## 服务端接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/healthz` | 健康检查 |
| GET | `/api/v1/models/builtin` | 内置两档模型 |
| GET | `/api/v1/agents` | 通用 / 研究 / 文档 + P1 写作（禁用态） |
| POST | `/api/v1/auth/code`、`/api/v1/auth/verify`、`/api/v1/auth/refresh`、`/api/v1/auth/logout` | 手机号 / 邮箱验证码登录、令牌轮换与登出（非生产返回 `devCode`） |
| GET | `/api/v1/quota` | 当前登录用户额度（`Authorization: Bearer`；Postgres 账户与账本） |
| POST | `/api/v1/chat/stream` | 内置模型 SSE 流式对话（需登录；含步骤 / 来源 / 产物 / 用量事件；持久化会话与消息） |
| POST / GET / DELETE | `/api/v1/shares`、`/api/v1/shares/:token` | 创建（需登录）/ 公开读取 / 撤销（需登录且仅创建者，非本人 403）只读分享 |

数据层：`apps/server/migrations/0001_init.sql`、`0002_auth.sql` 建表，`apps/server/src/db/repositories/types.ts` 定义仓储接口，`apps/server/src/db/repositories/postgres/` 提供 Postgres 实现；`pnpm db:migrate` 执行迁移。认证：`Authorization: Bearer <accessToken>` 会话令牌（验证码默认 5 分钟有效，access 默认 2 小时，refresh 默认 30 天）；未登录返回 401，无权限返回 403，验证码 / 登录限流返回 429。防刷限流当前为进程内实现（多实例部署前需切换 Redis），短信 / 邮件发送供应商与游客额度待接入。

接口细节、SSE 事件与错误码见 [docs/IMPLEMENTATION-BOUNDARIES.md](docs/IMPLEMENTATION-BOUNDARIES.md)。

## 文档

- [ADR-0001：技术栈与架构](docs/ADR-0001-architecture.md)
- [实现边界说明（全栈开发工程师）](docs/IMPLEMENTATION-BOUNDARIES.md)
- 需求材料：`YAI-Agent-MVP-PRD-v1.0`、`YAI-Agent-MVP-Prototype`（团队共享目录 `mvp-v1/`）

## License

[Apache-2.0](LICENSE)
