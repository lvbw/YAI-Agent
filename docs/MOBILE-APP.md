# 移动端实现说明（Phase 2 第 4 项 + 第 5 项账号 / IAP 接入 + v1.1 个性化 P0）

> 配套文档：[ADR-0001 架构决策](./ADR-0001-architecture.md)、[ADR-0002 v1.1 个性化](./ADR-0002-personalization-v1.1.md)、[实现边界说明](./IMPLEMENTATION-BOUNDARIES.md)、[ADR-0002 研究与文档管线](./ADR-0002-research-document-pipeline.md)。  
> **v1.1（2026-12-25，`feat/v1.1-personalization-p0-mobile`，基于 `feat/v1.1-personalization-p0-core` `5322da7`）**：在设备级主题系统（语义 token / 3 明暗 × 4 主题色 × 3 字号 / 系统无障碍缩放 / 启动页固定 `brandCover`）与本地个性化数据层之上，完成 **P0-5 / P0-6**：个性化 Hub、人设与自定义指令页（含任务型智能体保留结构文案）、外观面板（设备本地存储）、快捷指令管理页与输入框浮层（20 条 / 409 冲突提示 / 追加不覆盖不自动发送）、启动页 / 我的页 / 对话页入口、账号级人设 / 快捷指令 `version/baseVersion` 同步与 409 冲突提示、P1「逐步开放」占位（demo/test flag 开、生产关）、导出 / 删除覆盖新实体；DV-15 3×4×3 以可执行矩阵回归 + 源码静态审计验证（无真机环境未做真机截图）。
> 范围：`apps/mobile` 完整 6 页面 + 登录页 + 账号子页（额度流水 / 我的分享）+ 浮层交互，适配验证码登录、游客 1 次内置通用对话与 IAP（mock 模拟购买 / 恢复购买 / Pro 有效期）；第 4 项阶段不改动 `packages/shared` 与服务端，第 5 项起同步扩展共享账号契约与服务端订阅 / 会话 / 流水接口（见边界文档 2.3）。本轮补齐移动端细节：跨设备会话 / 消息游标分页与更早消息按需加载、额度流水分页、单条消息分享与隐藏附件开关；同步对 `@yai/shared` 契约、服务端接口与迁移做最小扩展（见边界文档 2.2 / 2.3）。

## 1. 页面、浮层与入口

| 页面 / 浮层 | 文件 | 核心交互 |
|------------|------|----------|
| 启动 | `src/screens/LaunchScreen.tsx` | 当前模型卡（来源 / 额度 / 数据去向）、更换模型浮层、开始对话、配置自有模型、登录 / 我的入口 |
| 登录 / 注册（支撑页） | `src/screens/LoginScreen.tsx` | 手机号 / 邮箱切换、获取验证码（倒计时 / 本地 `devCode` 提示）、6 位验证码校验、登录后执行被拦截的操作 |
| 对话 | `src/screens/ChatScreen.tsx` | 智能体胶囊、模型胶囊、会话入口、上下文条、消息流（步骤 / 来源 / 产物 / 用量 / 标注）、顶部「加载更早的云端消息」（存在分页游标时）、停止 / 重试 / 重新生成 / 复制 / 导出 / 单条消息分享、联网开关、文件上传与状态、错误动作 |
| 智能体 | `src/screens/AgentsScreen.tsx` | 通用 / 研究 / 文档切换（独立会话、模型全局）、P1 写作禁用态、切换规则说明 |
| 模型 | `src/screens/ModelsScreen.tsx` | 额度卡（计划 / 百分比 / 进度 / 偏低 / 耗尽）、内置两档、自有模型列表、删除（二次确认）、添加入口、BYOK 说明 |
| 配置自有模型 | `src/screens/ConfigScreen.tsx` | 5 个服务商入口与自动预填、4 字段校验、Key 默认隐藏 / 显示切换、测试连接状态机、仅成功可保存、编辑已保存模型时不回显明文 Key |
| 我的 | `src/screens/MeScreen.tsx` | 资料卡（登录 / 退出）、计划与额度、跨设备历史同步状态与手动同步、额度流水入口、我的分享入口、当前数据去向、导出我的数据、删除全部本地数据（二次确认）、隐私说明、启动页入口 |
| 额度流水 | `src/screens/LedgerScreen.tsx` | 加载 / 空态 / 错误重试 / 刷新；当前额度卡；按时间倒序展示预估、实扣、停止、失败、套餐调整、退回流水（原因标签、delta、meta 摘要、时间与周期）；「加载更多流水」按游标分页追加（失败保留旧数据可重试） |
| 我的分享 | `src/screens/SharesScreen.tsx` | 加载 / 空态 / 错误重试 / 刷新；分享列表（标题、状态 active / revoked / expired、链接、创建 / 撤销 / 过期时间）；有效链接复制 / 打开；撤销二次确认后刷新；空态可跳转会话分享 |
| 个性化 Hub | `src/screens/PersonalizationScreen.tsx` | 预览卡、人设摘要入口、外观面板（3 明暗 × 4 主题色 × 3 字号即时切换、设备本地存储）、快捷指令摘要入口、P1「逐步开放」入口（记忆与偏好 / 我的智能体）、账号级同步状态与立即同步 / 登录提示 |
| 人设与自定义指令 | `src/screens/PersonaScreen.tsx` | 角色 ≤40 / 5 风格 / 自定义指令 ≤500、字段级错误与计数、填入示例 / 恢复默认 / 保存、当前已生效摘要、任务型智能体保留结构文案、BYOK 数据去向说明、409 冲突提示保留草稿 / 可载入云端版本 |
| 快捷指令管理 | `src/screens/QuickCommandsScreen.tsx` | 列表（预置 / 自定义、作用域、版本）、新建 / 编辑（标题 ≤20 / 内容 ≤500 / 适用智能体、字段级校验、重复标题提示）、删除二次确认、20 条上限禁用新增、空态、409 冲突提示 |
| P1「逐步开放」占位 | `src/screens/P1PlaceholderScreen.tsx` | 记忆与偏好 / 我的智能体占位说明、flag 状态（demo/test 开、生产关）、首版边界与上线硬门槛；不提供 P1 功能操作 |
| 模型选择 / 智能体切换 / 快捷指令 / 升级 / 额度不足 / 会话 / 分享浮层 | `src/components/sheets.tsx` | 底部浮层：模型选择、智能体切换、快捷指令（当前智能体可用 + 全部、点击插入不自动发送、空态与管理入口）、Pro 介绍与 IAP（模拟购买月付 / 年付、恢复购买、Pro 有效期；mock 模式不产生真实扣费）、额度不足（使用自有模型 / 升级 Pro）、会话列表（云端历史同步状态 / 加载 / 空 / 错误重试、新建 / 切换 / 清空 / 导出、分享当前对话为只读链接）、分享浮层（整段对话 / 单条消息、隐藏附件与文档引用开关、生成后复制链接） |
| 引用定位 / 产物预览 / 确认对话框 | `src/components/sheets.tsx`、`src/components/ui.tsx` | 文档引用按 `attachmentId + chunkId` 拉取真实原文分块；研究 / 文档产物预览与 MD / PDF 导出；二次确认对话框 |

底部导航固定为：**对话 / 智能体 / 模型 / 我的**；启动页通过启动进入，也可从「我的 → 启动页」回到启动页。

## 2. 交互与规则落地

- **验证码登录**（适配 Phase 2 已加入的认证）：
  - `POST /api/v1/auth/code` → `POST /api/v1/auth/verify`，令牌（access + refresh）与用户信息以 JSON 存入 Keychain / Keystore（`yai.auth.session`），不写 AsyncStorage。
  - `ServerClient` 自动附带 `Authorization: Bearer`；遇到 401 先用 refresh token 轮换一次并重试，刷新失败清除本机会话并弹出登录页；`logout` 调用服务端后清除本机会话，不触发登录过期浮层。
  - **游客体验（1 次内置通用对话）**：游客可浏览启动 / 模型 / 智能体 / 我的；在通用助手 + 内置模型下发送首条消息时自动向 `POST /api/v1/auth/guest` 领取 `gst_` 游客令牌（存 Keychain / Keystore `yai.auth.guest`，不写 AsyncStorage）并直发 `/api/v1/chat/stream`（不扣额度、不写云端会话）；体验使用后本地标记剩余 0，再次发送 / 研究 / 文档 / 上传 / 自有模型 / 重新生成 / 购买时触发登录，登录成功后自动继续被拦截的操作。服务端返回 `401 GUEST_CHAT_EXHAUSTED` 时同样引导登录并保留待重试动作。
  - **IAP 与 Pro 权益**：`services/iapService.ts` 提供可插拔 `IapClient`，默认 `EXPO_PUBLIC_IAP_MODE=mock` 生成 `mock_iap:` 模拟收据 / `purchaseToken`（Apple / Google 由平台选择，模拟购买记录存 Keychain / Keystore `yai.iap.mock.purchases.v1`），调用 `POST /api/v1/subscriptions/verify` / `/restore` 后以服务端返回的 `entitlement + quota` 更新本机额度与登录用户 `plan`；升级浮层显示模拟购买（月付 / 年付）、恢复购买与 Pro 有效期，「我的」页提供恢复购买入口与 Pro 状态。`EXPO_PUBLIC_IAP_MODE=live` 预留真实商店 SDK 入口，未打包 SDK 时显式报错，不伪造购买。
- **跨设备历史拉取与合并（账号历史）**：
  - 触发时机：已保存登录态启动、验证码登录成功、打开「会话」浮层时自动拉取；「我的 → 跨设备历史」可手动同步；「会话」浮层与「我的」均展示同步中 / 成功摘要 / 云端无会话空态 / 失败原因与重试。
  - 拉取流程：`GET /api/v1/sessions?limit=100` 按响应 `nextCursor` 连续翻页（最多 50 页保护 + 去重游标防循环），再逐会话 `GET /api/v1/sessions/:id/messages?limit=200` 拉取最近一页并记录该会话的 `nextCursor`；单个会话 404（已被删除）跳过，其他错误整体失败且不改动本机状态；同一时刻仅一个同步请求（in-flight 去重）。
  - 加载更早消息：对话页顶部在存在该会话 `nextCursor` 时展示「加载更早的云端消息」，按 `GET /api/v1/sessions/:id/messages?limit=200&cursor=` 每页 200 条向更早方向翻页，经同一合并逻辑按时间插入；加载失败保留已有消息并可重试，重复加载幂等；401 时引导登录。
  - 合并规则（纯逻辑 `src/core/sync.ts`，单测覆盖）：按 `serverSessionId` / 会话 id 匹配本机会话（无匹配则按远端 `agentId` 新建会话并加入对应智能体列表）；助手消息优先按 `serverMessageId` 匹配，其余按角色 + 文本 + 最近时间配对，保留本机消息 id / 附件引用；远端文本、步骤、来源、用量、结束原因、产物引用为权威内容，本机已缓存产物内容在 `artifactId` 一致时保留；本机 BYOK 消息、系统提示与未同步内容保留；远端消息按 `createdAt` 插入；重复拉取幂等不产生重复消息；保留本机非「新会话」标题，不改动当前选中会话。
  - 不删除云端已删除的本地会话；BYOK / 本机未同步消息不会回传云端；分页规则：会话每页 100 自动翻页（最多 50 页保护），消息每页 200（首屏最近一页 + 对话页按需加载更早页）；游标由服务端生成并校验，客户端只原样回传。
- **额度流水**：
  - 「我的 → 额度流水」打开独立页面，调用 `GET /api/v1/quota/ledger?limit=50`（响应带 `nextCursor`）；展示原因（发送前预估 / 完成实扣 / 停止生成扣费 / 失败未扣费 / 套餐额度调整 / 额度退回）、delta 文案（`delta` 为已用点数增量，≥0）、meta 白名单摘要、创建时间与周期起点；覆盖首次加载、空态、错误重试、保留旧数据的内联刷新失败提示与手动刷新。
  - 列表底部「加载更多流水」带 `cursor` 拉取下一页增量追加并按 `id` 去重；加载更多失败保留已展示流水并显示重试；到底后提示已显示全部 N 条；手动刷新重新拉取第一页。
- **分享管理与创建**：
  - 「会话」浮层「分享当前对话（只读链接）」与消息操作「分享此消息」均打开分享浮层，展示分享范围并可切换「隐藏附件与文档引用」开关：开启后请求 `hideAttachments: true`，不发送文档附件引用 / 页码 / 段落 / 原文摘录（公网来源标题与链接、产物仍保留），服务端再次过滤并在快照标记 `hideAttachments`，Web 只读页显示隐藏提示且不渲染附件相关引用。
  - 整段会话由 `buildShareRequestFromSession(session, { hideAttachments })` 将非系统消息（用户 / 助手文本、助手模型名）与去重来源（≤50）、最近产物构造成 `CreateShareRequest` 白名单（截断至契约上限：200 条消息 / 单条 20,000 字 / 标题 200 字）；单条消息由 `buildShareRequestForMessage(session, messageId, { hideAttachments })` 只包含该条消息文本 / 模型名及该消息自己的来源与产物（系统提示、空消息或不存在消息返回空并禁用/提示），两者均经 `CreateShareRequestSchema` 校验后 `POST /api/v1/shares`，成功后复制链接并提示；空会话不可分享；永不含 `apiKey`。
  - 「我的 → 我的分享」调用 `GET /api/v1/shares`，展示有效 / 已撤销 / 已过期状态、创建 / 撤销 / 过期时间；有效链接可复制或打开，撤销经二次确认调用 `DELETE /api/v1/shares/:token`（服务端按归属校验，撤销后公开访问返回 410）并刷新列表；覆盖加载、空态（引导去会话分享）、错误重试与内联刷新失败提示；仅展示当前登录账号的分享。
- **会话切换**：
  - 每个智能体维护独立会话列表与当前会话；同一智能体可新建多个会话并在「会话」浮层切换、清空、导出；各智能体历史互不串上下文；合并后的云端会话标注「已同步云端」，仅本机会话标注「仅本机」。
  - 同一会话内切换模型只影响后续消息；旧消息保留原 `modelRef / modelName` 标注；有消息时插入系统提示「已切换到 X，上下文保留」。
  - 生成中禁止切换模型 / 智能体 / 会话 / 清空 / 删除模型，提示先停止。
- **自有模型配置、保存与删除**：
  - 配置表单状态机：`idle → draft → testing → success / error`；编辑任一字段清除上次测试结果；测试中重复点击忽略；仅 `success` 可保存；保存失败保留草稿。
  - 校验与测试使用 `@yai/shared` 的 `validateModelConfig` / `testByokConnection`（经设备端 `directClient.ts`）；错误定位到字段；测试超时不算成功。
  - `apiKey` 只通过 `keyStore.ts` 写入 `expo-secure-store`（`yai.byok.key.<modelId>`）；模型元数据（白名单字段）存 AsyncStorage；不提供查看已保存明文 Key 的入口。
  - 删除模型二次确认 → 删除元数据 + `deleteModelKey(modelId)`；若删除的是当前模型，回退 `builtin-fast`、保留上下文并插入「已删除自有模型，回退到 YAI 极速，上下文保留」；取消无任何副作用。
- **对话与错误语义**：
  - 内置模型：`POST /api/v1/chat/stream`，SSE 事件经 `ChatStreamEventSchema` 校验后按 `message.started → (step/delta/sources/artifact)* → usage → done` 渲染；`usage.quotaRemaining` 同步额度卡。
  - 自有 / 本地模型：仅通用助手，通过 `streamByokChat` 设备直连（`expo/fetch`），不扣平台额度；失败只给「重试 / 编辑配置 / 切换内置模型」，绝不自动回退或扣费；切换内置前展示预估并要求确认。
  - 研究 / 文档任务：当前模型为自有 / 本地时，发送前展示目标内置模型、预估额度与剩余额度，用户确认后才切换并发送。
  - 停止 = abort 请求：保留已生成内容并标注「已停止生成」；停止后异步刷新额度；重新生成 / 重试复用原用户消息（不重复插入），仅在服务端已创建过该轮次（收到 `message.started`）时携带 `regenerateOf`。
  - `402 QUOTA_EXHAUSTED` → 额度不足浮层（使用自有模型 / 升级 Pro）；`402 QUOTA_CONFIRM_REQUIRED` → 展示预估区间与余额，确认后带 `confirmEstimate: true` 重发；失败 / 拒答 / 停止标注按契约展示。
- **文档助手**：
  - 文件选择（`expo-document-picker`）→ 本机拦截格式与大小（PDF / Word / TXT，≤20MB）→ `POST /uploads/presign` → `PUT` 直传（不携带登录令牌）→ `POST /uploads/:id/complete` 索引。
  - 文件状态：索引中 / 可用 / 失败；失败可重试 `complete` 或移除；本地无文件时直接引导添加，不发请求。
  - 引用点击按 `attachmentId` + 分块 `id` 拉取真实原文分块并显示页码 / 段落；无依据拒答按 `refused` 展示且显示实际消耗。
- **研究助手**：步骤、≥5 来源（标题 / 域名 / 关键信息 / 链接）、正文引用、产物卡片；产物可预览并导出 MD / PDF（`POST /artifacts/:id/export`，写入缓存后调用系统分享）。
- **额度展示**：启动页、对话上下文条、消息底部实扣、模型页与我的页额度卡保持一致；≤20% 提示偏低，耗尽阻断发送。
- **数据导出与删除**：
  - 导出：生成 JSON 包（账号、当前模型、模型元数据、额度快照、各智能体会话 / 消息 / 产物内容、文档摘要），逐字段白名单构造，**永不含 `apiKey`**；优先系统分享，不可用时复制到剪贴板。
  - 删除全部本地数据：二次确认 → 逐个删除自有模型 Key → 服务端登出并清本机会话令牌 → 清除 AsyncStorage → 重置状态回到启动页。
- **隐私与数据去向**：上下文条与「我的」始终显示内置 → YAI 云 / 自有 → 服务商域名 / 本地 → 本机或局域网，并说明默认不用于训练。

### 2.1 v1.1 主题系统与个性化数据层（P0-2 / P0-3 部分）

- **主题系统**（`apps/mobile/src/theme/index.tsx`，`ThemeProvider` / `useTheme` / `useThemedStyles` / `useBrandCoverStyles`）：
  - 语义 token 来自 `@yai/shared` 的 `resolveTheme`：`bg.* / border.* / text.* / accent.* / status.* / overlay / code`；4 主题色（朱砂默认 / 松石 / 靛蓝 / 琥珀）只改 `accent.*`，不改 `status.success / danger` 等语义色。
  - 3 明暗（`system / light / dark`）× 4 主题色 × 3 字号（`small / standard / large`，系数 `0.88 / 1.0 / 1.12`）；`useColorScheme` 监听系统，取不到系统值回退 `light`；`app.json` 已改 `userInterfaceStyle: "automatic"`。
  - 设备级持久化 `AsyncStorage` 键 `yai.mobile.appearance.v1`（非 SecureStore、不写服务端、不参与云同步）；`ThemeProvider` 首帧前读取外观，加载期间显示固定品牌封面底色避免主题闪烁；切换外观不重置会话 / 模型 / 登录态。
  - 启动页固定品牌深色封面（`BRAND_COVER`：背景 `#123B33` / 卡片 `#1B4A40` / 边框 `#2F6357` 等），不随明暗 / 主题色变化（DV-01）。
  - 现有 9 页面 + `ui.tsx` / `sheets.tsx` / `MessageItem.tsx` / `MarkdownText.tsx` / `App.tsx` 已逐页迁移到主题 token 与 `fs()` 字号缩放；组件中无硬编码 hex 与未缩放 `fontSize`；`Text` 默认 `allowFontScaling` 叠加系统无障碍缩放；按钮 / 输入框使用最小高度与弹性布局，大字号不截断。
  - 3×4×3 回归：`packages/shared/test/theme.test.ts` 遍历 36 组合校验 token / 对比度 / 字号 / `brandCover` 不变性；真机 / 模拟器截图回归待设备环境。
- **本地个性化数据层**（`src/core/types.ts` / `state.ts` / `export.ts`）：
  - `AppState` 新增 `persona`（默认空、`style=default`）与 `quickCommands`（默认播种 4 条预置；v1.0 旧存档加载时自动补齐）；`normalizeState` 白名单归一化并限制快捷指令最多 20 条。
  - 消息新增 `meta`（`personaLabel / memoryCount / promptVersion`）；服务端 SSE `message.started.meta` 与 BYOK 本地生成均写入，旧消息不改写；消息底部已渲染「人设：…」「参考 N 条记忆」（N>0 时）。
  - 导出包新增 `persona / quickCommands / appearance` 与消息 `meta`，仍逐字段白名单构造、永不含 `apiKey`；「删除全部本地数据」同时清除外观键并恢复默认主题 / 人设 / 预置快捷指令。
- **BYOK 提示词编排**（`src/providers/directClient.ts`）：
  - 直连前调用共享 `assemblePrompt`（安全 → 通用任务契约 → 人设 / 指令 → 风格），以 system 消息注入；不改变设备端直连、不扣平台额度、不复制 Key；配置页与对话上下文条提示「人设文本会随请求发往服务商」。
- **P0-5 / P0-6 个性化页面、入口与账号级同步（本分支已落地）**：
  - **入口**：启动页右上「个性化」按钮 + 信任区「设置人设 ›」；我的页资料卡下个性化摘要卡（人设 / 外观 / 快捷指令条数 / 同步态 / P1 占位说明）；对话页上下文条下「人设：… ›」与「记忆：逐步开放 ›」，输入框左侧「快捷指令」按钮；底部导航仍固定 4 个 Tab（对话 / 智能体 / 模型 / 我的），个性化页面以全屏浮层打开。
  - **个性化 Hub**：预览卡、人设摘要、外观面板（`THEME_MODES` / `ACCENT_IDS` / `FONT_SIZE_IDS` 全部来自共享契约；`updateAppearance` 即时生效并写入设备级 `yai.mobile.appearance.v1`，不重置会话 / 模型 / 登录）、快捷指令摘要、P1 入口、同步状态与「立即同步」。
  - **人设页**：角色 ≤40 / 5 风格 / 指令 ≤500；空值允许保存（恢复默认）；字段级错误不保存；保存后下一轮生效、旧消息不改写；任务型智能体保留结构文案（研究 ≥5 来源与引用、文档无依据拒答）；BYOK 提示人设文本会随请求发给服务商、不包含 Key。
  - **快捷指令管理 / 浮层**：契约上限 20 条、标题 ≤20、内容 ≤500（首版预置 4 条可编辑示例；P1 记忆注入的「≤20 条 / 1200 字」为独立口径，仅在占位页说明）；管理页支持新建 / 编辑 / 删除（确认）/ 作用域（全部 / 通用 / 研究 / 文档）/ 字段级错误 / 重复标题提示 / 达 20 条禁用新增 / 空态；浮层只显示当前智能体可用 + 全部；点击模板由纯函数 `insertQuickCommandText` 插入：空输入直接填入，非空追加到光标 / 末尾（必要时补换行），不覆盖、不自动发送。
  - **账号级同步与 409 冲突**：登录 / 启动（已保存登录态）/ 打开 Hub / 登录成功自动同步；`GET/PUT /api/v1/personalization/persona` 与 `GET/POST/PATCH/DELETE /api/v1/personalization/quick-commands`；保存人设 / 编辑快捷指令携带 `baseVersion`，服务端返回 409 `CONFLICT` 时解析 `details.current`，弹窗提示云端当前值并可「载入云端版本」或「保留草稿」，保存失败不产生半保存、不丢草稿；游客模式只改本机（版本递增），登录后按 Q7 合并（账号为空且本机有内容 → 采纳本机并回传；账号非空 → 账号权威）；退出登录 / 登录过期 / 删除全部数据清理个性化缓存，避免跨账号串数据。
  - **P1「逐步开放」占位**：启动时拉取公开 `GET /api/v1/config` 的 `flags`（默认 `false`；demo/test 可用 `FEATURE_MEMORY` / `FEATURE_CUSTOM_AGENTS` 开启，生产保持关闭）；Hub 与占位页展示「P1 · 逐步开放」与 flag 状态、首版边界与上线硬门槛；不创建记忆、不提供工具 / 知识库；flag 关闭不影响 P0 与现有对话主线。
  - **导出 / 删除**：导出包继续包含 `persona / quickCommands / appearance` 与消息 `meta`（逐字段白名单，永不含 Key）；删除全部本地数据清除外观键并重置人设 / 预置快捷指令。

## 3. 数据存储边界

| 数据 | 存储位置 | 说明 |
|------|----------|------|
| `apiKey` | `expo-secure-store`（`yai.byok.key.<modelId>`） | 仅 Keychain / Keystore；不进 AsyncStorage、状态树、导出包、日志、服务端请求 |
| 登录会话令牌 | `expo-secure-store`（`yai.auth.session`） | 仅本机安全存储；删除全部本地数据 / 退出登录时清除 |
| 游客体验令牌 | `expo-secure-store`（`yai.auth.guest`） | 仅本机安全存储；1 次体验用完后保留「已用完」标记；删除全部本地数据时清除 |
| 模拟购买记录（mock IAP） | `expo-secure-store`（`yai.iap.mock.purchases.v1`） | 仅 mock 模式的本地购买元数据（商品 / 交易号 / 过期时间，非支付凭据）；用于演示恢复购买；真实模式使用商店 SDK 票据 |
| 模型元数据 / 会话 / 消息 / 文档摘要 / 偏好 / 人设 / 快捷指令缓存 | AsyncStorage（`yai.mobile.state.v1`） | 保存前经 `normalizeState` 白名单归一化，持久化文本中不出现 `apiKey`；跨设备拉取的会话 / 消息与 `artifactId` 引用同样只保存白名单字段，不含 Key；v1.1 增加人设与快捷指令本机缓存 |
| 外观（明暗 / 主题色 / 字号） | AsyncStorage（`yai.mobile.appearance.v1`） | **设备级、仅本机**；非 SecureStore、不写服务端、不参与云同步；删除全部本地数据时清除并恢复默认 |
| 历史同步状态 / 分页游标 / 额度流水 / 分享列表 | 内存（页面 / 控制器状态） | 每次进入页面或触发同步重新从服务端拉取，不写入本机存储；历史游标按 `serverSessionId -> nextCursor` 仅保存在控制器内存，用于对话页加载更早消息 |
| 导出文件 / 产物文件 | `Paths.cache` | 临时导出后调用系统分享；不写入云端 |

## 4. 模块结构

```
apps/mobile/
├── App.tsx                         # 根组件：启动加载、页面切换、底部导航、浮层与对话框挂载
├── src/
│   ├── api/serverClient.ts         # REST + SSE 客户端（Bearer / 401 refresh / strict 校验 / 错误信封；会话与消息、额度流水、分享列表 / 创建 / 撤销）
│   ├── api/errors.ts               # ApiError 与统一错误信封解析
│   ├── core/                       # 纯逻辑（无 RN / Expo 依赖，单测覆盖）
│   │   ├── state.ts                # 状态初始化 / 归一化、会话 / 消息、模型切换与删除、SSE 事件归约、重新生成准备、个性化本地状态
│   │   ├── personalization.ts      # 外观 / 人设 / 快捷指令摘要与文案、过滤与插入、登录合并、409 冲突解析、P1 占位文案（v1.1）
│   │   ├── sync.ts                 # 跨设备历史拉取后的会话 / 消息合并（含更早分页插入）、统计与同步状态文案
│   │   ├── ledger.ts               # 额度流水原因标签 / tone / delta / meta 白名单摘要
│   │   ├── shares.ts               # 分享状态文案、生命周期文案、整段会话 / 单条消息白名单分享请求与 hideAttachments
│   │   ├── guestSession.ts         # 游客会话解析 / 序列化 / 过期与次数判断
│   │   ├── iap.ts                  # 模拟购买负载 / 时长 / 白名单解析 / 权益有效期文案
│   │   ├── models.ts / quota.ts / format.ts / attachments.ts / authSession.ts / export.ts / history.ts / ids.ts
│   ├── config/                     # api.ts（服务端地址）/ iap.ts（EXPO_PUBLIC_IAP_MODE）
│   ├── hooks/useAppController.ts   # 应用控制器：状态 + API + 流式 + 游客体验 + IAP + 附件上传 + 跨设备历史分页同步 / 更早消息 + 账号子页 + 分享浮层 / 单条消息分享 + 个性化同步 / 409 冲突 / 快捷指令 CRUD + P1 flags + 导出 / 删除 + 浮层
│   ├── security/                   # keyStore.ts（Key）/ sessionStore.ts（登录令牌 + 游客令牌）
│   ├── storage/localStore.ts       # AsyncStorage 本机持久化
│   ├── services/                   # iapService.ts（mock / live 可插拔）/ 附件选择 / 文本与二进制分享
│   ├── providers/directClient.ts   # BYOK 设备端直连 + 共享 PromptAssembler 注入（v1.1）
│   ├── theme/                      # ThemeProvider / useTheme / useThemedStyles / 设备级外观持久化 / brandCover（v1.1）
│   ├── components/                 # ui.tsx / sheets.tsx / MessageItem.tsx / MarkdownText.tsx
│   └── screens/                    # Launch / Chat / Agents / Models / Config / Me / Login / Ledger / Shares / Personalization / Persona / QuickCommands / P1Placeholder
└── test/                           # vitest 单测（core 21 + account 10 + serverClient 27 + personalization 16 + visual-matrix 3 = 77 个）
```

## 5. 验证情况（2026-12-25）

**已执行并通过（本轮移动端细节补齐后重跑）：**

- `pnpm --filter @yai/mobile typecheck`：`tsc --noEmit` 通过。
- `pnpm --filter @yai/mobile test`：**77 个单测通过**（`core.test.ts` 21 个 + `account.test.ts` 10 个 + `serverClient.test.ts` 27 个 + `personalization.test.ts` 16 个 + `visual-matrix.test.ts` 3 个）：
  - v1.1 个性化（`personalization.test.ts` 16 个）：旧状态默认补齐、归一化过滤与 20 条上限、SSE / BYOK meta、导出含人设 / 快捷指令 / 外观且不含 Key、云端合并保留 meta、共享 PromptAssembler 组装、重置默认；外观摘要 3×4×3 标签、快捷指令按智能体过滤 / 空输入填入 / 非空追加到光标或末尾 / 不覆盖不自动发送 / 草稿字段级校验 / 重复标题提示、本机人设与快捷指令版本递增 / 20 条上限 / 删除与重置、登录合并（空账号采纳本机并回传 / 非空账号权威）、409 冲突解析、P1 占位文案随 flag 变化、导出与清理覆盖新实体。
  - API 客户端（`serverClient.test.ts` 27 个，新增 3 个）：`GET /api/v1/config` 公开读取（不带登录态）、人设 GET / PUT 携带 `baseVersion` 与 409 `details.current` 映射 + strict 校验、快捷指令列表 / 新建 / 编辑 / 删除 + `baseVersion` + 422 `LIMIT_EXCEEDED` + strict 校验。
  - DV-15 视觉矩阵（`visual-matrix.test.ts` 3 个）：36 组合 × 浅 / 深系统回退共 72 行对比度 / 字号 / `brandCover` 不变性校验；语义色不被主题色改变；源码静态审计无硬编码 hex、无未缩放 `fontSize`。可通过 `pnpm --filter @yai/mobile visual:matrix` 单独执行。
  - 以下为原有测试覆盖摘要：
  - 状态核心：每智能体独立会话、多会话新建 / 切换 / 清空、同会话切换模型系统提示与旧标注、SSE 事件顺序与额度同步、停止 / 拒答 / 失败、重新生成不重复用户消息（含发送前失败不携带 `regenerateOf`）、删除模型回退与提示、持久化归一化 / 脱敏（剔除 `apiKey` 与未知字段）、导出包不含明文 Key 且含产物内容、文档校验、登录会话解析、游客会话解析 / 过期与次数判断、mock 购买负载时长 / 白名单解析 / 权益有效期、额度 helper、历史构造。
  - 账号页纯逻辑（`account.test.ts`）：跨设备会话 / 消息合并（按 `serverMessageId` / 内容 + 最近时间配对、本地 id / 附件 / 系统提示 / BYOK 消息保留、远端权威字段与产物引用、按时间插入、新会话加入对应智能体、当前会话不变、重复拉取幂等）、更早分页插入与重复拉取幂等、本地流式占位升级为远端完整回答、空列表 / 未知智能体跳过 / 同步状态文案、`artifactId` 持久化归一化且不落 `apiKey`、额度流水原因 / delta / meta 摘要、分享状态 / 生命周期文案、从会话构造白名单分享请求（过滤系统提示 / 空消息、去重来源、截断上限、不含 `apiKey`）、`hideAttachments` 隐藏文档附件来源、单条消息分享仅带该消息及其自身来源 / 产物。
  - API 客户端：验证码登录与 session 保存、strict 校验拦截非法入参、429 限流信封、401 refresh 轮换重试、refresh 失败清会话回调、登出、SSE 事件顺序与契约校验、402 额度错误信封、abort 返回已停止、上传 presign / 直传不带登录令牌 / host 改写 / complete、文档列表与详情、产物导出与 UTF-8 文件名、游客会话领取 / 游客令牌对话不写登录态、`GUEST_CHAT_EXHAUSTED` 错误码保留、订阅校验 / 恢复 / 状态 / 额度流水 API 与错误映射、strict 拦截 apiKey；跨设备会话列表 / 消息拉取 / 创建 / 修改 / 删除与 query strict 校验、分享列表 / 创建 / 撤销与白名单 strict 校验 / 403 映射、额度流水 limit 1–100 校验；新增会话 / 消息 / 额度流水 `limit + cursor` 查询参数与 `nextCursor` 解析、空游标 / 额外字段 strict 拦截。
- `npx expo export --platform ios --output-dir /tmp/yai-mobile-export`（在 `apps/mobile` 下执行）：Metro 成功产出 iOS bundle（**792 modules，2.7MB**），说明 JS/TS 依赖与新增页面 / 组件树可被 Expo 正常打包。
- `pnpm check`（全仓，v1.1 P0-5 / P0-6 本轮）：`packages/shared` 53 个单测通过；`apps/mobile` 77 个单测通过；`apps/server` 129 个测试通过（115 单测 + 14 个 Postgres 集成测试，本地 PostgreSQL 17.12 + pgvector 0.8.0 实测，`0006`/`0007` 迁移与并发上限锁通过）；全仓 typecheck（含 Web 只读页）通过；`pnpm build` 通过；`expo export --platform ios` Metro 打包成功（792 modules，2.7MB）。
- 真实 HTTP 冒烟（构建产物 `apps/server/dist/index.js` + PostgreSQL 17.12 + pgvector 0.8.0，本轮）：`/healthz`、`/api/v1/config`（flags 默认关闭 / limits / promptVersion）、验证码登录、人设 GET 默认 / PUT `baseVersion=1` → v2 / 过期 `baseVersion=1` → 409 `CONFLICT` 带 `details.current`、快捷指令首次播种 4 条 / POST / PATCH `baseVersion=1` → v2 / 过期 `baseVersion=1` → 409 / DELETE 204 / 删除后列表 4 条、P1 `/memories` flag 关闭 → 403 `FEATURE_DISABLED` 全部通过。
- `pnpm build`：服务端 tsup 打包与 Web Next.js 生产构建（含 `/s/[token]`）通过。
- **既有真实服务端联调冒烟（前序阶段记录，本轮未重跑）**（服务端 `buildApp` + 内存仓储，无需 PostgreSQL；使用移动端 `ServerClient` + Node `fetch`）：
  - 验证码登录 → `GET /quota` → 通用对话 SSE → 上传 TXT（presign / PUT / complete，4 分块）→ 文档问答（真实段落引用 + `GET /documents/:id` 分块定位）→ 研究任务（6 个来源 + 产物）→ 导出 MD（2498 字节）与 PDF（`%PDF-`，100110 字节）→ 额度同步 → 登出后 401 全链路通过。
- **既有真实 HTTP 冒烟（第 5 项前序阶段，服务端构建产物 + PostgreSQL 17 + pgvector，19/19 通过）**：游客领取 → 通用对话（0 扣费）→ 二次 `GUEST_CHAT_EXHAUSTED`；登录 → 免费额度 → mock Apple 收据校验（Pro 1200，响应不含收据）→ 重复校验幂等 → 额度 / 单笔 adjust 流水 / 订阅状态 → mock Google 恢复购买 → 会话创建 / 对话 / 消息 / 修改 / 列表 / 删除 → 分享列表。移动端客户端协议由 `serverClient.test.ts` 覆盖。

**未执行 / 受环境限制：**

- 本环境无 iOS / Android 模拟器与真机，**未进行真机 / 模拟器 UI 交互验收**；以下原生能力仅通过类型检查与打包验证，未在设备运行时实测：
  - Keychain / Keystore（`expo-secure-store`）真实读写与删除（含登录令牌、游客令牌、模拟购买记录）；
  - 系统文件选择器、文件字节读取（`expo-document-picker` + `expo-file-system`）；
  - 系统分享 / 剪贴板（`expo-sharing` / `expo-clipboard`）；
  - `expo/fetch` 在原生环境的流式中止行为（`@yai/shared` 已用注入 fetch 单测覆盖逻辑，服务端 SSE abort 已有单测）；
  - Android 局域网明文流量配置（上线前需 network security config 限定私有网段）；
  - **真实应用商店 IAP**：当前构建未打包 `expo-iap` / StoreKit / Play Billing，无 App Store Connect / Google Play 商品与沙箱账号；`EXPO_PUBLIC_IAP_MODE=live` 仅预留入口并显式报错。真实购买、收据获取、恢复购买与商店结算待真机与商店配置验证（服务端真实协议已用本地 HTTP 替身验证，见边界文档 2.3）。
  - **本轮新增 / 变更界面**：分享浮层（含隐藏附件开关）、消息操作「分享此消息」、对话页「加载更早的云端消息」、额度流水「加载更多流水」仅通过 typecheck / 单测 / Metro 打包验证，未在模拟器或真机渲染与交互验收；系统剪贴板复制分享链接、`Linking.openURL` 打开只读分享页、确认弹层撤销、跨设备同步分页滚动与加载更多失败重试待真机确认。移动端新增客户端方法通过注入 fetch 单测覆盖契约与错误映射，未连接真实 Postgres 服务端做端到端 UI 联调。
  - **PostgreSQL 实测限制**：本轮环境无 PostgreSQL 实例 / 未设置 `TEST_DATABASE_URL`，10 个 Postgres 集成测试跳过；新增迁移 `0005_pagination_indexes.sql` 与 Postgres keyset 分页 SQL 仅通过类型检查与代码审阅，待有 PostgreSQL 16+ / pgvector 环境执行 `pnpm db:migrate` 与集成测试验证。

## 6. 遗留问题与后续

1. **会话云同步（已接入分页拉取与合并）**：已支持登录 / 启动 / 打开会话浮层自动拉取与手动同步，会话按 `nextCursor` 自动翻页（每页 100，最多 50 页保护），每会话首屏拉取最近 200 条消息并在对话页按需「加载更早的云端消息」（每页 200）；剩余边界：本机 BYOK 与本机未同步内容不会回传云端；本地会话标题修改 / 删除不推送服务端；云端已删除的会话不会从本机移除；超过 50 页的极端会话量未继续加载；会话文档附件范围不随历史恢复；冲突策略为「远端消息权威 + 本地保留未同步内容」，无逐条冲突选择 UI；真机弱网与大量会话性能待验收。
2. **游客体验已落地（mock 验证）**：服务端原子限制 1 次内置通用对话、移动端首聊直发并在用完后引导登录；剩余边界：限制按游客令牌 + 每 IP 发放限流，非设备强绑定，多实例限流待 Redis；真机 UI 体验待验收。
3. **IAP 待真实商店 / 真机**：服务端已实现可插拔 mock / Apple verifyReceipt / Google subscriptionsv2 校验、恢复购买、Pro 权益与额度更新，移动端已接入模拟购买 / 恢复购买 / 有效期；真实商店凭据、沙箱测试购买、移动端商店 SDK 打包与真机结算待后续（Apple 建议迁移 App Store Server API + JWS；Google 需服务账号令牌自动刷新与退款通知）。
4. **额度流水与分享管理（已接入分页与分享细节）**：额度流水支持游标分页与「加载更多流水」；整段会话与单条消息均可分享，分享浮层支持 `hideAttachments`（隐藏附件与文档引用）；剩余边界：流水暂无按周期筛选 / 导出，分享图片尚未支持，隐藏附件开关无独立预览确认页；真机剪贴板、打开链接与撤销确认交互待验收。
5. **分享**：整段会话 / 单条消息的只读链接创建（`POST /api/v1/shares`）、`hideAttachments` 开关（服务端过滤文档附件来源并在快照标记，Web 只读页显示隐藏提示）与「我的分享」列表 / 复制 / 打开 / 撤销已实现；图片分享仍待补；Web 只读页与撤销二次确认交互待真机 / 浏览器验收。
6. **附件删除**：服务端暂无删除附件接口；移动端「移除」仅从当前会话文件范围移除，不删除服务端文件对象。
7. **原生运行时验证**：需在模拟器 / 真机补 AC-A01~A05、B01~B08、C01~C02、C04 的逐条验收，重点确认 Keychain / Keystore、文件选择与分享、原生流式停止与弱网错误提示、游客首聊与 Pro 模拟 / 恢复购买流程。
8. **样式与可访问性（v1.1 更新）**：已落地主题系统（3 明暗 × 4 主题色 × 3 字号、系统无障碍缩放、启动页固定品牌封面、现有 9 页面逐页迁移）；真机 / 模拟器视觉截图回归与逐控件无障碍标签仍待补；动效仍为最小实现。
9. **v1.1 个性化 P0 已落地（P0-5 / P0-6）**：个性化 Hub、人设与自定义指令页（含任务型智能体保留结构文案）、外观面板（3 明暗 × 4 主题色 × 3 字号，设备本地存储）、快捷指令管理页与输入框浮层（20 条 / 409 冲突提示 / 追加不覆盖不自动发送）、启动页 / 我的页 / 对话页入口、上下文条人设 / 记忆入口、账号级 `version/baseVersion` 同步与 409 冲突提示（保留草稿 / 载入云端版本）、P1「逐步开放」占位页（demo/test flag 开、生产关）均已实现；**无真机 / 模拟器环境，未做真机 UI 交互与截图验收**，DV-15 3×4×3 以可执行矩阵 + 源码静态审计替代截图；真机截图、系统无障碍字号、逐控件无障碍标签与真实设备 Keychain / 文件 / 分享 / IAP 仍待设备与凭据环境。P1 记忆与自建智能体仅保留入口 / 契约 / 表 / flag，完整能力未实现（后续灰度）。
