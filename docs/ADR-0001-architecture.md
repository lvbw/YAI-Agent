# ADR-0001：YAI-Agent MVP 技术栈与架构

- 状态：已接受（2026-12-24）；**v1.1 个性化修订见 [ADR-0002](./ADR-0002-personalization-v1.1.md)（2026-12-25）**
- 决策人：架构师
- 依据：`YAI-Agent-MVP-PRD-v1.0`、`YAI-Agent-MVP-Prototype`；v1.1 增量依据 PRD v1.1 / 原型 v1.1 / 变更说明
- 适用范围：首版 MVP（iOS / Android App + Web 只读分享页；两条主线 17 条验收标准；v1.1 增补个性化 6 条验收标准，合计 23 条）
- 代码基线：`60186e8`（Phase 2 集成完成）+ `feat/v1.1-personalization-p0-core`（v1.1 P0 契约 / 主题 / 提示词 / 服务端持久化与接口）+ `feat/v1.1-personalization-p0-mobile`（移动端个性化页面 / 入口 / 账号级同步与 409 冲突 / P1「逐步开放」占位 / 3×4×3 矩阵回归）

## 1. 背景与硬约束

仓库从零开始，技术栈未定。首版只赢两条主线：

- **主线 A · 内置模型对话**：YAI 极速 / YAI 深度两档，零配置，扣平台额度。
- **主线 B · 配置并使用自有模型**：OpenAI、Anthropic、DeepSeek、OpenAI 兼容、Ollama 本地五个入口，不扣平台额度。

以下约束是验收硬门槛，架构必须从结构上保证，而不是靠约定：

1. **密钥只在本机**：Key 不进入服务端请求、日志、导出包、云同步、分享快照（AC-B07）。
2. **不自动回退、不自动扣费**：自有模型失败不自动切内置；切到内置前展示预估并需用户确认（AC-B06）。
3. **额度不静默超额**：发送前预估与阻断/确认，完成后实扣，失败不扣，停止按已产生内容扣（AC-A02 / FR-12）。
4. **任务交付可信**：研究 ≥5 个来源且正文带引用；文档引用必须定位到真实页码/段落，无依据明确拒答（AC-A04 / AC-A05）。
5. **明确不做**：模型权重上传、手机端本地推理、Agent 市场、多 Agent、团队 RBAC、私有化、广告、多档会员。
6. **团队小、周期短**：优先减少语言与基础设施数量，保证可测试、可验收、可上线。

## 2. 关键决策

| # | 决策 | 选择 | 备选方案 | 理由 |
|---|------|------|----------|------|
| D1 | 语言与仓库形态 | TypeScript + pnpm workspaces monorepo | Flutter + Python；React Native + FastAPI；原生双端 | 客户端、服务端、Web 共用一套语言与契约（Zod / 类型），小团队交付最快；问题域不需要 Python 专属能力 |
| D2 | 移动端 | Expo（React Native）SDK 58 + TypeScript | Flutter；原生 iOS/Android；uni-app | 双端一套代码；`expo-secure-store` 直连 Keychain / Keystore；`expo/fetch` 支持原生流式；EAS 构建与 OTA |
| D3 | Web | Next.js 16 App Router，仅 `/s/[token]` 只读分享页 | Vite SPA；服务端模板渲染 | SSR 便于分享预览；范围严格限定为只读，不含编辑、对话、登录 |
| D4 | 服务端 | Node 22 + Fastify 5 + Zod 4 + pino | NestJS；Hono；Python FastAPI | 轻量、SSE 支持直接、schema 校验与日志脱敏开箱可用；避免 Nest 样板拖慢 MVP |
| D5 | Agent 编排 | 自研显式状态机 / 管线（`AgentRuntime`），P0 不引入 LangGraph | LangGraph.js / Python LangGraph；OpenAI Agents SDK | 只有 3 个固定智能体；验收对步骤、引用、拒答、停止、扣费要求确定性，自研 loop 更可控、可测；接口已抽象，P1 复杂化后再评估 LangGraph |
| D6 | 数据层 | PostgreSQL 16 + pgvector；Redis 7（按需）；S3 兼容对象存储 | SQLite；MongoDB；独立向量库（Qdrant） | 单库覆盖关系数据与文档向量；P0 不做独立知识空间，运维最简。脚手架阶段用内存实现 + 仓储接口，不阻塞本地运行 |
| D7 | 模型接入 | **双平面**：内置模型走服务端 `ModelGateway`；BYOK 走设备端直连 | 服务端统一代理全部模型（含 BYOK） | 只有设备端直连才能同时满足「Key 不出本机」「不经过平台」「本地 Ollama 请求不出局域网」；详见第 3 节 |
| D8 | 流式协议 | REST + SSE（`text/event-stream`）+ 共享 Zod 事件契约 | WebSocket；JSONL | 单向流足够；移动端与代理友好；易测试；停止用客户端 abort，服务端感知连接关闭 |
| D9 | 部署形态 | 服务端单容器；Web 独立容器/静态托管；移动端 EAS 构建；开发期零基础设施可跑 | 单体全栈；Serverless | 与上线角色对齐：内置模型上游走合规 API 网关，中国区单地域（PRD Q1 默认）；DB / Redis / 对象存储 Phase 2 接入 |
| D10 | 身份与支付 | 手机号/邮箱验证码（TBD）+ 应用内购买（IAP）；服务端只管权益与额度账本 | 自建支付；第三方登录 | 跟随 PRD Q2/Q3 默认；BYOK 永久免费，Pro 测试价 ¥39/月、年付 ¥299 |

## 3. 「用户上传模型」的技术边界（核心）

> 先对齐术语：MVP 里的「用户上传模型」指 **自带模型接入（BYOK / 自定义端点）**，不是上传模型权重文件。  
> 首版 **不提供 GGUF / safetensors 上传**，**不做手机端本地推理**，**不托管用户模型权重**，**不代理自有模型流量**。

### 3.1 五种接入方式

| 入口 | 协议与默认端点 | 鉴权 | 连接测试 | 推理位置 | P0 说明 |
|------|----------------|------|----------|----------|---------|
| OpenAI | OpenAI Chat Completions 兼容；默认 `https://api.openai.com/v1` | `Authorization: Bearer <key>` | `GET {base}/models`，404/405 回退最小 `POST /chat/completions` | OpenAI 云 | Base URL / 模型名可编辑以支持代理；仅文本 |
| Anthropic | Anthropic Messages API；默认 `https://api.anthropic.com/v1` | `x-api-key` + `anthropic-version: 2023-06-01` | `GET {base}/models`（带 Anthropic 头） | Anthropic 云 | 流式解析 `content_block_delta`；system 单独字段；连续同角色消息合并 |
| DeepSeek | OpenAI 兼容；默认 `https://api.deepseek.com/v1` | `Authorization: Bearer <key>` | 同 OpenAI | DeepSeek 云 | 同 OpenAI 协议 |
| OpenAI 兼容 | 用户填写 Base URL + Key + 模型名；`POST {base}/chat/completions` | `Authorization: Bearer <key>` | `GET {base}/models`，失败回退最小 chat | 用户指向的端点（云端或自建） | 覆盖 vLLM、LM Studio、One API、第三方聚合/国产模型兼容端点；非本地端点强制 HTTPS，本地/局域网允许 HTTP；仅文本 |
| Ollama 本地 | Ollama 的 OpenAI 兼容端点，默认 `http://localhost:11434/v1` | 无需 Key（可留空） | `GET {base}/models` | 用户电脑 / NAS（局域网） | 不在手机、不在 YAI 云；真机需填局域网 IP；P0 不做自动发现/穿透（P1 桌面伴侣） |

统一实现位于 [`packages/shared/src/byok.ts`](../packages/shared/src/byok.ts)：

- `validateModelConfig`：字段级校验（Base URL http(s)、云端 Key 必填且长度 ≥8、模型名必填、禁止 URL 内嵌凭证）。
- `testByokConnection`：设备端测试，超时 10s 可取消；先 `GET /models` 校验鉴权与模型列表（按前缀匹配兼容日期后缀），端点未实现时回退最小 chat 请求；错误映射为 `AUTH / FORBIDDEN / NOT_FOUND / MODEL_NOT_FOUND / RATE_LIMIT / UPSTREAM / TIMEOUT / NETWORK / ABORTED`。
- `streamByokChat`：设备端直连流式文本对话，支持 OpenAI 兼容与 Anthropic 两种 SSE 格式；停止时由调用方 abort，已输出增量由调用方保留。
- 移动端通过 [`apps/mobile/src/providers/directClient.ts`](../apps/mobile/src/providers/directClient.ts) 注入 `expo/fetch` 调用上述函数。

### 3.2 请求路径与推理位置

```
内置模型：  App ──REST/SSE──► YAI Server ──► YAI 云 / 合规 API 网关 ──► 上游模型       （扣额度）
自有云模型：App ──HTTPS 直连──────────────────────────────────────► 服务商 API          （不扣额度）
本地模型：  App ──局域网 HTTP/HTTPS──────────────────────────────► 用户 Ollama         （不出局域网，不扣额度）
```

- 手机端不执行推理；YAI 不托管模型权重、不代理 BYOK 流量。
- **会话文本同步**：按 PRD 共享规则，登录用户会话文本可同步到 YAI 云用于历史；密钥、请求头、原始 Key 永不进入同步。BYOK 对话的「数据去向」提示需同时说明模型推理去向与历史同步去向；关闭同步时仅本机保存。
- **服务端编排任务（研究 / 文档）与 BYOK 的边界**：检索、文件索引、引用校验、产物生成在 P0 依赖服务端模型运行时，因此：
  - 通用助手的文本对话：任何模型（内置 / 自有 / 本地）都可用；自有 / 本地走设备端直连。
  - 研究助手、文档助手任务：P0 仅由内置模型执行。当前模型为自有 / 本地时，客户端必须显式提示切换到内置模型、展示预估额度、用户确认后才发送（符合「显式切换、不自动回退、不自动扣费」）。
  - P1 可评估「设备端执行模型调用 / 端到端加密中继」让 BYOK 跑任务；P0 不做，避免双向流与密钥上云破坏硬门槛。

### 3.3 密钥与数据安全策略

| 层面 | 策略 |
|------|------|
| 存储 | iOS Keychain（`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`）、Android Keystore（`expo-secure-store`）；禁止 AsyncStorage / SQLite / MMKV / 系统备份；不跨端同步；模型配置元数据仅存本机 |
| 传输 | 非本地端点强制 HTTPS；HTTP 仅允许 localhost / 私有网段 / `.local`；`redirect: 'error'` 防止密钥随重定向泄露；不绕过 TLS 校验、不信任自签名证书（P1 再评估自定义 CA） |
| 服务端 | 不存在接收 `apiKey` 的接口；所有请求 schema 使用 `strictObject`，额外字段直接 400；pino 对 `authorization` / `x-api-key` / `apiKey` 脱敏；错误信息与上游响应体不落日志 |
| 界面 | Key 默认隐藏、可切换显示（仅当前输入）；不提供「查看已保存明文 Key」；删除模型二次确认并同步删除 Key；删除当前模型自动回退 YAI 极速并保留上下文；取消无副作用 |
| 导出 / 分享 | 导出配置只含元数据（provider、name、baseUrl、model），不含 Key；分享快照使用白名单 schema，从结构上拒绝 `apiKey` 等字段；分享 token 为 256-bit 随机值，可撤销（410） |
| 数据去向 | 上下文条始终显示：内置 → YAI 云；自有 → 直连服务商域名；本地 → 本机/局域网。默认不用于训练 |
| 任务内容 | 研究抓取的网页内容视为不可信输入（提示注入边界）；附件限制 ≤20MB、PDF / Word / TXT，解析失败明确报错 |

### 3.4 成本约束

- **BYOK**：平台推理成本为 0、不扣额度、不承担带宽与代理风险；测试与对话成本由用户直接支付给服务商或本地算力。平台只提供客户端能力与元数据展示。
- **内置模型**：单一对用户单位「额度点」，Free 100 点/月、Pro 1,200 点/月（测试值）；极速 1–2 点/次、深度 6–12 点/次。token → 点数换算通过环境变量配置（`YAI_POINTS_PER_1K_FAST` / `YAI_POINTS_PER_1K_DEEP`），最终由商业化校准（PRD Q2）。
- **扣费护栏**：发送前校验余额（不足阻断；低于预估上限需确认）；完成后按实扣并封顶为剩余额度；失败 0 扣；用户停止按已产生内容扣；绝不出现负数或静默超额。
- **上游护栏**：内置上游走统一网关，便于加限流、并发控制、预算告警、熔断与模型降级；研究任务限制来源数（建议 5–8）与单页抓取上限；文档限制单文件 20MB、分块与 embedding 预算、检索 top-k。
- **防止成本转嫁**：自有模型失败绝不自动切内置、绝不自动扣费——既是产品规则，也是成本边界。

### 3.5 边界与已知风险

- 真机访问 Ollama 需要局域网可达；公司 Wi-Fi 客户端隔离会阻断 → 给出可行动提示，P1 桌面伴侣解决发现与穿透。
- 企业代理 / SSL 拦截会导致 TLS 失败 → 明确报错，不绕过校验。
- iOS / Android 后台流式会被系统挂起 → P0 只保证前台流式；长任务云运行时属 P1 / Pro 能力。
- 不提供 Key 轮换、多 Key 池、用量统计、跨端配置同步（P1）。
- 自有模型能力差异大（图片/文件、`max_tokens` 字段、推理参数）→ P0 只承诺文本；错误必须可行动。
- 合规：BYOK 数据直连第三方服务商，平台不处理推理内容（会话文本同步除外）；隐私政策需明确说明，内置模型上游需走合规 API 网关并完成备案评估（PRD Q1）。

## 4. 系统架构与模块划分

```
┌──────────────── Mobile App（Expo / React Native）────────────────┐
│ 启动 · 对话 · 智能体 · 模型 · 配置自有模型 · 我的                  │
│  BYOK DirectClient ──直连──► 服务商 API / 局域网 Ollama            │
│  Keychain / Keystore（apiKey，仅本机）                            │
└───────────────────────────┬──────────────────────────────────────┘
                            │ REST + SSE（仅内置模型 / 会话 / 额度 / 分享 / 账号）
                            ▼
┌──────────────────── YAI Server（Fastify）────────────────────────┐
│ routes → QuotaService · AgentRuntime · ModelGateway · ShareService │
│  ModelGateway ──► YAI 云 / 合规 API 网关（真实厂商对用户不可见）    │
│  Postgres(+pgvector) / Redis / S3（Phase 2，脚手架为内存实现）      │
└───────────────────────────▲──────────────────────────────────────┘
                            │ 公开只读
                  Web 只读分享页（Next.js `/s/[token]`）
```

| 模块 | 职责 | 边界 / 禁止事项 | 归属 |
|------|------|----------------|------|
| `packages/shared` | 模型预设、BYOK 直连客户端、请求 / SSE / 分享 Zod 契约、额度常量、智能体定义；v1.1 增加个性化 / 主题 / 提示词编排 / 注册表 / config 契约（见 ADR-0002） | 不做 IO 调度、不依赖 React / Node 专属 API；契约变更需架构评审 | 架构师 |
| `apps/mobile` | 页面与交互、本地状态、安全存储、BYOK 直连、服务端 API 客户端；v1.1 增加主题系统与个性化 Hub / 人设 / 外观 / 快捷指令页面与入口、账号级同步与冲突提示 | 绝不把 `apiKey` 发往服务端；自有模型失败不自动回退；外观只存设备本地 | 全栈 |
| `apps/server` | 路由、额度、Agent 运行时、内置模型网关、分享、账号与同步；v1.1 增加个性化配置、快捷指令、提示词组装、注册表（P1 记忆 / 自建智能体受 flag 控制） | 不接收 `apiKey`；不代理 BYOK；日志脱敏；不静默扣费；人设不得覆盖安全 / 任务契约 | 全栈 |
| `apps/web` | 只读分享页 SSR | 不提供编辑、继续对话、登录、订阅 | 全栈 |
| 部署 / 基础设施 | 容器、TLS、Postgres / Redis / S3、EAS 构建、合规网关 | 按第 6 节形态落地；密钥走密钥管理 | 上线角色 |

目录骨架（当前仓库）：

```
YAI-Agent/
├── apps/
│   ├── mobile/                 # Expo App：安全存储、BYOK 直连测试、内置模型目录
│   ├── server/                 # Fastify API：SSE 对话、额度、智能体、分享
│   └── web/                    # Next.js 只读分享页 /s/[token]
├── packages/
│   └── shared/                 # 跨端契约（唯一事实来源）+ BYOK 客户端 + 单测
├── docs/
│   ├── ADR-0001-architecture.md
│   ├── ADR-0002-personalization-v1.1.md
│   ├── ADR-0002-research-document-pipeline.md
│   ├── MOBILE-APP.md
│   └── IMPLEMENTATION-BOUNDARIES.md
├── .env.example
├── pnpm-workspace.yaml
└── package.json
```

## 5. 数据模型（P0 目标，Phase 2 落库）

| 表 | 关键字段 | 说明 |
|----|----------|------|
| `users` | id, phone/email, plan, created_at | 游客不建账号资产；登录后合并（TBD） |
| `sessions` | id, user_id, agent_id, title, created_at, updated_at | 每个智能体独立会话；模型为全局选择 |
| `messages` | id, session_id, role, content, model_source, model_label, steps, sources, artifact_id, usage, finish_reason, created_at | 旧消息保留原模型标注；BYOK 消息只存文本与模型标签，不存 Key / 请求头 |
| `artifacts` | id, session_id, message_id, title, format(md/pdf), file_key, meta | 产物完成后才可导出 |
| `attachments` | id, user_id, session_id, name, mime, size_bytes, status, storage_key | 状态：indexing / ready / failed |
| `document_chunks` | id, attachment_id, page, paragraph, content, embedding vector | 引用必须映射到真实页码 / 段落 |
| `quota_accounts` / `quota_ledger` | user_id, plan, period, total, used；ledger(delta, reason, ref_id) | 预估 / 实扣 / 停止 / 失败可审计 |
| `shares` | token, user_id, snapshot_json, revoked_at, created_at, expires_at | 快照白名单；撤销后 410 |
| `subscriptions` | user_id, plan, provider, original_transaction_id, expires_at, status | IAP 收据校验与恢复购买 |

**自有模型配置不进入服务端数据库**：`providerId / name / baseUrl / model` 存设备本地，`apiKey` 存 Keychain / Keystore；导出配置由设备端生成元数据，跨端同步配置列为 P1。

**v1.1 新增（详见 ADR-0002 第 2.1 节；迁移重编号为 `0006` / `0007`）**：

| 表 / 字段 | 优先级 | 说明 |
|-----------|--------|------|
| `user_personas` | P0 | 全局人设：`role(≤40) / style / instructions(≤500)`、`version`、`updated_at`；账号级 |
| `user_personalization_settings` | P0 | 预置播种标记、记忆开关（P1 预留）、并发限流锁 |
| `quick_commands` | P0 | 快捷指令：标题 / 内容 / 作用域 / 预置标记 / 排序 / 软删除；每用户 ≤20 |
| `messages.meta`（新增 jsonb） | P0 | `personaLabel / memoryCount / customAgentId / promptVersion` 快照；旧消息 `{}` |
| `memories` | P1（flag） | 可见记忆：内容 ≤200、类型、来源、软删除；建议 ≤100 条 |
| `custom_agents` | P1（flag） | 自建智能体：名称 / 头像 / 提示词 / 绑定模型 ID / 风格继承；无工具与知识库字段；≤10 个 |

外观（明暗 / 主题色 / 字号）为**设备级本地存储**，不进入服务端 DB；自建智能体绑定模型只存 ID，不复制 Key。

## 6. 部署与运行形态

- **本地开发**：`pnpm install` → `pnpm dev`（服务端 Mock 模式，零外部依赖）→ `pnpm dev:web`；移动端 `pnpm dev:mobile` 用 Expo Go / 模拟器。
- **生产服务端**：Node 22 单容器运行 `apps/server/dist/index.js`（`pnpm --filter @yai/server build`），置于 TLS 反向代理后；健康检查 `GET /healthz`。
- **生产 Web**：Next.js 独立容器（`pnpm --filter @yai/web build && start`），只暴露 `/s/[token]`。
- **移动端**：EAS Build 产出 iOS / Android 包；上线前确认 ATS / Android 明文流量仅限本地网段。
- **数据与中间件（Phase 2）**：PostgreSQL 16 + pgvector、Redis 7（限流 / 长任务队列）、S3 兼容对象存储（附件与产物）；地址见 `.env.example`。
- **配置**：`YAI_MODEL_MODE=upstream` 时缺少上游变量会启动失败；`CORS_ORIGINS` 生产不得为 `*`；密钥由部署环境注入，不写入镜像与仓库。
- **合规**：内置模型上游走合规 API 网关（PRD Q1 默认），中国区单地域；数据保留期、隐私政策、生成式 AI 备案由法务 / 上线角色确认（PRD Q4）。
- **CI 门禁**：`pnpm check`（typecheck + 单测）与 `pnpm build`。

## 7. 后果与待决

**收益**：密钥边界由架构保证；共享契约让三端同步演进；服务端无状态、易部署；脚手架零依赖即可联调；后续替换数据库 / 编排框架不改接口。

**代价 / 风险**：设备端直连意味着无法做服务端审计、代理重试与统一限流；Ollama 真机连通性依赖局域网；研究 / 文档任务暂不能使用自有模型；自研编排需自己补齐重试、超时与观测；Expo 原生能力受限时需 dev build / config plugin。

**待决（不阻塞开工，按默认推进）**：

| 项 | 默认 | 责任方 |
|----|------|--------|
| 内置模型上游与备案（PRD Q1） | 合规 API 网关承接两档；自托管作成本优化 | 架构 / 法务 / 上线 |
| Free / Pro 额度与价格（Q2） | Free 100 点、Pro 1,200 点；¥39/月、¥299/年 | 商业化 / 财务 |
| 游客额度与登录时机（Q3） | 游客 1 次内置对话；保存 / 切自有 / 同步 / 购买时登录 | 增长 / 账号 |
| 数据保留与训练（Q4） | 默认不训练；保留期与删除 SLA 待法务确认 | 法务 / 安全 |
| 分享域名与权限（Q5） | 公开只读、可撤销、不要求访客登录；域名待定 | 平台 / 安全 |
| 自有模型图片 / 文件（Q6） | P0 只承诺文本 | 产品 / 研发 |
| 登录方式 | 手机号 / 邮箱验证码 | 账号 |
| PDF 导出引擎 | 服务端生成（与 Markdown 同源）；已由 [ADR-0002](./ADR-0002-research-document-pipeline.md) 落地（pdfkit + CJK 字体） | 全栈 |
| 嵌入模型与检索参数 | 已由 [ADR-0002](./ADR-0002-research-document-pipeline.md) 确定（mock 384 维 / OpenAI 兼容可配；分块 800/100；top-k 5；距离阈值 auto） | 架构 / 全栈 |
| BYOK 跑研究 / 文档任务 | P0 显式切换内置；P1 评估设备端模型调用 | 产品 / 架构 |
| 个性化同步与默认值（v1.1 Q7） | 人设 / 快捷指令 / 记忆 / 自建智能体账号级；外观设备级；记忆初始开启、带明显开关 | 产品 / 架构 |
| 记忆保留期、上限与合规（v1.1 Q8） | 默认不训练；建议上限 100 条；保留期与删除 SLA 待法务 | 法务 / 安全 |
| 记忆注入位置 / 自动提取 / 游客合并 / 插入语义 | 见 ADR-0002 第 4.2 节与 §0.1 产品最终口径 | 产品 / 架构 |

## 8. v1.1 修订摘要（2026-12-25）

按 PRD v1.1 重新评估后，v1.0 的双平面模型接入（内置服务端 / BYOK 设备端直连）、SSE 事件顺序与停止 / 扣费语义、自研 `AgentRuntime`、只读分享与密钥边界**继续成立**；以下四处修订为 v1.1 的核心架构变化：

1. **提示词编排**：新增共享 `PromptAssembler` 与 `PROMPT_ASSEMBLY_VERSION`，按「安全 / 合规 → 智能体任务契约 → 自建提示词（P1）→ 全局人设 / 指令 → 记忆（P1，参考上下文）→ 全局风格 → 任务上下文 → 用户输入」组装；内置与 BYOK 共用同一实现，人设不得覆盖引用 / 拒答 / 安全规则。
2. **智能体注册表**：从 3 个官方智能体的闭集扩展为「官方 + 用户自建（P1）」注册表；`agentId` 放宽为注册表解析的字符串（官方 ID 保留，自建 `ca_<uuid>`）；自建能力硬编码 `tools=false / knowledge=false`，绑定模型只存 ID。
3. **账号级个性化数据与同步**：新增 `user_personas`、`quick_commands`（P0）与 `memories`、`custom_agents`（P1，feature flag）；统一 `version / updatedAt / 软删除` 同步模型；外观为设备级本地存储；P1 关闭时 P0 与 v1.0 主线零影响。
4. **主题系统与消息元数据**：硬编码颜色改为语义 token（light/dark/system × 4 主题色 × 3 档字号）；`message.started` 与 `messages.meta` 增加人设 / 记忆 / 自建智能体 / 提示词版本快照，旧消息不改写。

完整影响评估、接口契约、P0/P1 拆分、实施顺序、风险与待决策见 [ADR-0002](./ADR-0002-personalization-v1.1.md)。
