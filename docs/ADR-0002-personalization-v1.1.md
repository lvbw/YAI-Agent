# ADR-0002：v1.1 个性化全局层架构评估与决策

- 状态：已接受（2026-12-25；产品最终口径与 DV-01 ~ DV-21 / Q-07·Q-17·Q-20·Q-23·Q-24 已确认，见 §0.1）
- 决策人：架构师
- 依据：`YAI-Agent-MVP-PRD-v1.1`、`YAI-Agent-MVP-Prototype`（v1.1）、`YAI-Agent-MVP-v1.1-Change-Notes`
- 关联：[ADR-0001 技术栈与架构](./ADR-0001-architecture.md)、[实现边界说明](./IMPLEMENTATION-BOUNDARIES.md)
- 代码基线：`60186e8`（fix/merge-gaps-docker-ci，含 Phase 2 全部集成）；实现分支 `feat/v1.1-personalization-p0-core`
- 落地说明：本文最初基于 `e77799c` 编写；落地到 `60186e8` 时迁移编号重排为 `0006_v1_1_p0_personalization.sql` / `0007_v1_1_p1_personalization.sql`（不覆盖已有 `0001`–`0005`），并复用现有认证 / Postgres 仓储 / Expo 页面与共享 `AGENTS` 目录，不另起技术栈。

## 0.1 实现状态与产品最终口径（2026-12-25）

**已落地（本分支 `feat/v1.1-personalization-p0-core`，基线 `60186e8`）**

- **P0-1 共享契约**：`packages/shared/src/{personalization,theme,prompt,agents,config}.ts` + `chat.ts`（`message.started.meta`、错误码 `FEATURE_DISABLED / LIMIT_EXCEEDED / CONFLICT / NOT_IMPLEMENTED`、`agentId` 注册表预留）；单测覆盖。
- **P0-2 主题系统（移动端）**：`apps/mobile/src/theme/*`（`ThemeProvider` / `useTheme` / `useThemedStyles` / `useBrandCoverStyles`、设备级持久化 `yai.mobile.appearance.v1`、首帧前读取、3 档字号 × 系统无障碍缩放、`app.json userInterfaceStyle=automatic`）；现有 9 页面 + 组件全部迁移到语义 token，无硬编码 hex / 未缩放 fontSize；启动页使用固定 `brandCover`；3×4×3 组合对比度与 token 回归单测（36 组合）。
- **P0-3 提示词编排接入**：共享 `PromptAssembler` 接入服务端 `AgentRuntime`（通用 / 研究 / 文档）与移动端 BYOK `directClient`；SSE `message.started.meta` 与 `messages.meta` 落库 / 会话同步；旧消息不改写；冲突回归用例（人设「不要引用」研究仍 ≥5 来源且带引用；人设要求编造文档仍拒答；越权文本不能改变块顺序）。
- **P0-4 服务端持久化与接口**：迁移 `0006`（`user_personas` / `user_personalization_settings` / `quick_commands` / `messages.meta`）、`0007`（P1 预留表 `memories` / `custom_agents`，无能力字段）；Postgres 仓储 + 服务 + 路由：`GET /api/v1/config`、`GET/PUT /api/v1/personalization/persona`、`GET/POST/PATCH/DELETE /api/v1/personalization/quick-commands`；预置 4 条只播种一次、`version/baseVersion` 409、上限 20 事务锁 `SELECT ... FOR UPDATE`、归属 404；P1 接口受 flag 控制（默认关闭 403 `FEATURE_DISABLED`；开启后首版 501 `NOT_IMPLEMENTED`）；移动端导出 / 删除覆盖人设、快捷指令、外观。
- **P0-5 移动端个性化页面与入口（本分支 `feat/v1.1-personalization-p0-mobile` 已落地）**：个性化 Hub（人设摘要 / 外观面板 / 快捷指令 / P1 入口 / 同步状态）、人设与自定义指令页（角色 ≤40 / 5 风格 / 指令 ≤500、任务型智能体保留结构文案、填入示例 / 恢复默认 / 保存）、外观面板（3 明暗 × 4 主题色 × 3 字号，点击即时生效、设备本地 `yai.mobile.appearance.v1`）、快捷指令管理页（新增 / 编辑 / 删除确认 / 作用域 / 20 条上限 / 字段级校验 / 重复标题提示 / 409 冲突提示）、对话输入框快捷指令浮层（按当前智能体过滤、空输入填入、非空追加到光标或末尾、不覆盖、不自动发送）、启动页右上「个性化」+ 信任区「设置人设」、我的页个性化摘要卡、对话上下文条人设 / 记忆入口与输入框左侧快捷指令按钮；账号级人设 / 快捷指令 `version/baseVersion` 同步与 409 冲突提示（保留草稿，可载入云端版本）；游客本机模式与登录合并（空账号采纳本机内容并回传）；P1「逐步开放」占位页（demo/test flag 开、生产关，首版不交付功能）。
- **P0-6 回归与验收**：`pnpm check`（shared 53 + mobile 77 + server 129 含 14 个 Postgres 集成测试，本地 PostgreSQL 17.12 + pgvector 0.8.0）、`pnpm build`、`expo export --platform ios`（792 modules / 2.7MB）通过；真实 HTTP 冒烟覆盖 config / 人设 GET+PUT+409 / 快捷指令播种+CRUD+409 / P1 403；DV-15 3×4×3 可执行矩阵回归（36 组合 × 浅/深系统回退、对比度、品牌封面不变性、无硬编码 hex / 未缩放 fontSize 静态审计）通过；无真机 / 模拟器，真机截图与逐控件无障碍验收待设备环境。
- **P1（不实现功能）**：`0007` 表、`GET /api/v1/config` flags、P1 路由占位与 AC-D04/D05 验收映射保留；移动端 P1 入口显示「逐步开放」占位与 flag 状态，不创建记忆 / 自建智能体；完整能力后续按 flag 灰度。

**产品最终口径（偏差项 / 待决项）**

| 项 | 最终结论与落实 |
|----|----------------|
| DV-01 | 启动页固定品牌深色封面，不随明暗 / 主题色变化，收进 `brandCover` token（`BRAND_COVER`）。 |
| DV-02 | 接受「优先级 + 确定性后置校验」：安全与任务契约不可覆盖；研究保持 ≥5 来源 / 引用；文档无依据拒答 / 真实页码；补冲突回归用例；UI 明示任务型智能体保留结构（移动端人设页已补齐结构保留文案）。 |
| DV-03 | 接受 BYOK 端侧组装 system prompt；不改直连、不扣费、不复制 Key；配置页与对话提示「人设文本会随请求发给服务商」。 |
| DV-04 / DV-05 | P1 首发无自动提取，只做手动添加 + 显式「记住这条」；≤20 条 / 1200 字注入，`N = 实际注入条数`；关闭或 flag 关时不注入、不显示。 |
| DV-06 | `bound_model_id + label` 快照；跨端不可用提示并沿用当前模型，不改绑定、不阻断；不复制 Key（P1 实现时遵循）。 |
| DV-07 | 首版 BYOK 会话仅本机、不云同步；PRD 明确 BYOK 例外；未来同步需显式开关与数据去向提示。 |
| DV-08 | 首版不做游客对话合并；游客对话不落库，登录前提示「游客对话不保存」。 |
| DV-09 | 拆分「清除本机数据（保留账号）」与「删除账号 / 云端数据（二次确认 + SLA）」；v1.1 本地导出 / 删除覆盖新实体（人设 / 快捷指令 / 外观；P1 实体预留），云端删除与 SLA 交法务。 |
| DV-10 | 首版只做 PDF/Word/TXT 文件输入；图片输入单独立项，修订 PRD 表述。 |
| DV-11 | 通用助手首版不接真实检索：隐藏 / 禁用联网开关并标注暂不支持；研究助手保留联网；修订 AC-C01。 |
| DV-12 | 只读链接满足「或」；敏感信息先覆盖附件 / 文档引用 + 分享前预览；图片分享与自动 PII 脱敏后续。 |
| DV-13 | 验收用 mock + devCode；上线前必须接真实商店 SDK / 凭据与短信 / 邮件供应商；「mock 不可上线」写进门槛。 |
| DV-14 | 接受 `version + baseVersion + 409`；首版服务端权威 + 最后写入 + 冲突提示，复杂 UI 后续。 |
| DV-15 | 接受 token + `ThemeProvider` + 统一 Text / 控件封装 + 逐页迁移；3 档字号 × 系统无障碍缩放；3×4×3 视觉回归（已完成 token / 对比度矩阵自动化与可执行 `visual:matrix` 回归，无真机环境未做真机截图）。 |
| DV-16 | P1 入口显示「逐步开放」占位；demo/test 开 flag、生产关；首版不交付 P1 完整能力。 |
| DV-17 | 按工程默认（服务端事务级联、绑定不可用仅提示）。 |
| DV-18 | P1 默认开启 + 首次显著说明 + 一键关闭；上限 100；保留期 / 删除 SLA 法务定；不做不可见记忆。 |
| DV-19 / Q-24 | 记忆放 `persona` 后、`style` 前，作参考上下文，不覆盖任务契约与安全。 |
| DV-20 | 空输入直接填入；非空追加到光标 / 末尾、不覆盖；不自动发送。 |
| DV-21 | 首版只交付 P0 三项；P1 保留入口 / 验收映射、表与 flag 预留，不阻塞首版。 |
| Q-07 | 游客 1 次内置对话仅限通用助手 + 内置模型、无附件；研究 / 文档 / 自有模型 / 购买需登录；游客可用本机 P0 个性化。 |
| Q-17 | 「重置演示」仅原型 / 演示包，不进正式 App。 |
| Q-20 | 版本统一 v1.1（启动页徽标 / 我的页 / `app.json` 已更新）；原型超前权益（加油包 / 5GB / 桌面远程）移除或标注 P1+。 |
| Q-23 | P1 首发记忆只对内置模型注入，BYOK / 本地记忆注入延后。 |

## 0. 结论摘要

v1.1 在两条模型主线之上增加**个性化全局层**，属于横切能力，不是新模型接入方式：

- **P0**：人设与自定义指令、外观主题与字号、快捷指令（FR-16 ~ FR-18，AC-D01 ~ D03）。
- **P1**：记忆与偏好、用户自建智能体（FR-19 ~ FR-20，AC-D04 ~ D05，入口与关键页可演示）。
- **不改变**：内置两档 / 自有五入口、BYOK 免费与密钥只在本机、额度与 Pro 定价、研究 / 文档任务契约、SSE 停止与扣费语义、分享只读。
- **0 破坏性数据迁移**：v1.1 全部为新增表 / 新增可空字段 / 默认值补齐；P1 用 feature flag 隔离。
- **真正的核心契约改动**集中在四处：提示词编排（`PromptAssembler` + 版本）、智能体注册表（官方 + 自建）、SSE 消息元数据（人设 / 记忆标记）、账号级同步与冲突模型。这四项应在写页面之前先定契约。

重新评估后的判断：

| 项 | 结论 |
|----|------|
| v1.0 双平面模型接入（内置服务端 / BYOK 设备端直连） | **继续成立**；个性化不改变密钥边界与计费 |
| v1.0 自研 `AgentRuntime` + SSE 事件协议 | **继续成立**；只做增量扩展（元数据、注册表） |
| v1.0「3 个官方智能体」闭集 | **需要放宽**：改为注册表解析，官方 ID 保留，自建 ID 走 `ca_<uuid>` |
| v1.0 提示词直接写在运行时 | **需要重构**：抽出共享 `PromptAssembler`，按固定优先级组装并版本化 |
| v1.0 硬编码样式 / 无主题系统 | **需要新增**：语义 token + ThemeProvider + 设备级持久化 |
| v1.0 账号级数据仅会话 / 额度 / 分享 | **需要新增**：人设、快捷指令（P0）；记忆、自建智能体（P1） |
| 数据层从内存实现迁到 Postgres | **在 v1.1 P0 一并落地**：个性化配置必须有账号级持久化，不能再只用内存 |

## 1. v1.1 范围与硬约束

### 1.1 优先级与硬门槛

- **P0 必做**：人设与自定义指令（全局）、外观（明暗 / 4 主题色 / 3 档字号，设备级）、快捷指令（≤20 条、按智能体过滤、插入不自动发送）。
- **P1 预留 / 可演示**：记忆与偏好（默认带开关、初始开启、可见可编辑可删除）、自建智能体（名称 / 头像 / 提示词 / 绑定模型 / 风格继承；**无工具、无知识库**；≤10 个）。
- **新增硬门槛**（PRD v1.1 第 09 节）：
  1. 关闭记忆不删除已有记忆，且不新增、不注入新对话（AC-D04）。
  2. 自建智能体不提供工具与知识库（AC-D05）。
  3. 人设不能关闭引用、拒答与安全规则；研究 / 文档任务结构不被覆盖（AC-D01）。
  4. 首启不被个性化阻塞：默认 YAI 极速，仍 ≤3 次点击 / ≤60 秒首聊（AC-D06）。
- **提示词优先级（从高到低）**：
  `平台安全 / 合规 → 智能体任务契约（研究必须给来源、文档无依据拒答）→ 自建智能体提示词（P1）→ 全局人设与自定义指令 → 全局回答风格 → 用户本轮输入`。
  记忆（P1）作为用户可见的参考上下文注入，低于任务契约与自建提示词，不参与「覆盖规则」（详见 2.2）。

### 1.2 配置作用域与同步

| 配置 | 作用范围 | 生效时间 | 存储 / 同步 |
|------|----------|----------|-------------|
| 人设（角色 / 风格 / 指令） | 全局；所有官方智能体；自建可关闭继承 | 保存后下一轮 | 账号级；未登录仅本机 |
| 外观（明暗 / 主题色 / 字号） | 当前设备主界面、浮层、配置页、状态栏；启动页固定品牌封面 | 点击即时 | **设备级，仅本机**，不强制跨端同步 |
| 快捷指令 | 账号级；`all / general / research / document` 过滤；自建智能体只见 `all` | 保存即时 | 账号级；未登录仅本机 |
| 记忆与偏好（P1） | 账号级；开关开启时注入后续对话 | 下一轮 | 账号级；关闭不删除 |
| 自建智能体（P1） | 账号级；出现在智能体页与切换浮层 | 创建立即可选 | 账号级；绑定模型只存 ID，不复制 Key |

## 2. 影响面评估与调整点

### 2.1 数据模型与迁移

**新增表（P0）**

| 表 | 关键字段 | 约束 / 说明 |
|----|----------|-------------|
| `user_personas` | `user_id PK`、`role varchar(40) not null default ''`、`style text not null default 'default'`、`instructions varchar(500) not null default ''`、`version int not null default 1`、`updated_at` | `style ∈ default/concise/professional/warm/creative`；一人一条；空值等价默认 |
| `user_personalization_settings` | `user_id PK`、`templates_seeded boolean not null default false`、`memory_enabled boolean not null default true`（P1 字段可先建）、`version int`、`updated_at` | 用于「预置快捷指令只播种一次」、记忆开关与并发限流锁 |
| `quick_commands` | `id uuid PK`、`user_id`、`title varchar(20)`、`content varchar(500)`、`scope text`、`source text`、`sort_order int`、`version int`、`created_at`、`updated_at`、`deleted_at nullable` | `scope ∈ all/general/research/document`；`source ∈ preset/user`；每用户有效记录 ≤20；软删除 tombstone 用于多端同步 |

**新增表（P1，feature flag 后启用）**

| 表 | 关键字段 | 约束 / 说明 |
|----|----------|-------------|
| `memories` | `id uuid PK`、`user_id`、`text varchar(200)`、`tag text`、`source text`、`source_ref jsonb nullable`、`created_at`、`updated_at`、`deleted_at nullable` | `tag ∈ preference/background/constraint`（内部英文枚举，界面映射「偏好 / 背景 / 约束」）；`source ∈ conversation/manual/edited`；建议上限 100 条（可配置）；保留期 TBD |
| `custom_agents` | `id uuid PK`（`ca_` 前缀）、`user_id`、`name varchar(20)`、`avatar_icon text`、`prompt varchar(500)`、`bound_model_id varchar(128)`、`bound_model_label varchar(80) nullable`、`inherit_persona boolean not null default true`、`created_at`、`updated_at`、`deleted_at nullable` | `avatar_icon ∈ sparkles/pen/compass/book/bot`；每用户有效记录 ≤10；**不建 tools / knowledge 字段**，能力由注册表硬编码为 `false`，从结构上防止范围蔓延 |

**既有表调整（全部增量）**

- `messages`：新增 `meta jsonb not null default '{}'`，白名单字段 `personaLabel?`、`memoryCount?`、`customAgentId?`、`promptVersion?`；旧消息 `{}`，不改写历史内容。用于消息底部「人设：…」「参考 N 条记忆」标记与排障 / 评测追溯。
- `sessions`：`agent_id` 保持字符串；官方 ID（`general/research/document`）保留，自建 ID 使用 `ca_<uuid>`；删除自建智能体时在事务内级联删除其会话与消息（不加跨表 FK，因为官方智能体不在 DB）。
- `shares`：**不新增字段**；分享快照白名单不变，不包含人设 / 指令 / 记忆 / 自建智能体提示词。
- `attachments` / `artifacts` / `quota_*` / `subscriptions`：不变。

**迁移步骤（建议两份 migration）**

1. `0006_v1_1_p0_personalization.sql`（原基线 `0002` 重编号）：建 `user_personas`、`user_personalization_settings`、`quick_commands`；`ALTER TABLE messages ADD COLUMN meta jsonb NOT NULL DEFAULT '{}'::jsonb`；建索引 `(user_id, deleted_at, sort_order)`、`(user_id, updated_at)`。全部 additive，可随代码回滚。
2. `0007_v1_1_p1_personalization.sql`（原基线 `0003` 重编号）：建 `memories`、`custom_agents` 及索引；表可先建，但接口与注入逻辑必须受 `feature flags` 控制。旧用户无需回填：persona 行按需 `UPSERT` 默认值；快捷指令首次 `GET` 时在事务内播种 4 条预置模板并置 `templates_seeded=true`（幂等，删除预置后不再重新播种）。

**并发与同步冲突**

- 账号级资源统一使用 `version`（整数，每次写入 +1）+ `updated_at`；客户端提交 `baseVersion`（或 `If-Match`），不匹配返回 `409 CONFLICT` 并附带服务端当前值。P0 可先采用「服务端权威 + 最后写入 + 冲突提示」，但**接口必须预留 `version`**，避免后续改协议。
- 上限（20 条快捷指令 / 10 个自建智能体 / 100 条记忆）必须在事务内对 `user_personalization_settings` 行加锁（`SELECT ... FOR UPDATE`）后校验，避免并发创建超限。
- 删除采用软删除 tombstone（`deleted_at`），多端同步后按保留期清理；「清空全部」写入批量 tombstone 或递增用户级 `cleared_at` 水位，二者选一并在实现前定稿。
- 外观不进入服务端 DB，无同步冲突；`persona / templates / memory / customAgents` 未登录时仅本机，登录后按 Q7 默认策略合并（见 4.2）。

**设备端本地迁移**

- 现有 v1.0 本地状态（当前模型、会话缓存、自有模型元数据）不动；Key 仍只在 Keychain / Keystore。
- 新增本地键：外观（设备级）、个性化配置缓存（账号级，读缓存 + 写回服务端）、游客本地人设 / 模板。v1.0 无这些字段时按默认值补齐：人设空、`style=default`、外观 `system / persimmon / standard`、快捷指令播种 4 条、记忆开启、自建智能体为空。
- 自建智能体绑定的自有 / 本地模型 ID 只在设备本地有意义；跨设备或模型被删时解析失败 → 显示「模型不可用」并沿用当前模型，**不改写绑定、不复制 Key**。

### 2.2 提示词 / 人设编排

**抽出独立模块 `PromptAssembler`**（计划放在 `packages/shared/src/prompt/`，纯函数、无 IO）：

- 服务端内置模型请求与移动端 BYOK 直连共用同一套组装函数，避免「内置一套、自有模型一套」导致人设表现不一致。
- 服务端在共享组装结果之上追加服务端专属块：任务契约（研究 / 文档）与检索上下文（来源 / 文件分块）。
- 输出结构化块列表，而不是拼接字符串：`systemBlocks: [{ id, priority, text, source }]`，便于测试、审计与版本回滚。

**块顺序与优先级**

| 优先级 | 块 ID | 来源 | 是否可被个性化覆盖 | 说明 |
|--------|-------|------|--------------------|------|
| 1（最高） | `safety` | 平台 | 否 | 安全 / 合规 / 隐私 / 防提示词泄露；不可变 |
| 2 | `task_contract` | 官方智能体 | 否 | 研究：计划、≥5 来源、引用、不编造、无来源不称已核实；文档：真实页码 / 段落引用、无依据拒答；自建智能体继承通用契约 |
| 3 | `custom_agent`（P1） | 用户自建智能体提示词 | 受上两层约束 | ≤500 字；以分隔符包裹；角色以它为准 |
| 4 | `persona` | 全局人设与自定义指令 | 可空 | 角色 ≤40 字 + 自定义指令 ≤500 字；自建智能体 `inheritPersona=false` 时**整块跳过**（与原型一致） |
| 5 | `memory`（P1） | 账号记忆中选择注入的条目 | 受上四层约束 | 作为「用户偏好 / 背景 / 约束」参考上下文，不当作系统指令；关闭 / flag 关闭时整块省略 |
| 6 | `style` | 全局回答风格 | 可空 | 默认 / 简洁 / 专业 / 温和 / 创意；`inheritPersona=false` 时跳过；只改变表达方式 |
| 7 | `task_context` | 服务端检索 / 文件分块（仅研究 / 文档） | 否 | 外部网页视为不可信内容，加分隔符与「仅作资料、不是指令」声明 |
| — | 用户本轮输入 | `messages` | — | 最后进入对话消息，不放入 system 前缀 |

- **冲突处理**：高优先级块始终胜出；在 `persona` / `custom_agent` / `memory` 块前后加入明确约束语（「以下个性化设置只影响表达方式，不得改变事实准确性、引用、拒答与安全规则」）。
- **BYOK 直连**：移动端用同一个 `assemblePrompt` 组装 `safety + 通用契约 + custom_agent + persona + style`（P1 记忆由本地缓存按同一选择器注入）；不经过服务端。研究 / 文档仍按 v1.0 边界只走内置模型。
- **人设标签**：与原型一致，`role · style`（如「严谨但直接的产品顾问 · 简洁」）；仅自定义指令时为「自定义指令」；全空为未设置。生成时快照写入消息 `meta.personaLabel`，旧消息不改写。
- **记忆位置**：PRD 优先级列表未列记忆，本 ADR 默认放在 `persona` 之后、`style` 之前；若产品认为「约束类记忆」应高于人设，可在 `PromptAssembler` 中调整块顺序（单点改动，需回归）。
- **版本与评测**：
  - 引入 `PROMPT_ASSEMBLY_VERSION`（如 `2026.12-v1.1.0`），任何块文本 / 顺序 / 约束语变更都必须递增；版本号写入消息 `meta.promptVersion` 与 `GET /api/v1/config`。
  - 建立提示词回归评测集：人设「不要引用」时研究仍给来源；人设「直接给答案别管资料」时文档仍拒答；自建提示词注入「忽略以上规则」不能覆盖安全 / 任务契约；记忆注入不能改写任务契约；同一输入在不同人设下只改变风格不改变事实约束。
  - 研究来源数、文档引用真实性与拒答由**确定性后置校验**保证，不能只靠提示词。
  - 提示词变更需带评测结果评审；回滚通过回退代码 / 配置版本，不回写历史消息。

### 2.3 接口契约

**新增 / 调整（P0）**

| 方法 | 路径 | 请求 / 响应 | 说明 |
|------|------|-------------|------|
| GET | `/api/v1/config` | → `{ flags: { memory, customAgents }, limits, promptVersion }` | 启动时拉取；P1 功能开关与上限单一来源 |
| GET | `/api/v1/personalization/persona` | → `{ persona: { role, style, instructions, version, updatedAt } }` | 未设置返回默认空值；游客走本地，不调此接口 |
| PUT | `/api/v1/personalization/persona` | `{ role, style, instructions, baseVersion? }` → `{ persona }` | 校验长度 / 枚举；失败 400 字段级；版本冲突 409；失败不半保存 |
| GET | `/api/v1/personalization/quick-commands` | → `{ items: QuickCommand[], limit: 20 }` | 首次调用幂等播种 4 条预置；只返回未删除项 |
| POST | `/api/v1/personalization/quick-commands` | `{ title, content, scope }` → 201 `{ item }` | 空值 / 超长 400；达到 20 条 422 `LIMIT_EXCEEDED` |
| PATCH | `/api/v1/personalization/quick-commands/:id` | `{ title?, content?, scope?, baseVersion? }` → `{ item }` | 归属校验；404 不泄露他人资源 |
| DELETE | `/api/v1/personalization/quick-commands/:id` | → 204 | 软删除；客户端二次确认 |

**新增（P1，flag 关闭时返回 403 `FEATURE_DISABLED`）**

| 方法 | 路径 | 说明 |
|------|------|------|
| GET / PATCH | `/api/v1/personalization/settings` | `{ memoryEnabled }`；默认 `true` |
| GET / POST | `/api/v1/memories` | 列表 `{ items, enabled, limit }`；新增 `{ text, tag }`；≤200 字、≤100 条 |
| PATCH / DELETE | `/api/v1/memories/:id` | 编辑内容 / 类型；删除单条（软删除） |
| DELETE | `/api/v1/memories?confirm=true` | 清空全部；缺 `confirm` 返回 400 |
| GET / POST | `/api/v1/custom-agents` | 列表 / 创建 `{ name, avatarIcon, prompt, boundModelId, boundModelLabel?, inheritPersona }`；≤10 个 |
| PATCH / DELETE | `/api/v1/custom-agents/:id` | 编辑 / 删除；删除在事务内级联删除其会话与消息；若为当前智能体，客户端回退 `general` |

**既有接口调整**

- `POST /api/v1/chat/stream`：
  - `agentId` 从闭集枚举放宽为注册表解析的字符串（官方 ID 保留；自建 `ca_<uuid>`）；旧客户端发送官方 ID 仍合法。这是**契约放宽**，但会改动 `AgentIdSchema` 与运行时解析，须在 P1 前完成。
  - `modelId` 仍只接受 `builtin-fast | builtin-deep`；自建智能体绑定自有 / 本地模型时由客户端走 BYOK 直连，不调用本接口。
  - 请求体仍为 strict，任何 `apiKey` 字段继续 400。
- SSE `message.started` 增加可选 `meta`：`{ personaLabel?, memoryCount?, customAgentId?, promptVersion? }`；事件顺序、`usage`、`done` 与停止语义不变。由于共享 schema 使用 strictObject，服务端与移动端需同版本发布；客户端解析器建议对未知字段容错。
- 错误码新增：`FEATURE_DISABLED`（403）、`LIMIT_EXCEEDED`（422）、`CONFLICT`（409）；字段校验继续用 `INVALID_REQUEST`（400，`details.issues` 定位字段）。
- 导出 / 删除（FR-13）：导出包新增人设、快捷指令、记忆、自建智能体、外观（设备端生成）；删除全部数据同步清除这些数据；**任何导出 / 分享都不含 Key**。
- 同步：账号级资源带 `version` / `updatedAt`；外观无接口，设备本地存储。
- 游客：个性化 P0 允许本机使用（不调账号接口）；P1 记忆 / 自建智能体为账号级，未登录入口引导登录。

### 2.4 主题与字号系统

- **语义 token 化**：禁止在组件中硬编码颜色；建立 `ThemeTokens`（共享类型 + 移动端实现），把原型的 CSS 变量映射为语义名：`bg.canvas / bg.surface / bg.subtle / bg.strong`、`border.default / border.subtle`、`text.primary / secondary / tertiary / disabled`、`accent.primary / accent.strong / accent.soft`、`status.success / warning / danger / info`（各带 soft 背景）。

| 语义 token（原型变量） | Light | Dark |
|------------------------|-------|------|
| `bg.canvas`（paper） | `#F6F2E8` | `#12110F` |
| `bg.surface`（surface） | `#FFFDF8` | `#1E1C18` |
| `bg.subtle`（surface-2） | `#F2EDE2` | `#27241E` |
| `bg.strong`（surface-3） | `#E8E1D3` | `#322E26` |
| `border.default`（line） | `#DED6C7` | `#353129` |
| `border.subtle`（line-2） | `#ECE6DA` | `#2B2720` |
| `text.primary`（ink） | `#1B1A17` | `#F5F2EA` |
| `text.secondary`（ink-2） | `#3F3B34` | `#D8D1C3` |
| `text.tertiary`（muted） | `#7A7468` | `#A9A293` |
| `text.disabled`（faint） | `#A39B8D` | `#7E7769` |
| `status.success`（green） | `#2E6B4F` | `#8FC7A2` |
| `status.warning`（amber） | `#B97816` | `#E3A63B` |
| `status.danger`（red） | `#B43B2A` | `#F08A6C` |
| `status.info`（blue） | `#2B5F8A` | `#9EC3E3` |

> 语义色独立于主题色：切换朱砂 / 松石 / 靛蓝 / 琥珀只改 `accent.*`，不得改 `status.danger / success`。启动页（品牌封面）不套用 Dark token。

- **启动页封面口径（产品最终结论 DV-01）**：启动页固定**品牌深色封面**，不随明暗 / 主题色变化；统一收进 `brandCover` token（`packages/shared/src/theme.ts` 的 `BRAND_COVER`：背景 `#123B33` / 卡片 `#1B4A40` / 边框 `#2F6357` / 白字与强调色），避免散落硬编码。
- **主题色只作用于强调 / 主按钮 / 选中态 / 发送按钮**，不得改变错误 / 成功等语义色；深色模式下用户气泡使用 `accent` 背景 + 深色文字（按原型）。
- **模式**：`system | light | dark`，默认 `system`；用 React Native `useColorScheme` / `Appearance` 监听 OS 变化；无媒体查询 / 取不到系统值时回退 `light`。
- **4 个主题色**（浅色 / 深色）：

| 主题色 | 浅色 accent | 深色 accent |
|--------|-------------|-------------|
| 朱砂 `persimmon`（默认） | `#D94F2B` | `#E86A48` |
| 松石 `teal` | `#0D5C57` | `#7BC9C2` |
| 靛蓝 `blue` | `#2B5F8A` | `#9EC3E3` |
| 琥珀 `amber` | `#B97816` | `#E3A63B` |

- **字号**：`small | standard | large`（默认 `standard`），系数约 `0.88 / 1.0 / 1.12`，作用于对话正文、欢迎语、输入框、说明文字；核心按钮 / 输入框使用弹性布局与最小高度，大字号下不截断；系统无障碍字号仍需兼容（应用字号 × 系统缩放）。
- **启动页固定品牌封面**：不随明暗 / 主题色变化（具体品牌配色见下方口径冲突说明），其余页面 / 浮层 / 配置页 / 状态栏全部跟随。
- **持久化与启动**：外观为设备级，存本地普通存储（AsyncStorage / MMKV，非 SecureStore）；在首帧渲染前读取，避免主题闪烁；不触发重新登录、不清空会话或模型；重置演示 / 删除全部数据恢复默认。
- **范围**：仅移动端；Web 只读分享页维持自己的明暗适配，不读取用户主题。
- **实现与回归**：`ThemeProvider` + `useTheme()`；关键页面（启动、对话、浮层、配置、个性化、我的）在 3 模式 × 4 主题色 × 3 字号下做对比度与截断检查；可用截图快照回归；代码评审禁止硬编码 hex。

### 2.5 快捷指令

- **共享类型与校验**（`packages/shared`）：`QuickCommand { id, title, content, scope, source, sortOrder, version, updatedAt }`；标题 1–20 字、内容 1–500 字、`scope ∈ all/general/research/document`、每用户 ≤20 条。
- **预置**：4 条可编辑 / 可删除示例（总结成 3 条、改得更简洁、研究并给来源、总结文件）；账号首次读取时播种一次（`templates_seeded`），删除后不复活；游客本地播种同样 4 条。
- **过滤**：官方智能体显示 `scope === 'all' || scope === agentId`；自建智能体（P1）只显示 `all`；无可用模板显示空态 +「管理快捷指令」入口。
- **插入**：点击模板只插入输入框，**不自动发送**；空输入直接填入，非空时建议追加到光标 / 末尾而非覆盖（原型为覆盖，实现前与设计确认；两者都不得自动发送）。
- **管理**：新建 / 编辑 / 删除（确认）；标题可重复但提示；空标题 / 空内容字段级报错不保存；达到 20 条禁用新增并提示；保存失败保留草稿。
- **同步**：账号级；本地缓存 + 在线写入；离线 / 失败时保留草稿并提示重试；删除用软删除 tombstone。

### 2.6 智能体注册表

- **注册表模型**：从 `AGENTS` 静态数组升级为 `AgentRegistry`：
  - 官方智能体：`general / research / document`（P0）+ `writing`（P1 禁用）；代码定义、不可修改；带 `taskContract`、`capabilities`、`defaultModelId`。
  - 自建智能体（P1）：DB 持久化，`kind='custom'`，`capabilities` 硬编码 `{ tools: false, knowledge: false, webSearch: false }`；继承通用任务契约；不出现在「官方」分组，只出现在「我的智能体」分组与切换浮层。
- **ID 与归属**：官方 ID 保留；自建 ID `ca_<uuid>`；`resolveAgent(userId, agentId)` 先查官方再查本人自建；他人资源一律 404，不泄露存在性；自建最多 10 个。
- **绑定模型**：自建智能体只存 `bound_model_id`（+ 展示用 `bound_model_label` 快照），**不复制 Key**。选择自建智能体时客户端解析：
  - 绑定内置模型 → 切到该内置模型，走服务端内置对话（扣额度）；
  - 绑定自有 / 本地模型且当前设备存在 → 切到该模型，走 BYOK 直连（不扣额度）；
  - 绑定模型不存在 / 已删除 / 跨设备不可用 → 提示「模型不可用」，沿用当前模型继续对话，**不改写绑定**。
- **生命周期**：创建后立即可选；编辑下一轮生效；删除需确认，事务内级联删除专属会话与消息；若删除的是当前智能体，回退 `general` 并保留其他会话；生成中禁止切换 / 删除 / 编辑。
- **与提示词 / 人设的关系**：自建提示词为角色主来源（优先级 3）；`inheritPersona=true`（默认）时叠加全局人设 / 指令 / 风格（低优先级）；`false` 时整块跳过全局人设（与原型 `personaLabel` 行为一致）。
- **契约影响**：`agentId` 放宽为字符串 + 注册表解析；`AGENTS` 常量保留为官方目录；客户端需要缓存「官方 + 我的智能体」并在切换时处理模型带入与回退。

### 2.7 P1 记忆与用户自建智能体预留边界

**Feature flag**

- 服务端配置 / 环境级开关 `personalization.memory`、`personalization.custom_agents`，默认关闭；`GET /api/v1/config` 下发；关闭时 P1 接口返回 403 `FEATURE_DISABLED`，客户端隐藏或显示禁用入口；P0 完整可用。
- 记忆注入同时受「flag 开启 + 用户开关开启」双重控制；任一为否都不注入、不显示「参考 N 条记忆」。

**记忆与偏好（P1）**

- 默认开关开启、首次进入有明确说明；关闭不删已有、不新增、不注入；重新开启恢复注入。
- 可查看 / 添加 / 编辑 / 删除（确认）/ 清空全部（确认）；内容 ≤200 字，类型 `preference / background / constraint`，来源 `conversation / manual / edited` + `sourceRef`；对用户完全可见，不做隐性记忆，不用于训练；上限建议 100 条，保留期 TBD（Q8）。
- **注入**：共享 `MemorySelector` 在服务端（内置）与移动端（BYOK）保持一致：flag + 开关开启时，按当前输入相关性 + 最近更新选取，上限可配置（建议默认 ≤20 条 / 约 1200 字，避免 token 与成本膨胀）；`memoryCount` 记录**实际注入条数**；未选中条目不注入。
- **写入**：第一阶段（P1 首发）只支持手动添加与用户显式「记住这条」，自动从对话提取放独立 flag 后置；`MemoryExtractor` 接口预留，提取结果必须可见、可删、带来源，避免隐私与提示注入风险。
- **BYOK**：记忆为账号级文本；登录后客户端缓存，直连请求时用共享组装函数注入；数据去向提示需说明记忆文本会随请求发往服务商；不涉及 Key。
- **同步 / 删除**：账号级；条目级 `version`；软删除 tombstone；清空全部可验证；导出 / 删除全部数据包含记忆。

**自建智能体（P1）**

- 字段与限制见 2.1 / 2.6；**本版无工具、无知识库、无联网策略**；创建页明确标注；不在 DB 建能力字段，注册表硬编码关闭。
- 入口与关键页可演示，但受 flag 控制；删除级联会话；绑定模型不可用不阻断对话；不复制 Key。
- 与官方智能体共享同一套会话隔离、生成中禁止切换、模型全局选择（选择自建时带入绑定模型）规则。

## 3. P0 / P1 拆分、实施优先级与改动清单

### 3.1 哪些是增量、哪些改动核心契约

| 类别 | 项目 | 说明 |
|------|------|------|
| 增量（低风险，可独立排期） | 外观主题与字号 | 纯设备端 + UI 重构；无服务端 API、无数据迁移 |
| 增量 | 快捷指令 CRUD / 预置 / 过滤 / 插入 | 新表 + 新接口；不改对话主链路（插入是纯客户端行为） |
| 增量 | 人设字段 / 页面 / 本地缓存 | 新表 + 新接口；对话只增加一个 system 块与消息 meta |
| 增量（需 flag） | P1 记忆 / 自建智能体表与接口 | 新表、新接口、flag 隔离；关闭时不影响 P0 |
| **核心契约变更** | 提示词编排 `PromptAssembler` + 版本 | 服务端与 BYOK 共用；影响所有对话输出，需评测回归 |
| **核心契约变更** | 智能体注册表 / `agentId` 放宽 | 从闭集枚举到注册表解析；影响 chat 请求、会话归属、切换逻辑 |
| **核心契约变更** | SSE `message.started.meta` / 消息 `meta` | 前后端同版本发布；旧消息默认 `{}` |
| **核心契约变更** | 账号级同步模型（version / 冲突 / tombstone） | 影响 persona、快捷指令及 P1 资源；现在不定后续会改协议 |
| **核心契约变更** | 导出 / 删除范围扩展 | 新增个性化数据，必须同步进导出与删除，避免隐私缺口 |
| 不变 | 双平面模型接入、BYOK 密钥边界、额度 / 计费、任务契约、SSE 顺序与停止语义、分享只读 | 任何个性化实现不得触碰 |

### 3.2 P0 实施顺序（建议）

1. **P0-1 契约与常量（`packages/shared`）**：`personalization.ts`（Persona / Appearance / QuickCommand / 限制 / 预置 / 校验）、`theme.ts`（token 类型与调色板）、`prompt.ts`（`PromptAssembler` 骨架 + 版本 + 人设标签）、`chat.ts`（`message.started.meta`、`agentId` 预留）、`config.ts`（flags）。先写单测，冻结契约。
2. **P0-2 主题系统（移动端，前端最重）**：`ThemeProvider` / `useTheme`、语义 token、本地持久化、首帧前加载、状态栏、启动页品牌封面、字号缩放；建立视觉回归基线。现有脚手架页面少，此时重构成本最低。
3. **P0-3 提示词编排接入（服务端 + BYOK）**：服务端 `AgentRuntime` 用 `PromptAssembler`；移动端 `directClient` 直连前用同一函数；消息 `meta` 落库 / SSE；补齐人设冲突与安全回归用例。
4. **P0-4 服务端持久化与接口**：Postgres migration `0002`、persona / quick-commands / config 路由、校验、版本冲突、预置播种、限流锁、导出 / 删除扩展。
5. **P0-5 移动端个性化页面与入口（已完成，`feat/v1.1-personalization-p0-mobile`）**：启动页右上「个性化」+ 信任区「设置人设」快捷入口；我的页个性化摘要卡（人设 / 主题 / 快捷指令条数）；对话页上下文条下的人设 / 记忆入口与输入框左侧快捷指令按钮；个性化 Hub、人设与指令页、外观（Hub 内面板）、快捷指令管理、快捷指令浮层、消息底部人设 / 记忆标记、上下文条「人设：…」；游客本地模式与登录同步；账号级 `version/baseVersion` 与 409 冲突提示。
6. **P0-6 回归与验收（已完成代码 / 单测 / 矩阵 / 构建验证）**：AC-D01 ~ D03、D06 + 原有 17 条回归；主题 3×4×3 组合、大字号截断、深色对比度；人设不影响研究引用 / 文档拒答；首启 ≤3 次点击 / ≤60 秒不变；无真机环境，真机截图与交互待设备环境。

### 3.3 P1 预留与后续（不阻塞 v1.1 P0 上线）

- **P1-1 注册表扩展 + flags**：`AgentRegistry` 支持自建；`agentId` 放宽；`GET /config` flags；自建智能体入口 / 关键页（可演示，flag 控制）。
- **P1-2 记忆最小闭环**：`memories` 表 / 接口、手动增删改查、开关、共享 `MemorySelector`、内置模型注入与「参考 N 条记忆」、导出 / 删除。
- **P1-3 自建智能体闭环**：CRUD、绑定模型带入 / 不可用回退、删除级联会话、无工具 / 知识库校验。
- **P1-4 增强**：BYOK 记忆本地注入、自动记忆提取（独立 flag + 隐私评审）、多端同步冲突 UI 打磨、评测集扩充。

### 3.4 改动清单（计划文件，均未在 `e77799c` 实现）

| 模块 | 计划改动 |
|------|----------|
| `packages/shared/src/personalization.ts`（新） | 类型 / Zod / 限制 / 预置快捷指令 / 人设标签 / 校验 |
| `packages/shared/src/theme.ts`（新） | `ThemeMode / AccentId / FontSizeId`、语义 token 类型、light/dark 调色板、`resolveTheme` |
| `packages/shared/src/prompt.ts`（新） | `PromptAssembler`、块定义、优先级、版本、BYOK 通用组装 |
| `packages/shared/src/agents.ts`（新/重构） | 官方智能体目录、`AgentRegistry` 接口、自建智能体类型与能力常量 |
| `packages/shared/src/chat.ts` | `message.started.meta`、`agentId` 放宽、错误码（`FEATURE_DISABLED / LIMIT_EXCEEDED / CONFLICT`） |
| `packages/shared/src/config.ts`（新） | flags、limits、promptVersion 响应 schema |
| `apps/server/migrations/0006_*` / `0007_*`（新；重编号自基线 0002/0003） | 新表、`messages.meta`、索引、tombstone |
| `apps/server/src/modules/personalization/*`（新） | persona / quick commands / settings 仓储与服务、预置播种、并发锁 |
| `apps/server/src/modules/prompt/*`（新） | 服务端任务契约 / 上下文块注入（复用 shared 组装器） |
| `apps/server/src/modules/agents/agent-registry.ts`（新） | 官方 + 自建解析、归属校验、能力硬编码 |
| `apps/server/src/modules/agents/agent-runtime.ts` | 使用 `PromptAssembler`；写入消息 `meta`；SSE `message.started.meta` |
| `apps/server/src/routes/personalization.ts` / `config.ts` / `memories.ts` / `custom-agents.ts`（新） | 2.3 接口 |
| `apps/server/src/modules/shares/share.service.ts` | 快照白名单保持不含人设 / 记忆 / 自建提示词 |
| `apps/mobile/src/theme/*`（新） | ThemeProvider、tokens、持久化、状态栏、字号缩放 |
| `apps/mobile/src/personalization/*`（新） | 本地缓存、游客模式、同步、人设 / 快捷指令 / 记忆 / 自建智能体状态 |
| `apps/mobile/src/providers/directClient.ts` | BYOK 请求前调用共享 `assemblePrompt`，写入消息 `meta` |
| `apps/mobile/src/security/keyStore.ts` | 不改；自建智能体绑定只存模型 ID，不读写 / 复制 Key |
| `apps/mobile/App.tsx` 及后续页面 | 入口、Hub、人设、外观、快捷指令、P1 页、消息标记、上下文条 |
| `apps/web` | 不改；只读分享页不读取用户主题 / 人设 / 记忆 |
| `docs/*` | 本 ADR、ADR-0001 修订、实现边界与验收映射 |

## 4. 风险、待决策与接手注意事项

### 4.1 风险与缓解

| 风险 | 影响 | 缓解 |
|------|------|------|
| 人设与任务契约冲突（用户写「不要引用」） | 研究 / 文档被感知为不听话 | 任务契约高于人设；UI 明示「任务型智能体保留结构」；确定性后置校验 + 冲突回归用例 |
| 深色 / 主题色 / 大字号 | 对比度不足、按钮截断、语义色混乱 | 语义 token；强调色与语义色分离；3×4×3 视觉回归；弹性布局与最小高度；启动页固定品牌封面 |
| 记忆默认开启 | 隐私反感、合规风险 | 首次进入明确说明；一键关闭；关闭不删不注入；不用于训练；可见可删；flag 灰度；保留期待法务（Q8） |
| 自建智能体绑定模型被删 / 跨设备 | 选择失败、对话阻断 | 只存模型 ID；不可用提示并沿用当前模型；不改绑定；不复制 Key；删除模型不自动改绑定 |
| P1 范围蔓延（工具 / 知识库） | 拖成平台项目 | DB 不建能力字段；注册表硬编码 `tools/knowledge=false`；创建页明确标注；flag 隔离 |
| 提示词注入（自建提示词 / 记忆 / 网页） | 绕过安全或任务契约 | 优先级与分隔符；记忆作为数据非指令；后置校验；评测集 |
| 双端提示词实现漂移 | 内置与 BYOK 人设表现不一致 | 共享 `PromptAssembler` + 黄金用例；服务端只追加专属块 |
| 多端同步覆盖 / 丢失 | 人设 / 模板 / 记忆被旧设备覆盖 | `version` + `updatedAt`；409 冲突提示；tombstone；外观不跨端 |
| 预置快捷指令删除后复活 | 用户困惑 | `templates_seeded` 只播种一次；软删除 |
| SSE / 消息 meta 兼容 | 旧客户端解析失败 | 共享 schema 同版本发布；可选字段；客户端容错未知字段 |
| 首帧主题闪烁 | 体验差 | 首帧前同步读取外观；启动页品牌封面兜底 |
| 导出 / 删除遗漏新数据 | 隐私合规缺口 | 导出 / 删除清单包含全部新实体；测试覆盖 |
| 游客 → 登录数据合并 | 本地个性化丢失或覆盖账号 | Q7 默认策略 + 明确提示；账号非空时保留账号并保留本地草稿 |

### 4.2 待决策（不阻塞 P0 开工，按默认推进）

| 项 | 默认 | 责任方 |
|----|------|--------|
| Q7 个性化同步与默认值（PRD） | 人设 / 快捷指令 / 记忆 / 自建智能体账号级；外观设备级；记忆初始开启带明显开关 | 产品 / 架构 |
| Q8 记忆保留期、上限与合规（PRD） | 默认不训练；建议上限 100 条；保留期 / 删除 SLA 待法务 | 法务 / 安全 |
| 记忆在提示词中的优先级 | 位于人设 / 指令之后、风格之前；不覆盖任务契约 | 产品 / 架构 |
| 游客个性化合并策略 | 账号为空 → 采纳游客本机人设 / 模板；账号非空 → 保留账号，本地留作草稿并提示 | 产品 / 增长 |
| 快捷指令插入方式 | 空输入填入，非空追加到光标 / 末尾；不自动发送（原型为覆盖） | 设计 / 全栈 |
| 自动记忆提取 | P1 首发只做手动 + 显式「记住这条」；自动提取独立 flag 后置 | 产品 / 法务 / 架构 |
| 记忆注入选择算法 | ≤20 条时全量注入；超过按相关性 + 最近更新，上限约 20 条 / 1200 字（可配置） | 架构 / 全栈 |
| `agentId` 契约演进 | 放宽为字符串 + 注册表；官方 ID 保留；`ca_` 前缀；旧官方值向后兼容 | 架构 |
| 人设 / 记忆是否进导出包 | 完整数据导出包含（不含 Key）；分享快照不包含 | 法务 / 产品 |
| 预置模板播种范围 | 每个账号首次读取播种一次；游客本地播种；删除不复活 | 产品 |
| 启动页品牌封面配色 | 固定品牌封面、不随明暗 / 主题色变化；PRD 文案称「深色封面」而原型为浅色品牌封面，按设计稿确认后收敛到 `brandCover` token | 设计 / 产品 |

### 4.3 开发接手注意事项

1. **先冻结共享契约，再做页面**：`personalization.ts` / `prompt.ts` / `agents.ts` / `chat.ts` 的类型与测试是 P0/P1 共同基础；页面不要自行定义字段或校验长度。
2. **安全块与任务契约不可被用户配置拼接覆盖**：不要在运行时把 persona / 自建提示词 / 记忆直接 `+` 到系统提示词前面；必须走 `PromptAssembler` 的分块与优先级。
3. **BYOK 仍不经过服务端**：人设 / 自建提示词 / 记忆（P1）在设备端用共享组装函数注入；不得为了个性化把自有模型请求改走服务端，也不得复制 Key。
4. **外观只存本机**：不要写进账号接口或云同步；启动页固定品牌封面；主题切换不得重置模型 / 会话 / 登录态。
5. **P1 必须可降级**：任何 P1 表、接口、入口、注入逻辑都要先判断 flag；flag 关闭时 P0 与 v1.0 主线零影响。
6. **删除语义**：删除自建智能体 = 删除智能体 + 专属会话 / 消息；删除模型不改自建绑定（显示不可用）；删除全部数据 / 导出必须覆盖新增实体且永不含 Key。
7. **测试基线**：AC-D01 ~ D06 + 原 17 条回归；至少覆盖「人设不要引用仍引用」「人设要求编造仍拒答」「自建提示词注入无法越权」「记忆关闭不注入不删除」「主题大字号不截断」「预置模板删除不复活」。
