# YAI-Agent PRD v1.1 范围覆盖与差距报告

> 分析日期：2026-12-25（Asia/Shanghai）  
> 分析方式：只读分析，未修改任何业务代码，未提交、未推送。  
> 需求基线：`/home/trae/yai-agent/mvp-v1.1/YAI-Agent-MVP-PRD-v1.1.html`（另有同名 PDF）、`YAI-Agent-MVP-Prototype-v1.1.html`、`YAI-Agent-MVP-v1.1-Change-Notes.html`（另有同名 PDF）。  
> 实现基线：共享目录 `/home/trae/yai-agent/patches/fix-merge-gaps-docker-ci.bundle` 的 `fix/merge-gaps-docker-ci` 分支，commit **`60186e8`**（已包含此前全部 Phase 2 分支的集成结果）；仓库 `https://github.com/lvbw/YAI-Agent`，`main` 仍为 `e77799c`。  
> 团队架构基线（本次并入）：共享目录 `/home/trae/yai-agent/scaffold/YAI-Agent` 的 `main` 分支 commit **`9c09567`**（领先 `origin/main` 1 个提交，未推送），包含 `docs/ADR-0002-personalization-v1.1.md` 及同步更新的 `docs/ADR-0001-architecture.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`、`README.md`；该基线以 `e77799c` 脚手架为代码基线编写，落到 `60186e8` 时需按第 3 节做适配（迁移编号、已有认证/Postgres/移动端页面、已有 `AGENTS` 目录等），**不另起技术栈**。  
> 说明：下文 `60186e8` 证据路径均相对于该分支代码树（本次分析在临时目录检出该 bundle 分支，工作区仓库未被改动）；共享基线文档证据以 `/home/trae/yai-agent/scaffold/YAI-Agent`（`9c09567`）为准。

---

## 0. 执行摘要

1. **v1.1 新增的个性化能力在 `60186e8` 中完全没有实现**：FR-16 人设与自定义指令、FR-17 外观主题与字号、FR-18 快捷指令（P0），以及 FR-19 记忆与偏好、FR-20 用户自建智能体（P1），在 `apps/mobile`、`apps/server`、`packages/shared` 中均未找到状态模型、接口、数据表、提示词编排或页面入口；PRD 新增的 4 个页面/子页（个性化、人设与自定义指令、记忆与偏好、创建/编辑智能体）全部缺失。
2. **v1.0 两条模型主线与 Phase 2 支撑能力基本落地**：按 PRD 的 17 条基线 AC 口径，**13 条已实现、4 条部分实现**（B08、C01、C03、C04）；其余大量代码与单测集中在内置/自有模型、研究/文档管线、额度、分享、登录/游客/IAP、Postgres 持久化与 Docker/CI。
3. **按 PRD v1.1 验收口径，当前不能通过 v1.1**：AC-D01–D05 全部缺失；AC-D06 的“不破坏首启/模型主线”部分成立，但“我的页个性化入口、对话页人设/记忆入口与快捷指令按钮”等必需增量全部缺失，因此 AC-D06 不通过。
4. **当前实现文档仍停留在 v1.0 / Phase 2 口径**：`README.md`、`docs/MOBILE-APP.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`、`docs/ADR-0001-architecture.md` 均未覆盖 v1.1 的 FR-16–20 与 AC-D01–D06；`docs/MOBILE-APP.md` 甚至明确写明“未做深色模式”，与 v1.1 P0 外观要求直接冲突。
5. **基线 P0 仍有几处实质性缺口**（非 v1.1 新增，但属于 PRD v1.1 P0 范围）：内置模型不支持图片输入（仅 PDF/Word/TXT 文件）；通用助手的“联网”开关在服务端无实际效果；分享仅支持只读链接、不支持图片分享，敏感信息隐藏仅覆盖附件/文档引用；“我的”页没有“重置演示”；生产级短信/邮件验证码与真实商店 IAP 仍为 mock/预留。
6. **团队 v1.1 架构基线（`9c09567`）已给出冻结契约与实施顺序**：`ADR-0002-personalization-v1.1.md` 明确四项核心契约（`PromptAssembler` + 版本、`AgentRegistry` / `agentId` 放宽、SSE `message.started.meta` / `messages.meta`、账号级 `version` + 冲突 + 软删除同步模型），并给出 P0/P1 数据模型与 P0-1–P0-6 实施顺序；`IMPLEMENTATION-BOUNDARIES.md` 将验收扩为 **23 条**（原 17 条 + AC-D01–D06）。该基线以 `e77799c` 为代码基线，落到 `60186e8` 时必须复用现有 Fastify/Postgres/Expo/Next/shared 技术栈，重点适配迁移编号（基线 `0002/0003` → 本分支 `0006/0007`）、已有认证/Postgres 仓储/移动端 9 页面、已有 `AGENTS`/`AgentId` 与 `messages` 表结构，详见第 3 节。
7. **产品口径已明确优先级**：**P0 个性化三项（人设与自定义指令、外观主题与字号、快捷指令）首版必交付**；**P1 记忆与自建智能体保留入口与验收清单但延后实施**（不作为首版 P0 上线阻塞项，P1 上线前仍须过 AC-D04/D05 硬门槛）。据此重排优先级：P0 首版必交付 → 基线 P0 缺口/生产闭环 → P1 延后（保留入口/验收）。详见第 5 节偏差清单与第 6 节实施建议。
8. **建议路线**：先按团队基线 P0-1→P0-6 落地“共享契约 → 主题系统 → PromptAssembler 双平面接入 → 服务端持久化/接口 → 移动端页面/入口 → 回归验收”，同时用产品确认单收敛偏差清单与剩余冲突；P1 只保留入口/关键页占位与验收映射，完整表/接口/注入在 feature flag 后置，不阻塞首版。

### 状态口径

| 状态 | 含义 |
|---|---|
| **已实现** | `60186e8` 中存在对应代码与单测/验证记录；仍可能有“真机/真实外部凭据待验收”的验证尾巴，会在说明中注明。 |
| **部分实现** | 只覆盖部分链路（如仅 UI 无后端、仅 mock、仅链接无图片、仅拉取无回传、仅文档无图片），或行为与 PRD 验收标准存在可观察差距。 |
| **缺失** | 在 `apps/mobile`、`apps/server`、`packages/shared`、迁移脚本与文档中均未找到对应实现（或仅有无关的静态文案）。 |

---

## 1. PRD v1.1 的 P0/P1 功能清单、关键交互与验收标准

> PRD v1.1 文档状态为“待评审 · 2026-12-25”，包含 Q1–Q8 待决策与多处 `[Assumption, TBD]`。以下按 PRD 原文归纳，不替产品补决策。

### 1.1 端形态、范围与优先级

| 维度 | P0（首版必须上线） | P1（验证后 1–2 个迭代） | P2 / 明确不做 |
|---|---|---|---|
| 端 | iOS / Android 移动 App；Web 只读分享页；登录/游客为支撑能力 | 桌面伴侣、知识空间、Projects、MCP/连接器、语音、Artifacts/Canvas/PPT/Word、自动模型路由、超额加油包、Web 订阅管理 | Agent/Skill 市场、多 Agent、团队 RBAC/审计、私有化/SSO/SLA、端侧小模型、图像/视频生成、开放 API |
| 模型 | 内置 YAI 极速/深度两档；自有五入口（OpenAI、Anthropic、DeepSeek、OpenAI 兼容、Ollama 本地） | 自动路由（成本/能力） | 权重上传、手机端本地推理、300+ 模型市场 |
| 对话/任务 | 流式、多轮、停止/重试、历史、图片/文件输入（内置）、可选联网；通用/研究/文档三智能体；步骤/引用/导出 MD/PDF；写作仅模板 | 语音、Artifacts/Canvas、PPT/Word | 开放编排、自动外部副作用（发信/发布/下单） |
| 资产/数据 | 文档助手文件范围 + 会话附件；会话云同步；密钥本机安全存储；导出/删除；默认不训练 | 独立知识空间、Projects、本地 embedding | 不可见记忆、广告、多档会员 |
| 商业 | Free + 一档 Pro（测试价 ¥39/月、年付 ¥299）；BYOK 永远免费 | 超额加油包 | 多档会员、广告 |
| 个性化（v1.1） | **P0：** 全局人设与自定义指令、外观主题与字号、快捷指令；不阻塞首启，不改变模型接入与计费 | **P1：** 记忆与偏好（默认带开关、可查看/编辑/删除）；用户自建智能体（名称/头像/提示词/绑定模型；不含工具/知识库） | 自建工具/知识库、Agent 市场、不可见记忆 |

**三条底线（共享规则）**：数据去向可见、不自动扣费、密钥不出本机。  
**个性化全局层约束**：人设/外观/快捷指令作用于官方智能体；自建智能体可关闭“沿用全局回答风格”；人设不能关闭引用、拒答与安全规则，研究/文档任务结构不变。

### 1.2 P0 功能清单（FR-01–FR-18）

| FR | 优先级 | 功能 | 关键交互 / 处理规则 | 结果 / 异常边界（摘要） |
|---|---|---|---|---|
| FR-01 | P0 | 启动页：当前模型、开始对话、配置自有模型 | 默认 YAI 极速；显示当前模型名、来源（内置/自有/本地）、额度或服务商信息、数据去向；点模型卡开模型浮层；点“使用自有模型/配置”进配置页；点“开始对话”进对话页；模型选择本机持久化 | 不配 Key 可开始对话；启动/对话/模型页当前模型一致；内置不可用保留“重试/切换自有模型”，不空白页；无自有模型时浮层只显示内置+配置入口 |
| FR-02 | P0 | 内置模型：两档、零配置、免费额度 | 只暴露 YAI 极速（日常/改写/轻任务）与 YAI 深度（研究/复杂推理/长文）；默认极速；实际模型由后端路由；请求发 YAI 云并扣额度 | 首条流式；消息落库；消息底部“由 YAI 深度 生成 · 消耗 N 额度”；完成后扣减；额度不足发送前阻断并打开额度不足浮层；停止保留已生成内容 |
| FR-03 | P0 | 对话内核：流式、停止、重试、历史、附件与联网 | 多轮、Markdown/代码、历史、停止、重新生成；内置支持图片与文件输入；P0 自有仅保证文本；通用可手动开关联网、研究默认开启；文件上限 20MB（PDF/Word/TXT），超限/格式错误发送前提示 | 用户/助手消息按序上屏；流式有光标与停止按钮；停止保留部分并标注“已停止生成”；历史重进仍在；空输入不发送；网络失败保留输入并可重试；附件解析失败明确报错；自定义模型不支持图片/文件时提示切内置而非静默丢弃 |
| FR-04 | P0 | 会话内模型切换与失败回退 | 点模型胶囊切换内置/自有/本地；只影响后续消息，旧消息保留原模型标注，上下文沿用；切换成功插入系统提示“已切换到 X，上下文保留”；生成中禁止切换 | 模型胶囊/输入框标签/上下文条同步更新；可来回切换；旧消息不重写；自有失败不自动切内置、不自动扣额度，只给“重试/切换到内置模型”；切内置前展示预估额度，用户确认后才发送 |
| FR-05 | P0 | 自有模型入口、服务商与表单校验 | 五个入口：OpenAI、Anthropic、DeepSeek、OpenAI 兼容、Ollama 本地；字段：显示名称、Base URL、API Key、模型名称；选服务商预填默认值；Ollama 不要求 Key；Key 默认隐藏可切换显示 | 表单草稿；编辑任一字段清除上次测试结果；未测试成功“保存并使用”不可用；Base URL 必须 http(s)；云端 Key 必填；模型名必填；错误定位字段；不支持权重上传 |
| FR-06 | P0 | 连接测试、保存与模型列表 | 测试发送最小请求，状态 idle → testing → success/error；成功显示延迟与模型可用信息；失败显示可行动原因（401、URL 不可达、模型不存在、超时）；仅 success 可保存；保存后写模型列表、设为当前、回对话页 | 新模型出现在模型中心与浮层，显示“已连接”；当前胶囊更新；测试中重复点击不重复请求；超时不算成功；保存失败保留草稿；同名提示但不阻止保存 |
| FR-07 | P0 | 使用自有模型：直连、不扣额度、数据去向 | 请求直连用户服务商或本机端点；平台不扣额度；上下文条显示“自有模型 · 直连 X · 不扣平台额度”或“本地模型 · 请求发往本机”；P0 自有仅保证文本 | 回复标注“由 X 生成 · 自有模型，不扣平台额度”；模型中心显示连接状态；额度进度不变；401/429/超时/模型不存在展示错误与重试；不自动回退内置、不自动扣费 |
| FR-08 | P0 | 密钥安全、删除与失败回退 | Key 仅本机安全存储，不进对话/日志/导出包；删除模型二次确认并删本机 Key；删除当前模型回退 YAI 极速并保留上下文、插入系统提示；失败只给重试/编辑配置/切换内置 | 删除后模型从列表与浮层消失；当前模型回退；取消删除无副作用；Key 失效可重编辑并测试；Ollama 无 Key 可测试保存；不提供查看已保存明文 Key 入口 |
| FR-09 | P0 | 智能体切换与独立会话 | P0 通用/研究/文档；写作标 P1 且不可用；每智能体独立会话；模型全局不随智能体切换；研究默认联网；文档默认带文件范围；通用可选联网；生成中禁止切换 | 顶部名称/欢迎语/推荐任务/占位/联网状态同步；各自历史不丢；不带入上一个智能体上下文；P1 点击只提示不切换；空会话显示欢迎与推荐；当前智能体蓝标唯一 |
| FR-10 | P0 | 研究助手：计划、检索、来源与报告 | 按“拆解问题 → 检索 ≥5 个来源 → 交叉核对 → 生成报告”执行；每个来源含标题、域名、关键信息、链接；正文带来源；生成可导出报告产物（MD/PDF）；可停止/重试 | 消息内展示步骤、来源列表、产物卡片；产物可预览与导出；消息底部显示模型与额度；来源不足/检索失败明确说明、不编造来源；停止保留部分；无来源不称“已核实” |
| FR-11 | P0 | 文档助手：文件范围、引用与拒答 | 文件范围 = 文档助手内已加载文件 + 当前会话附件；PDF/Word/TXT ≤20MB；回答必须附页码或段落引用；点击引用可查看原文片段；无依据明确拒答、不用常识补数 | 文件状态“索引中/可用/失败”；引用可定位；拒答标注“未找到依据，已拒答”；仍记录消耗；无文件引导添加；解析/索引失败可重试或换文件；超限/不支持格式提问前拦截；引用页码真实存在 |
| FR-12 | P0 | 额度与成本透明 | 单一单位“额度点”；内置扣、自有/本地不扣；任务前显示预估范围，完成后按实际扣；消息底部展示实扣；≤20% 提示；用完阻断 | 模型中心/上下文条/消息标签一致；不足提供“使用自有模型/升级 Pro”；预估不是承诺；失败不扣；停止按实际已消耗；不静默超额；换算 TBD |
| FR-13 | P0 | 数据与隐私：可见的数据去向 | 每次对话上下文条显示去向；内置→YAI 云、自有→服务商、本地→本机；Key 仅本机；默认不训练；支持导出对话/配置/产物；支持删除全部本地数据并二次确认；游客数据仅本机 | 用户随时看到去向；删除后本机数据与密钥清除；导出不含明文 Key；导出失败可重试；删除不可恢复需确认；云端同步失败不阻塞本地对话；隐私政策/保留时长 TBD |
| FR-14 | P0 | 分享与 Web 只读页 | 生成只读链接或图片；可勾选隐藏附件与敏感信息；Web 只读页可查看、不可编辑、不可继续对话；分享可撤销/删除 | 链接打开为只读页；图片保存到相册；撤销后失效；分享失败可重试；内容删除后链接失效；未登录访客可查看只读页；不生成可编辑权限 |
| FR-15 | P0 | 登录、游客与 Pro 订阅（支撑） | 游客可体验 1 次内置对话；保存历史、切自有模型、同步、购买需登录（TBD）；手机号/邮箱验证码（TBD）；Pro ¥39/月、年付 ¥299；应用内购买；BYOK 免费；权益见模型中心 | 登录后游客对话可合并到账号（TBD）；Pro 生效后额度与权益更新；取消/退款按商店规则；验证码失败可重试；支付取消不改计划；恢复购买可用；不做广告/多档会员；最终价格/额度 TBD |
| FR-16 | P0（v1.1） | 人设与自定义指令（全局） | 从“我的→个性化”或对话上下文条进入；角色 ≤40 字、回答风格单选（默认/简洁/专业/温和/创意）、自定义指令 ≤500 字；保存后作用于所有 P0 官方智能体；自建可关闭风格继承；不重写已有消息 | 下一轮生效；上下文条显示“人设：…”；消息底部显示人设标记；清空并选默认恢复默认；超长/保存失败不半保存；不能关闭引用/拒答/安全；研究/文档结构不变 |
| FR-17 | P0（v1.1） | 外观主题与字号 | 进入“个性化→外观”；明暗：跟随系统/浅色/深色；主题色：朱砂/松石/靛蓝/琥珀；字号：小/标准/大；点击即时生效、不重启、不丢会话、按设备记忆；启动页固定品牌深色封面 | 主界面/浮层/配置页/状态栏同步；系统模式随 OS 变化；主题色作用于强调/按钮/选中态，不改变错误/成功语义色；系统模式无媒体查询回退浅色；大字号核心按钮/输入框不截断；切换不触发重新登录或模型重置 |
| FR-18 | P0（v1.1） | 快捷指令 | 个性化页管理；输入框点“快捷指令”按钮选择模板；字段：标题 ≤20 字、内容 ≤500 字、适用智能体（全部/通用/研究/文档）；最多 20 条；首版预置 4 条可编辑示例；对话中只展示当前智能体可用+全部 | 点击模板插入输入框、不自动发送、可修改后发送；新增/编辑即时生效；删除需确认；空标题/空内容不保存；达到 20 条禁用新增；无可用模板显示空态与管理入口；标题可重复但提示 |

### 1.3 P1 功能清单（FR-19–FR-20 及 v1.0 P1 保留项）

| FR | 优先级 | 功能 | 关键交互 / 处理规则 | 结果 / 异常边界（摘要） |
|---|---|---|---|---|
| FR-19 | P1（v1.1） | 记忆与偏好 | 从“个性化→记忆与偏好”或对话上下文条“记忆 N 条”进入；默认提供开关、初始开启；首次进入有明显说明；列表内容 ≤200 字、类型（偏好/背景/约束）、来源（来自对话/手动添加/已编辑）、更新时间；可查看、添加、编辑、删除（确认）、清空全部（确认）；关闭后不新增、不注入新对话，已有记忆保留；重新开启恢复注入 | 开启时后续对话可注入相关记忆，助手消息显示“参考 N 条记忆”；关闭时不显示、不注入；完全可见、可编辑、可删除；不用于训练；不创建不可见隐性记忆；空内容不保存；上限与保留期待定（建议 100 条） |
| FR-20 | P1（v1.1） | 用户自建智能体 | 从智能体页“创建自定义智能体”或切换浮层创建；字段：名称 ≤20 字、头像 5 选 1、提示词 ≤500 字、绑定模型（当前可用内置/自有/本地）、沿用全局回答风格（默认开）；最多 10 个；本版不支持工具与知识库 | 创建后出现在“我的智能体”分组与切换浮层；选择时自动带入绑定模型；可编辑/删除（确认）；删除同时删除专属会话；名称为空/提示词为空不保存；超过 10 个禁用创建；绑定模型被删除时显示“模型不可用”并沿用当前模型、不阻断对话；不复制 Key |

**v1.0 P1 保留项（PRD v1.1 仍列为 P1，非本次 v1.1 个性化增量重点）**：桌面伴侣、独立知识空间、Projects、MCP/连接器、语音输入/TTS、Artifacts/Canvas + PPT/Word、自动模型路由、超额加油包、Web 订阅管理。当前实现均未做；本报告不把它们计入 v1.1 P0 缺口，但建议在排期时明确“v1.1 只做记忆+自建智能体两项 P1”。

### 1.4 个性化全局层的对象、作用范围与优先级

| 配置 | 作用范围 | 生效时间 | 存储/同步建议（PRD） |
|---|---|---|---|
| 人设与自定义指令 | 全局；作用于所有官方智能体；自建可关闭“沿用全局回答风格” | 保存后下一轮生效；不重写已有消息 | 账号级；未登录仅本机 |
| 回答风格 | 全局；自建可继承或关闭；任务型智能体结构优先级更高 | 保存后下一轮生效 | 账号级；未登录仅本机 |
| 明暗/主题色/字号 | 当前设备的主界面、浮层、配置页、状态栏；启动页保持品牌封面 | 点击即时生效 | 设备级；不强制跨端同步 |
| 快捷指令 | 账号级模板；按全部/通用/研究/文档过滤；自建默认只看到“全部” | 保存后即时出现在输入框快捷入口 | 账号级；未登录仅本机 |
| 记忆与偏好（P1） | 账号级；仅开关开启时注入后续对话 | 开关/编辑后下一轮生效 | 账号级；关闭开关不删已有记忆 |
| 自建智能体（P1） | 账号级；出现在智能体页与切换浮层；绑定模型随选择带入 | 创建后立即可选；提示词下一轮生效 | 账号级；模型绑定只存 ID，不复制密钥 |

**提示词优先级（从高到低，PRD 05 节与共享规则）**：  
`平台安全/合规规则` → `智能体任务契约（研究必须给来源、文档无依据要拒答）` → `自建智能体提示词（P1）` → `全局人设与自定义指令` → `全局回答风格` → `用户本轮输入`。  
人设可以改变“怎么说”，不能关闭“必须核实、必须引用、不能编造”。

**新对象字段（PRD 04/05 节）**：
- 个性化配置：`persona`（角色/风格/指令）+ `appearance`（明暗/主题色/字号）+ `templates`（快捷指令）。
- 快捷指令模板：标题、内容、适用范围（全部/通用/研究/文档）；最多 20 条；预置 4 条（总结、改简洁、研究给来源、总结文件）；点击插入不自动发送。
- 记忆条目（P1）：内容、类型（偏好/背景/约束）、来源、更新时间；可查看/编辑/删除；默认带开关、初始开启。
- 自建智能体（P1）：名称、头像、提示词、绑定模型、风格继承；无工具/知识库；绑定模型只存 ID，不复制 Key。

### 1.5 页面清单与 v1.1 对现有页面的影响

| 页面/浮层 | 核心任务 | 入口 | 优先级 | v1.1 变化（相对 v1.0） |
|---|---|---|---|---|
| 启动 / 模型选择 | 零配置开始；选内置/自有；进配置 | App 启动；重置演示 | P0 | 启动页右上“个性化”入口；信任区“设置人设”快捷入口；不做强制引导；首聊仍 ≤3 次点击 / ≤60 秒；启动页固定品牌深色封面 |
| 登录/注册 | 保存历史、切自有、同步、购买前登录 | 游客触发 | P0 支撑 | 无变化（原型不覆盖关键路径） |
| 对话 | 发送、流式、任务步骤、来源、产物、切换模型/智能体；人设/记忆提示；快捷指令 | 启动页；底部 Tab | P0 | 上下文条下新增人设/记忆入口；输入框左侧新增快捷指令入口；消息底部增加人设/记忆标记；模型/智能体胶囊、联网、附件、发送/停止、任务步骤与引用不变 |
| 智能体 | 查看/切换通用/研究/文档；了解 P1 写作；我的智能体（P1） | 底部 Tab；对话页智能体胶囊 | P0 | 新增“我的智能体”分组、创建入口、编辑/删除；官方智能体与写作 P1 不变；生成中禁止切换 |
| 模型 | 查看额度、内置模型、自有模型、添加/删除 | 底部 Tab；对话页模型胶囊 | P0 | 无新增入口；删除被自建智能体绑定的模型后，该智能体显示“模型不可用” |
| 配置自有模型 | 选服务商、填表、测试连接、保存并使用 | 启动页；模型页；模型浮层 | P0 | 无变化 |
| 我的 | 额度/计划、个性化入口、数据去向、导出/删除、重置演示 | 底部 Tab | P0 | 资料卡下新增“个性化”摘要卡（人设/主题/快捷指令）；数据与隐私、计划卡保留；导出/删除/重置演示/当前数据去向仍在“我的”；不拆多级 |
| 个性化（新） | P0 Hub：人设摘要、外观、快捷指令、P1 入口 | 启动页；我的；上下文条 | P0 | 新增页面；不新增底部 Tab |
| 人设与自定义指令（新） | 角色、回答风格、自定义指令 | 个性化页；对话上下文条 | P0 | 新增页面/子页 |
| 记忆与偏好（新，P1） | 开关、查看、添加、编辑、删除、清空全部 | 个性化页；对话上下文条 | P1 | 新增页面/子页；入口与关键页需可演示 |
| 创建/编辑智能体（新，P1） | 名称、头像、提示词、绑定模型、风格继承 | 智能体页；切换浮层 | P1 | 新增页面/子页；入口与关键页需可演示 |
| 快捷指令 / 模板编辑 / 记忆编辑（浮层） | 轻量编辑/选择/确认 | 对话、个性化页 | P0/P1 | 新增浮层；点击插入不自动发送；删除/清空确认 |
| Web 只读分享页 | 查看被分享的对话/报告，不可编辑 | 分享链接 | P0 | 无变化（P0 已定义；原型不覆盖关键路径） |
| 知识空间/项目、桌面伴侣、团队空间 | P1/P2 | — | P1/P2 | 不在 v1.1 验收范围 |

### 1.6 验收标准清单（AC-A01–AC-D06）

| 编号 | 验收项 | 通过标准（摘要） | 对应 FR |
|---|---|---|---|
| AC-A01 | 零配置首聊 | 新安装不配 Key；≤3 次点击、≤60 秒内收到第一条流式回复；可见且可停止 | FR-01/02/03 |
| AC-A02 | 内置两档与额度 | 启动/对话页可选极速/深度；消息底部显示模型与额度消耗；完成后模型中心进度同步减少；额度不足发送前阻断并给自有/升级入口 | FR-02/12 |
| AC-A03 | 停止、重试与历史 | 停止保留内容、标注“已停止生成”、不重复扣；重新生成不产生重复用户消息；退出重进历史仍在 | FR-03/04 |
| AC-A04 | 研究任务交付 | 展示步骤；来源 ≥5 且每个有标题/域名/关键信息；回答带来源；报告可预览/导出 MD/PDF；可停止/重试；无来源不称已核实 | FR-10 |
| AC-A05 | 文档问答与拒答 | 上传 ≤20MB PDF/Word 可索引；回答带页码/段落引用可定位；资料不存在时明确拒答、不编造引用；无文件引导添加 | FR-11 |
| AC-B01 | 配置入口与表单 | 启动页/模型中心 ≤4 步进配置；5 个服务商入口；选后预填 Base URL/模型名；四字段可编辑 | FR-05 |
| AC-B02 | 字段校验 | Base URL 非 http(s)、云端 Key 缺失/过短、模型名为空时字段级错误与修正方向；保存按钮不可用 | FR-05/06 |
| AC-B03 | 测试连接与保存 | 测试中 loading；成功显示延迟/模型可用；失败显示可行动原因；仅成功可保存；保存后出现在列表并设为当前 | FR-06 |
| AC-B04 | 自有模型使用与不扣额 | 自有模型回复；标注“自有模型，不扣平台额度”；平台额度不变；上下文条显示直连/本机 | FR-07 |
| AC-B05 | 同会话切换 | 自有 ↔ 内置来回切换，历史不丢、上下文保留；出现系统切换提示；旧消息保留原模型标注 | FR-04/07 |
| AC-B06 | 失败不自动回退 | 401/超时/模型错误显示错误与“重试/编辑配置/切换内置”；不自动切回内置、不自动扣额度；切内置前展示预估并要求确认 | FR-04/07/08 |
| AC-B07 | 密钥与删除 | Key 默认隐藏；对话/日志/导出包无明文 Key；删除二次确认；确认后模型与 Key 一起删除；当前模型回退 YAI 极速并保留上下文；取消不改状态 | FR-08/13 |
| AC-B08 | 本地 Ollama | 选 Ollama 默认本机兼容端点；不填 Key 也能测试成功并保存；发消息有回复；数据去向显示“本机” | FR-05/06/07 |
| AC-C01 | 智能体切换 | 通用/研究/文档可切；每智能体独立会话；模型全局；研究默认联网、通用可选、文档带文件范围；写作显示 P1 且不可切；生成中禁止切换 | FR-09 |
| AC-C02 | 数据与隐私 | 上下文条始终显示数据去向；支持导出对话/配置/产物（不含明文 Key）；支持删除全部本地数据并二次确认；默认不用于训练 | FR-13 |
| AC-C03 | 分享与只读页 | 可生成只读链接或图片；可隐藏附件/敏感信息；Web 打开不可编辑、不可继续对话；撤销后链接失效 | FR-14 |
| AC-C04 | 游客/登录/Pro | 游客可完成 1 次内置对话；保存历史/切自有/同步/购买触发登录；Pro 购买后权益生效、恢复购买可用、取消不改计划；BYOK 仍免费（支撑项，原型不覆盖登录/支付） | FR-15 |
| AC-D01 | 人设与自定义指令 | 可填角色/选风格/填指令并保存；下一轮生效；上下文条与消息底部出现人设标记；切换官方智能体后仍生效；研究/文档仍保留引用/拒答/结构；清空并选默认恢复 | FR-16 |
| AC-D02 | 外观主题与字号 | 切换跟随系统/浅色/深色、4 主题色、3 档字号：即时生效、不重启、不丢会话；刷新保持；系统模式随 OS 变化；启动页保持品牌封面；大字号核心按钮/输入框不截断 | FR-17 |
| AC-D03 | 快捷指令 | 可新增/编辑/删除（确认）、设适用范围；最多 20 条；对话只显示当前智能体可用+全部；点击插入不自动发送；空标题/空内容不保存并定位字段 | FR-18 |
| AC-D04 | 记忆与偏好（P1） | 默认提供且开启记忆开关；列表可查看；可添加/编辑/删除（确认）/清空全部（确认）；关闭后不新增、不注入且已有保留；开启时消息显示“参考 N 条记忆”；完全可见 | FR-19 |
| AC-D05 | 用户自建智能体（P1） | 可创建名称/头像/提示词/绑定模型/风格继承；出现在“我的智能体”与切换浮层；选择自动带入绑定模型；可编辑/删除（确认）；页面明确无工具/知识库；超 10 个禁用创建；绑定模型不可用提示并沿用当前模型 | FR-20 |
| AC-D06 | 对现有流程的影响 | 首启仍不强制个性化、默认 YAI 极速、3 次点击/60 秒内首聊；我的页出现个性化入口且数据/隐私保留；对话页增加人设/记忆入口与快捷指令按钮；智能体切换保留各自会话与生成中禁止切换；模型中心接入方式不变 | FR-01/09/16–20 |

**PRD 声明的硬门槛**：AC-B06“不自动扣费”、AC-B07“明文 Key 不出现”、AC-D04“关闭不删已有记忆”、AC-D05“无工具/知识库”为硬门槛，不通过不能上线。

---

## 2. 逐项对照：PRD v1.1 vs 当前实现（`60186e8`）

### 2.1 实现基线概览

| 层 | 现状 | 关键证据 |
|---|---|---|
| 移动端 `apps/mobile` | Expo/React Native；已有启动/登录/对话/智能体/模型/配置/我的/额度流水/我的分享 9 个页面 + 浮层；静态浅色主题；无任何个性化状态/页面 | `apps/mobile/App.tsx:26-31,51-55`；`apps/mobile/src/screens/*`；`apps/mobile/src/theme.ts:1-20` |
| 服务端 `apps/server` | Fastify + Postgres（pgvector）；已有认证、游客、额度、SSE 对话、研究/文档管线、分享、会话、订阅、上传/产物；无个性化表/接口/prompt 编排 | `apps/server/src/app.ts:213-233`；`apps/server/migrations/0001_init.sql`–`0005_pagination_indexes.sql` |
| 共享契约 `packages/shared` | 模型/供应商/BYOK/SSE/额度/智能体/分享/认证/文档/账号/订阅；`AgentId` 固定为 3 个枚举；无个性化契约 | `packages/shared/src/index.ts:1-8`；`packages/shared/src/models.ts:12-14`；`packages/shared/src/chat.ts:52-62` |
| Web `apps/web` | Next.js 只读分享页 `/s/[token]`；不可编辑、不可对话；已支持 `hideAttachments` 提示 | `apps/web/app/s/[token]/page.tsx:26-120` |
| 文档 | `README.md`、`docs/ADR-0001`、`docs/ADR-0002`、`docs/MOBILE-APP.md`、`docs/IMPLEMENTATION-BOUNDARIES.md` 均为 v1.0/Phase 2 口径；无 v1.1 FR/AC/页面 | `docs/MOBILE-APP.md:1-4`；`docs/IMPLEMENTATION-BOUNDARIES.md:3-4,267-289` |
| 测试 | `packages/shared` 25 个单测；`apps/mobile` 55 个单测；`apps/server` 104 个单测 + 10 个 Postgres 集成测试（文档记录与代码测试数一致）；无个性化测试 | `packages/shared/test/*`；`apps/mobile/test/*`；`apps/server/test/*` |

### 2.2 P0 功能需求逐项对照（FR-01–FR-18）

| FR | 需求摘要 | 状态 | 证据与说明 |
|---|---|---|---|
| FR-01 | 启动页/当前模型/开始对话/配置入口 | **已实现**（基线） | `apps/mobile/src/screens/LaunchScreen.tsx:60-105`：当前模型卡、来源/额度/数据去向、更换模型浮层、开始对话、配置自有模型、账号入口；`src/core/state.ts:67-84` 默认 `builtin-fast`；模型选择本机持久化（`localStore.ts:9-27`）。**v1.1 增量缺失**：右上“个性化”、信任区“设置人设”均无（见 2.4）。 |
| FR-02 | 内置两档/零配置/额度 | **已实现** | `packages/shared/src/models.ts:32-51`（极速 1–2 点/深度 6–12 点）；`apps/server/src/routes/catalog.ts:22`；`apps/server/src/routes/chat.ts:97-103` 额度校验；`apps/mobile/src/components/MessageItem.tsx:236-240` 展示“由 X 生成 · 消耗 N 额度”；`ModelsScreen.tsx:25-61` 额度卡。 |
| FR-03 | 对话内核：流式/停止/重试/历史/附件/联网 | **部分实现** | 流式/停止/重试/重新生成/历史/文件附件/联网开关均已有：`useAppController.ts:1060-1268`（内置发送）、`892-896`（停止）、`1270-1384`（BYOK）、`ChatScreen.tsx:282-344`（输入区）、`MessageItem.tsx:229-271`（停止/重试/复制/导出）。**缺口**：① 内置模型只支持 PDF/Word/TXT 文件，不支持图片输入：`packages/shared/src/documents.ts:9-20`、`apps/server/src/app.ts:95-102`、`ChatScreen.tsx:296-309`；② 通用助手“联网”开关虽在 UI 可切换并随请求发送 `webSearch`，但服务端 `runGeneral` 未使用该字段，实际无联网效果：`useAppController.ts:1133-1144`、`apps/server/src/modules/agents/agent-runtime.ts:148-159`；③ 文件仅对内置承诺，自有模型携带文件时走“切内置”确认（`useAppController.ts:1426-1430`），符合 PRD 的“提示切内置”边界，但图片输入本身缺失。 |
| FR-04 | 会话内模型切换与失败回退 | **已实现** | `src/core/state.ts:457-465` 切换插入系统提示“已切换到 X，上下文保留”；旧消息保留 `modelRef/modelName`（`types.ts:31-39`）；生成中禁止切换：`useAppController.ts:791-808,810-820`、`ModelsScreen.tsx:71,107`；自有失败不自动回退，错误动作 `retry/edit_config/switch_builtin`：`useAppController.ts:1015-1040,1374-1376`、`shared/src/byok.ts:203-219`；切内置确认弹窗展示预估：`useAppController.ts:1025-1039`。测试覆盖见 `apps/mobile/test/core.test.ts`。 |
| FR-05 | 自有模型入口/五服务商/表单校验 | **已实现** | `packages/shared/src/models.ts:75-131` 五个预设与默认值；`ConfigScreen.tsx:150-220` 服务商 chips、四字段、Key 隐藏/显示、Ollama 免 Key；`shared/src/byok.ts:92-143` 字段级校验（含 http(s)、云端 Key 必填且 ≥8、模型名必填、非本地 HTTPS）。 |
| FR-06 | 连接测试/保存/模型列表 | **已实现** | `ConfigScreen.tsx:47-124` 状态机：编辑清结果、测试中禁用、仅 success 可保存；`shared/src/byok.ts:242-420` 测试连接、延迟/错误映射/超时；`useAppController.ts:1572-1597` 保存写入元数据+Keychain/Keystore、设为当前、回对话页；`ModelsScreen.tsx:92-149` 列表与添加入口。 |
| FR-07 | 自有模型直连/不扣额度/数据去向 | **已实现** | `useAppController.ts:1270-1384` 设备端 `streamChatOnDevice` 直连；`shared/src/byok.ts:434-470` 仅走用户配置端点；`src/core/models.ts:89-110` 上下文条数据去向；`MessageItem.tsx:241-246` 标注“自有模型/本地模型，不扣平台额度”；`ModelsScreen.tsx:125`。 |
| FR-08 | 密钥安全/删除/失败回退 | **已实现**（真机 Keychain 待验收） | `src/security/keyStore.ts` 使用 `expo-secure-store`；`useAppController.ts:1599-1626` 删除二次确认、删 Key、当前模型回退并提示；`src/core/state.ts:747-766` 回退 `builtin-fast` 并插入系统提示；`src/core/export.ts:114-127` 导出仅元数据；`ConfigScreen.tsx:200-202` 不回显已保存明文 Key。 |
| FR-09 | 智能体切换与独立会话 | **已实现**（含 1 处默认值不一致） | `shared/src/chat.ts:205-236` 三个 P0 + 写作 P1；`AgentsScreen.tsx:17-84`；`AgentPickerSheet`（`sheets.tsx:100-132`）仅官方 3 个；每智能体独立 `sessions/currentSessionId`（`types.ts:68-76`）；模型全局；研究默认联网、文档带文件范围（`ChatScreen.tsx:85-87,310-319`）；生成中禁止切换（`useAppController.ts:810-820`）。**注意**：`shared/src/chat.ts:212` 通用 `webSearchDefault: false`，而移动端 `state.ts:81` 默认 `webSearch.general: true`；PRD/原型未明确通用默认值，需确认（见 Q-11）。 |
| FR-10 | 研究助手：计划/检索 ≥5 来源/引用/产物 | **已实现**（mock/本地替身验证；真实搜索与上游凭据待联调） | `apps/server/src/modules/agents/agent-runtime.ts:196-358`：plan → search → verify → write 步骤、≥5 来源校验、来源不足 `INSUFFICIENT_SOURCES`、引用校验、MD 产物；`apps/server/src/modules/research/*` 搜索/抓取/来源校验/注入清洗；`apps/server/src/modules/artifacts/*` MD/PDF 导出；`MessageItem.tsx:112-201` 步骤/来源/产物卡；`useAppController.ts` 产物导出与停止/重试。文档 `docs/IMPLEMENTATION-BOUNDARIES.md:200-203` 说明 mock 默认、真实凭据待环境。 |
| FR-11 | 文档助手：文件范围/引用/拒答 | **已实现**（mock embedding；真实 embedding/OCR 待后续） | `apps/server/src/routes/uploads.ts:24-44`（PDF/Word/TXT ≤20MB）；`apps/server/src/modules/documents/*` 解析/分块/检索/拒答；`agent-runtime.ts:360-539` 文件范围、步骤、真实页码/段落引用、`refused`；`ChatScreen.tsx:139-187,229-233` 文件状态/引导/重试；`sheets.tsx:435-548` 引用定位拉真实分块；`MessageItem.tsx:136-178,233-235` 引用与拒答标注。 |
| FR-12 | 额度与成本透明 | **已实现** | `shared/src/chat.ts:158-193` 额度方案与状态；`apps/server/src/modules/quota/quota.service.ts` 预估/确认/实扣/封顶/失败/停止；`routes/chat.ts:97-103,161-199`；`useAppController.ts:898-916,1222-1244` 402 确认/额度不足浮层；`ModelsScreen.tsx:25-61`、`MeScreen.tsx:66-101`、`MessageItem.tsx:236-240` 一致展示。 |
| FR-13 | 数据与隐私：去向/导出/删除 | **已实现**（本地范围；云端删除/导出范围待确认） | `src/core/models.ts:89-110`、`MeScreen.tsx:146-184` 数据去向与隐私承诺；`useAppController.ts:1628-1685` 导出 JSON（`core/export.ts:86-128` 白名单，无 Key）与删除全部本地数据（清 Key、登出、清 AsyncStorage）；`apps/server/src/app.ts:79-83` 日志脱敏；`docs/MOBILE-APP.md:65-68`。**边界**：删除仅清本机并登出，不删除服务端会话/消息/分享/订阅；导出仅本机状态（未拉取的云端历史不在包内）。PRD 只写“删除全部本地数据”，但“会话/产物归账号”“保留期与删除 SLA TBD”需产品确认（见 Q-09）。 |
| FR-14 | 分享与 Web 只读页 | **部分实现** | 已实现只读链接、整段/单条分享、`hideAttachments`（隐藏附件/文档引用）、公开只读 Web 页、撤销（410）、我的分享列表：`shared/src/share.ts:16-35`；`apps/server/src/routes/shares.ts:24-74`；`apps/server/src/modules/shares/share.service.ts`；`apps/web/app/s/[token]/page.tsx:26-120`；`sheets.tsx:381-432`；`useAppController.ts:604-696`；`SharesScreen.tsx`。**缺口**：① 图片分享未实现（`docs/MOBILE-APP.md:142-143` 明确“分享图片仍待补”）；PRD 写“只读链接或图片”，按“或”口径链接路径可满足，但需产品确认是否要求图片；② “隐藏敏感信息”仅覆盖附件与文档引用，未做其他敏感信息勾选/脱敏（`sheets.tsx:402-415`）。 |
| FR-15 | 登录/游客/Pro（支撑） | **部分实现** | 已实现验证码登录/刷新/登出、Bearer 鉴权、游客 1 次内置通用对话、订阅/IAP 服务端校验（mock/Apple verifyReceipt/Google subscriptionsv2）、恢复购买、Pro 权益与额度、额度流水：`shared/src/auth.ts`、`apps/server/src/routes/auth.ts`、`apps/server/src/modules/guest/guest.service.ts`、`apps/server/src/modules/subscriptions/*`、`apps/server/src/routes/subscriptions.ts`、`LoginScreen.tsx`、`useAppController.ts:1694-1742`。**缺口/限制**：① 短信/邮件发送通道当前为 noop，非生产返回 `devCode`（`docs/IMPLEMENTATION-BOUNDARIES.md:100,305`）；② 移动端未打包真实商店 SDK，`EXPO_PUBLIC_IAP_MODE=mock` 为模拟购买，`live` 显式报错（`apps/mobile/src/services/iapService.ts:52-107`；`docs/MOBILE-APP.md:133`）；③ 游客对话不落库、无“登录后合并到账号”（PRD 该项标 `[Assumption, TBD]`，见 Q-07）；④ 真实商店凭据/沙箱/退款通知未闭环。 |
| FR-16 | 人设与自定义指令（P0） | **缺失** | 全仓无 persona/角色/回答风格/自定义指令的状态、表、接口、页面或提示词注入；`Grep` 在 `apps`/`packages` 仅命中启动页英文标语 `YOUR PERSONAL AGENT`（`LaunchScreen.tsx:55`）。`AppState`（`src/core/types.ts:68-76`）无 persona 字段；`BuiltinChatRequestSchema`（`shared/src/chat.ts:52-62`）无 persona/风格字段；服务端 `GENERAL_SYSTEM_PROMPT` 为固定常量（`agent-runtime.ts:61-62`）。 |
| FR-17 | 外观主题与字号（P0） | **缺失** | `apps/mobile/src/theme.ts:1-20` 仅导出静态浅色 `colors`；所有屏幕/组件直接引用静态颜色与硬编码 `fontSize`（如 `ModelsScreen.tsx:165-241`、`ChatScreen.tsx:349-530`），无主题上下文、深色模式、4 主题色、3 档字号；`app.json:8` `"userInterfaceStyle": "light"` 锁死浅色；`App.tsx:49` 状态栏仅启动页 light、其余 dark；`docs/MOBILE-APP.md:145` 明确“未做完整动效、深色模式与逐控件无障碍标签”。 |
| FR-18 | 快捷指令（P0） | **缺失** | 全仓无快捷指令模板状态/接口/页面/浮层；`ChatScreen.tsx:22-34` 的 `PROMPTS` 是每个智能体 3 条硬编码推荐任务，不可编辑、不可管理、不按“全部/通用/研究/文档”过滤、不插入输入框；输入区（`ChatScreen.tsx:282-344`）只有文件/联网/模型/发送按钮，无“快捷指令”入口；无预置 4 条模板与 20 条上限逻辑。 |

### 2.3 P1 功能需求逐项对照（FR-19–FR-20）

| FR | 需求摘要 | 状态 | 证据与说明 |
|---|---|---|---|
| FR-19 | 记忆与偏好（P1） | **缺失** | 全仓无 memory/memoryItem 状态、表、接口、页面、开关或注入逻辑；`AppState` 无 memories；`migrations/0001`–`0005` 无记忆表；`routes/catalog.ts`/`app.ts` 无记忆接口；`agent-runtime.ts` 无记忆注入；`MessageItem.tsx:229-247` 无“参考 N 条记忆”标记；`ChatScreen.tsx` 上下文条无“记忆 N 条”入口。 |
| FR-20 | 用户自建智能体（P1） | **缺失** | 全仓无 customAgent 状态/表/接口/页面；`AgentId` 固定为 `general/research/document` 枚举（`shared/src/models.ts:12-14`），`AgentIdSchema` 用于对话请求（`shared/src/chat.ts:54`）、会话创建/列表（`shared/src/account.ts:55,66,86`）、服务端会话服务与仓储（`conversation.service.ts:3,32,114,148,166`、`db/repositories/types.ts:102,111,130`）、移动端状态/同步/导出（`types.ts:68-76`、`sync.ts:258-263`、`export.ts:92-93`）；`AgentsScreen.tsx:17-84` 只有官方 3 个 + 写作 P1，无“我的智能体”分组/创建/编辑/删除；`AgentPickerSheet`（`sheets.tsx:100-132`）只有官方 3 个；`ModelsScreen.tsx`/`deleteCustomModel` 无“绑定模型不可用”概念。 |

### 2.4 v1.1 个性化子项拆解（逐项对照）

| 子项 | 状态 | 证据 / 缺口说明 |
|---|---|---|
| 启动页右上“个性化”入口 | **缺失** | `LaunchScreen.tsx:44-52` 顶部仅 wordmark + `Badge label="MVP · 01"`，无个性化入口；无 `PersonalizationScreen` 路由。 |
| 启动页信任区“设置人设”快捷入口 | **缺失** | `LaunchScreen.tsx:99-105` 信任区仅“密钥只在本机 / BYOK 永久免费 / 默认不用于训练”三项，无“设置人设”。 |
| 我的页资料卡下“个性化”摘要卡 | **缺失** | `MeScreen.tsx:40-64` 资料卡、`66-101` 计划卡、`103-144` 账号数据、`146-176` 数据与隐私；无个性化卡/摘要；`MeScreen.tsx:187` 仍显示 `YAI-Agent MVP v1.0`。 |
| 个性化 Hub 页面（人设摘要/外观/快捷指令/P1 入口） | **缺失** | `App.tsx:26-31` 底部 Tab 固定 4 个（符合“不新增 Tab”），但无 Hub 屏幕；`ScreenName`（`useAppController.ts:95`）仅 `launch/chat/agents/models/me`；`AccountPage` 仅 `ledger/shares`（`useAppController.ts:96`）；无 P1 入口。 |
| 人设与自定义指令页面/表单 | **缺失** | 无角色输入（≤40）、5 档回答风格单选、自定义指令（≤500）、示例/恢复默认/保存、字数/字段错误、草稿保留；无上下文条“人设：…”；无消息底部人设标记。 |
| 人设提示词编排/优先级 | **缺失** | 服务端仅固定 `GENERAL_SYSTEM_PROMPT`（`agent-runtime.ts:61-62`）；研究/文档各自构建 system prompt（`modules/research/research.service.ts`、`modules/documents/document-answer.ts`），无统一 `prompt assembly`；无“安全 → 任务契约 → 自建提示词 → 人设/指令 → 风格 → 用户输入”顺序；BYOK 设备端 `buildByokHistory` 只构造 user/assistant 消息（`src/core/history.ts:6-21`），`streamByokChat` 虽支持 `system` 消息（`shared/src/byok.ts:346-367,452-470`），但当前没有传任何 system prompt，因此人设对自有/本地模型也无从生效。 |
| 外观：明暗（跟随系统/浅色/深色） | **缺失** | `theme.ts` 仅浅色常量；`app.json:8` `userInterfaceStyle: "light"`；`App.tsx:49` 状态栏固定；无 `useColorScheme`/主题 Provider。 |
| 外观：4 主题色（朱砂/松石/靛蓝/琥珀，默认朱砂） | **缺失** | `theme.ts:8` 当前主色 `#1f6f5c`（偏松石/绿），非朱砂；无 accent 枚举/切换；主题色未与错误/成功语义色分离（`theme.ts:15-16` 有 danger，但 success 复用了 primary/primarySoft，如 `ConfigScreen.tsx:342`、`ModelsScreen.tsx:184`）。 |
| 外观：3 档字号（小/标准/大） | **缺失** | 所有 `StyleSheet` 硬编码 `fontSize`（如 `ChatScreen.tsx:451-529`、`MessageItem.tsx:279-419`），无字号档位/缩放；无大字号不截断验证。 |
| 外观：即时生效/按设备记忆/启动页固定封面 | **缺失** | 无外观持久化；`localStore.ts:9-27` 只持久化 `AppState`，无 appearance；启动页 `LaunchScreen.tsx:43` 使用 `Screen dark` 品牌深色封面（这一点已具备），但外观系统整体未建。 |
| 快捷指令：预置 4 条可编辑示例 | **缺失** | 无模板数据；原型 `mock.js:301-326` 给出 4 条示例（总结成 3 条 / 改得更简洁 / 研究并给来源 / 总结文件）可作实现参考。 |
| 快捷指令：管理（新建/编辑/删除确认/20 条上限/标题重复提示/空态） | **缺失** | 无页面、无 CRUD、无上限/校验/确认/空态。 |
| 快捷指令：对话内入口与插入 | **缺失** | `ChatScreen.tsx:282-344` 输入区无“快捷指令”按钮；无按当前智能体过滤（全部/通用/研究/文档）；无“插入输入框不自动发送”逻辑。 |
| 快捷指令：账号级同步/未登录仅本机 | **缺失** | 无表/接口/同步；`sync.ts` 仅会话/消息合并（`useAppController.ts:383-453`）。 |
| 对话页上下文条人设/记忆入口 | **缺失** | `ChatScreen.tsx:110-128` 上下文条只有数据去向/预估/额度/游客提示与任务切换警告；无“人设：…”“记忆 N 条”入口。 |
| 消息底部人设/记忆标记 | **缺失** | `ChatMessageItem`（`types.ts:31-53`）无 persona/memory 字段；`SessionMessage`（`shared/src/account.ts:92-105`）无；DB `messages`（`migrations/0001_init.sql:35-48`）无；SSE `Usage`（`shared/src/chat.ts:100-110`）无；`MessageItem.tsx:229-247` 无标记。 |
| 记忆：开关/默认开启/说明 | **缺失** | 无 memory 状态/接口/页面；无“默认开启 + 首次说明”实现。 |
| 记忆：列表/添加/编辑/删除/清空/字数/类型/来源 | **缺失** | 无表/接口/页面/校验；无 200 字、偏好/背景/约束、来源（来自对话/手动/已编辑）。 |
| 记忆：注入与“参考 N 条记忆” | **缺失** | `agent-runtime.ts` 无记忆检索/注入；消息无标记；无开关关闭不注入逻辑。 |
| 记忆：账号级同步/不用于训练/可见 | **缺失** | 无同步接口/表；隐私承诺有“默认不用于训练”（`MeScreen.tsx:183`），但记忆功能本身不存在。 |
| 自建智能体：创建/编辑/删除/上限 10 | **缺失** | 无页面/表单/接口/表；无名称 ≤20、头像 5 选 1、提示词 ≤500、绑定模型、风格继承、10 个上限。 |
| 自建智能体：我的智能体分组/切换浮层/创建入口 | **缺失** | `AgentsScreen.tsx:17-84`、`AgentPickerSheet`（`sheets.tsx:100-132`）均只有官方 3 个；无分组/入口。 |
| 自建智能体：选择带入绑定模型/不可用回退当前模型 | **缺失** | 无绑定模型解析；`useAppController.ts:791-820` 的 `selectModel`/`selectAgent` 无绑定带入；`state.ts:747-766` 删除模型只处理当前模型回退，不感知自建智能体。 |
| 自建智能体：风格继承/提示词优先级/无工具知识库 | **缺失** | 无 prompt assembly；无“工具/知识库”能力位关闭；`AgentDefinition`（`shared/src/chat.ts:195-203`）只有官方定义。 |
| 自建智能体：删除同时删除专属会话/不复制 Key | **缺失** | 无自定义智能体会话模型；`sessions.agent_id` 是 text（`migrations/0001_init.sql:25`）但 API 枚举限制；无级联删除；无 Key 复制逻辑（本身不存在）。 |
| P1 入口/关键页可演示与 feature flag | **缺失** | 无 feature flag（`env.ts`/`.env.example` 无相关变量）；无 P1 页面/入口；原型中的“P1 · 逐步开放”未实现。 |

### 2.5 验收标准逐条对照（AC-A01–AC-D06）

| AC | 状态 | 证据 / 差距 |
|---|---|---|
| AC-A01 零配置首聊 | **已实现**（真机待验收） | 默认 `builtin-fast`（`state.ts:76`）、启动页“开始对话”（`LaunchScreen.tsx:87`）、游客/登录均可发送（`useAppController.ts:965-975`）、SSE 流式与停止（`routes/chat.ts:117-228`、`useAppController.ts:1147-1201`）；`docs/IMPLEMENTATION-BOUNDARIES.md:273` 记录已实现。 |
| AC-A02 内置两档与额度 | **已实现** | `BUILTIN_MODELS`、`ModelsScreen.tsx`、`MessageItem.tsx:236-240`、`QuotaService`/`routes/chat.ts:97-103,161-199`、额度不足浮层 `QuotaSheet`（`sheets.tsx:231-271`）；测试覆盖。 |
| AC-A03 停止、重试与历史 | **已实现** | 停止保留/标注（`MessageItem.tsx:230-232`、`useAppController.ts:1181-1187`）；重新生成复用用户消息（`state.ts:683-715`、`useAppController.ts:1089-1097`）；本机持久化+云端分页拉取合并（`localStore.ts`、`useAppController.ts:383-495`、`core/sync.ts`）。 |
| AC-A04 研究任务交付 | **已实现**（mock/本地替身；真实凭据待联调） | `agent-runtime.ts:196-358`、`modules/research/*`、`modules/artifacts/*`、`MessageItem.tsx:112-201`、`useAppController.ts` 导出；`docs/IMPLEMENTATION-BOUNDARIES.md:276`。 |
| AC-A05 文档问答与拒答 | **已实现**（mock embedding；真实 embedding/OCR 待后续） | `routes/uploads.ts`、`modules/documents/*`、`agent-runtime.ts:360-539`、`ChatScreen.tsx`、`sheets.tsx:435-548`；`docs/IMPLEMENTATION-BOUNDARIES.md:277`。 |
| AC-B01 配置入口与表单 | **已实现**（真机待验收） | `LaunchScreen.tsx:88`、`ModelsScreen.tsx:140`、`ModelPickerSheet`（`sheets.tsx:84-92`）→ `ConfigScreen`；5 个预设（`shared/src/models.ts:75-131`）；四字段与预填（`ConfigScreen.tsx:31-67,150-220`）。 |
| AC-B02 字段校验 | **已实现** | `shared/src/byok.ts:92-143`；`ConfigScreen.tsx:82-91,159-214` 字段级错误展示与保存禁用（`canSave` 124）。 |
| AC-B03 测试连接与保存 | **已实现**（真机 Keychain 待验收） | `ConfigScreen.tsx:73-124`、`shared/src/byok.ts:242-420`、`useAppController.ts:1572-1597`；测试中禁用重复点击（`if (testing) return`）。 |
| AC-B04 自有模型使用与不扣额 | **已实现**（真机直连待验收） | `useAppController.ts:1270-1384`、`shared/src/byok.ts:434-470`、`models.ts:89-110`、`MessageItem.tsx:241-246`。 |
| AC-B05 同会话切换 | **已实现** | `state.ts:457-465`、`useAppController.ts:791-808`、`types.ts:31-39`、`core.test.ts` 覆盖。 |
| AC-B06 失败不自动回退 | **已实现**（真机网络失败待验收） | `useAppController.ts:1015-1040,1374-1376`、`shared/src/byok.ts:203-219`；切内置确认展示预估（`1025-1039`）；不自动发送/扣费。 |
| AC-B07 密钥与删除 | **已实现**（真机 Keychain 待验收） | `keyStore.ts`、`useAppController.ts:1599-1626`、`state.ts:747-766`、`export.ts:114-127`、`shared/src/share.ts:16-22` strict 白名单；`ConfigScreen.tsx:200-202`。 |
| AC-B08 本地 Ollama | **部分实现** | 预设/免 Key 校验/测试/数据去向/保存删除已有：`shared/src/models.ts:121-130`、`byok.ts:124-133`、`models.ts:97-99`；`docs/IMPLEMENTATION-BOUNDARIES.md:285` 记录真机局域网连通性与 Android 明文配置待验证（`docs/MOBILE-APP.md:132`）。 |
| AC-C01 智能体切换 | **部分实现** | 三 P0 可切、独立会话、模型全局、研究默认联网、文档文件范围、写作 P1 禁用、生成中禁止切换均已实现（`AgentsScreen.tsx`、`ChatScreen.tsx`、`useAppController.ts:810-820`）；但“通用可选联网”目前只是 UI 开关 + 请求字段，服务端 `runGeneral` 忽略 `webSearch`（`agent-runtime.ts:148-159`），实际联网不可用；且 `shared/src/chat.ts:212` 默认 false 与 `state.ts:81` 默认 true 不一致。 |
| AC-C02 数据与隐私 | **已实现**（本地范围） | `models.ts:89-110`、`MeScreen.tsx:146-184`、`useAppController.ts:1628-1685`、`export.ts:86-128`；云端数据删除/导出未覆盖（见 FR-13 与 Q-09）。 |
| AC-C03 分享与只读页 | **部分实现** | 只读链接、单条/整段分享、`hideAttachments`、Web 只读页、撤销 410、我的分享均实现（`shared/src/share.ts`、`routes/shares.ts`、`shares/share.service.ts`、`apps/web/app/s/[token]/page.tsx`、`sheets.tsx:381-432`、`SharesScreen.tsx`）；图片分享未实现（`docs/MOBILE-APP.md:142-143`）；“敏感信息”隐藏范围仅附件/文档引用。PRD 写“只读链接或图片”，按“或”链接路径可通过，但需产品确认图片与敏感信息口径（Q-12）。 |
| AC-C04 游客/登录/Pro | **部分实现** | 验证码登录/游客 1 次/模拟 IAP/恢复购买/Pro 权益/额度更新/流水已实现（`routes/auth.ts`、`guest.service.ts`、`modules/subscriptions/*`、`iapService.ts`、`useAppController.ts:1694-1742`）；但真实商店 SDK/凭据未接入（`iapService.ts:97-107`）、短信/邮件供应商为 noop（`docs/IMPLEMENTATION-BOUNDARIES.md:100,305`）、游客对话不落库/无合并（Q-07）。 |
| AC-D01 人设与自定义指令 | **缺失** | 无 persona 状态/表/接口/页面/标记/提示词注入（见 2.4）。 |
| AC-D02 外观主题与字号 | **缺失** | 无主题系统/深色/4 主题色/3 档字号；`app.json:8` 锁浅色；`theme.ts` 静态；`docs/MOBILE-APP.md:145` 承认未做深色模式。 |
| AC-D03 快捷指令 | **缺失** | 无模板 CRUD/过滤/插入/上限/预置/空态；`ChatScreen.tsx:22-34` 硬编码推荐任务不能替代。 |
| AC-D04 记忆与偏好（P1） | **缺失** | 无开关/列表/CRUD/清空/注入/标记/同步；无表/接口/页面。 |
| AC-D05 用户自建智能体（P1） | **缺失** | 无创建/编辑/删除/分组/绑定模型/回退/级联/能力位关闭；`AgentId` 枚举阻塞。 |
| AC-D06 对现有流程的影响 | **部分实现（不通过）** | “不强制个性化、默认 YAI 极速、3 次点击/60 秒首聊、模型中心接入方式不变、生成中禁止切换”仍成立（`LaunchScreen.tsx`、`state.ts`、`AgentsScreen.tsx`、`useAppController.ts:810-820`）；但“我的页个性化入口”“对话页人设/记忆入口与快捷指令按钮”全部缺失，故 AC-D06 不通过。 |

### 2.6 页面、入口与交互逐项对照

| 页面/入口 | PRD v1.1 要求 | 当前实现 | 状态 |
|---|---|---|---|
| 启动页 | 当前模型卡/开始对话/配置；右上“个性化”；信任区“设置人设”；固定品牌深色封面；不强制引导 | 模型卡/开始/配置/账号/信任三项/深色封面已有；无个性化/设置人设；徽标 `MVP · 01` | **部分实现** |
| 我的页 | 资料卡、个性化摘要卡、计划卡、数据去向/导出/删除/重置演示、关于 | 资料卡/计划卡/账号数据/数据与隐私/关于；无个性化卡、无重置演示；版本文案 `MVP v1.0` | **部分实现** |
| 对话页 | 智能体/模型胶囊、会话、上下文条、人设/记忆入口、消息流、任务步骤/来源/产物、输入区、快捷指令按钮、消息人设/记忆标记 | 智能体/模型胶囊、会话、上下文条（仅去向/预估/额度）、消息/步骤/来源/产物、文件/联网/模型/发送、分享/导出/重试；无快捷指令按钮、无人设/记忆入口、无消息标记；无图片输入；通用联网开关无后端效果 | **部分实现** |
| 智能体页 | 官方三智能体 + 写作 P1 + “我的智能体”分组/创建/编辑/删除 | 官方三 + 写作 P1；无我的智能体/创建/编辑/删除 | **部分实现** |
| 模型页 | 额度卡、内置两档、自有列表、添加/删除、BYOK 说明；删除被绑定模型后自建智能体显示“模型不可用” | 上述基线均有；无自建智能体绑定感知 | **已实现（基线）；v1.1 增量缺失** |
| 配置自有模型 | 五入口、四字段、测试、保存、删除、Key 安全 | 已实现（`ConfigScreen.tsx`） | **已实现** |
| 个性化 Hub | 人设摘要、外观、快捷指令、P1 入口；不新增底部 Tab | 无 | **缺失** |
| 人设与自定义指令 | 角色/风格/指令/示例/恢复默认/保存/校验/草稿 | 无 | **缺失** |
| 记忆与偏好（P1） | 开关/说明/列表/添加/编辑/删除/清空/确认/空态 | 无 | **缺失** |
| 创建/编辑智能体（P1） | 名称/头像/提示词/绑定模型/风格继承/保存/删除/上限/无工具知识库说明 | 无 | **缺失** |
| 快捷指令/模板编辑/记忆编辑浮层 | 底部浮层复用；点击插入不自动发送；确认对话框 | 无快捷指令/记忆浮层；已有通用 `Sheet`/`ConfirmDialog` 可复用（`components/ui.tsx`） | **缺失** |
| 登录/注册 | 手机号/邮箱验证码；支撑页；游客说明 | 已实现（`LoginScreen.tsx`）；生产短信/邮件通道未接 | **部分实现** |
| Web 只读分享页 | 只读消息/来源/产物下载/失效提示；不可编辑/不可对话 | 已实现（`apps/web/app/s/[token]/page.tsx`）；图片分享未做 | **部分实现** |
| 额度流水/我的分享 | PRD 未单列页面，但实现提供；作为账号支撑 | 已实现（`LedgerScreen.tsx`、`SharesScreen.tsx`） | **已实现（超出 PRD 页面清单）** |

### 2.7 架构、数据模型与非功能对照

| 架构项 | PRD v1.1 要求 | 当前实现 | 状态 |
|---|---|---|---|
| 数据模型 | 新增用户级 Persona / Appearance / PromptTemplate / MemoryItem / CustomAgent；自建智能体引用模型 ID；记忆与模板按用户隔离；P1 用 feature flag 隔离 | 迁移仅 `0001_init.sql`–`0005_pagination_indexes.sql`；`users/sessions/messages/artifacts/attachments/document_chunks/quota_accounts/quota_ledger/shares/subscriptions/guest_sessions/auth_codes/auth_sessions`；无个性化表；`messages` 无 persona/memory 标记列；`sessions.agent_id` 是 text 但 API/类型固定 3 枚举 | **缺失** |
| 提示词编排 | 统一 prompt assembly：安全 → 智能体任务契约 → 自建提示词 → 全局人设/指令 → 风格 → 用户输入；新增 prompt 版本与回归评测集；人设不能弱化引用/拒答/安全 | `agent-runtime.ts:61-62` 固定 `GENERAL_SYSTEM_PROMPT`；研究/文档各自 system prompt（`modules/research/research.service.ts`、`modules/documents/document-answer.ts`）；无统一编排/版本/评测；BYOK 设备端无 system prompt（`core/history.ts:6-21`、`shared/src/byok.ts:434-470`） | **缺失** |
| 接口层 | 个性化读取/保存、快捷指令 CRUD、记忆 CRUD（P1）、自建智能体 CRUD（P1）；外观可设备本地；P1 带灰度开关；账号同步冲突处理 | `apps/server/src/app.ts:213-233` 注册 health/auth/catalog/chat/shares/uploads/documents/artifacts/sessions/subscriptions；`routes/catalog.ts:22-63` 仅模型/智能体/额度/流水；无 `/api/v1/config`、personalization/quick-commands/memories/custom-agents 路由；无 feature flag | **缺失** |
| 主题系统 | 语义 token；light/dark/system；4 accent；3 档字号；状态栏/浮层/配置页统一；启动页品牌封面；视觉回归 | `apps/mobile/src/theme.ts:1-20` 静态浅色；各屏幕大量硬编码 hex（如 `ModelsScreen.tsx:184` `#f7fbf9`、`ChatScreen.tsx:289` `#9a9a94`、`LoginScreen.tsx:217` `#f2dfbf` 等）与 `fontSize`；`app.json:8` light；无 ThemeProvider；`docs/MOBILE-APP.md:145` 承认未做深色模式 | **缺失** |
| 智能体系统 | 注册表从官方内置扩展为官方+用户自建；选择自建解析绑定模型；模型删除标记不可用并回退；能力位显式关闭 tools/knowledge | `AGENT_IDS` 固定 3 个（`shared/src/models.ts:12-14`）；`AgentIdSchema` 贯穿对话/会话/账号/服务端/移动端；`getAgent` 只查官方（`shared/src/chat.ts:238-242`）；无自建注册表/能力位 | **部分实现（官方 3 个已实现；扩展缺失）** |
| 记忆（P1） | 存储、注入、开关、编辑/删除、清空、账号同步、不训练、记录来源 | 无任何实现 | **缺失** |
| 账号同步 | 人设/快捷指令/记忆/自建智能体账号级；外观设备级；Key 不同步；冲突 updatedAt/最后写入/提示 | 仅会话/消息云同步（拉取+内置对话写入）：`useAppController.ts:383-495`、`routes/sessions.ts`、`conversation.service.ts`；无个性化同步；`sync.ts` 只合并会话/消息；本地会话改名/删除/清空与 BYOK 消息不回传（`docs/MOBILE-APP.md:139`） | **缺失（个性化）；会话同步部分实现** |
| Feature flag | P1 接口与入口用 feature flag 灰度；关闭时 v1.1 P0 完整可用 | `apps/server/src/env.ts`、`.env.example`、移动端配置均无 feature flag 机制 | **缺失** |
| 消息元数据 | 新消息底部展示“人设：…”“参考 N 条记忆”；已有消息不改写 | `ChatMessageItem`（`types.ts:31-53`）、`SessionMessage`（`shared/src/account.ts:92-105`）、`messages` 表（`0001_init.sql:35-48`）、SSE `Usage`（`shared/src/chat.ts:100-110`）均无字段；`MessageItem.tsx:229-247` 无标记 | **缺失** |
| 兼容/迁移 | v1.0 本地状态/账号数据无需迁移；新字段默认值补齐（人设空、主题跟随系统、快捷指令预置、记忆开启、自建为空） | `normalizeState` 只归一化现有 `AppState`（`state.ts:287-375`）；无新字段默认值/迁移；`localStore.ts` 仅 `yai.mobile.state.v1` | **缺失（待实现时补）** |
| 安全/合规 | 人设不覆盖引用/拒答/安全；记忆完全可见/可删/不训练；自建不复制 Key | 基线密钥/引用/拒答/安全已实现；个性化相关约束因功能缺失尚未落地；现有 `GENERAL_SYSTEM_PROMPT` 无安全层编排 | **部分实现（基线安全已具备；个性化安全层缺失）** |

### 2.8 文档对照（`docs/MOBILE-APP.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`、`README.md`）

> 说明：本表对比的是 **`60186e8` 分支自带文档**（仍为 v1.0/Phase 2 口径）；团队共享基线 `9c09567` 已把 `README`、`ADR-0001`、`IMPLEMENTATION-BOUNDARIES` 更新到 v1.1 并新增 `ADR-0002-personalization-v1.1.md`，但尚未合并进 `60186e8`；合并落地要求见第 3.6 节。

| 文档 | 文档口径/声明 | 与代码/PRD 的关系 | 问题 |
|---|---|---|---|
| `docs/MOBILE-APP.md` | 范围写“完整 6 页面 + 登录页 + 账号子页 + 浮层”，页面表列 9 个页面；明确“未做完整动效、深色模式与逐控件无障碍标签”（145）；遗留写“分享图片待补”（142-143）；记录移动端 55 单测、typecheck、Metro 打包 | 与 `60186e8` 代码一致（除“完整 6 页面”表述略旧）；但**完全未覆盖 v1.1 个性化**；其“未做深色模式”直接承认 FR-17 缺失 | 需新增 v1.1 页面/入口/主题/记忆/自建智能体章节；更新页面清单与遗留；删除“未做深色模式”或标注为 v1.0 状态 |
| `docs/IMPLEMENTATION-BOUNDARIES.md` | 标题与范围基于 v1.0；第 5 节为“17 条验收标准 → 模块/状态”（267-289）；第 6 节待定项只有 Q1–Q6 + 研究/文档/PDF/embedding/认证 IAP 等（291-305）；第 3 节写通用助手支持“图片 / 文件（≤20MB，PDF/Word/TXT）”（242） | 17 条 AC 与 v1.0 一致；但 PRD v1.1 是 23 条（新增 AC-D01–D06），`60186e8` 文档缺 6 条；242 行“图片”支持与代码不符（代码仅 PDF/Word/TXT，无图片）；C03 标“已实现”但括号注明图片待做；C04 标“已实现”但真实商店/短信待接；缺 v1.1 数据模型/接口/feature flag/Q7–Q8。**共享基线 `9c09567` 已升级为 v1.1/23 条 AC，但尚未合并进 `60186e8`** | 按第 3.6 节把基线 v1.1 版 `IMPLEMENTATION-BOUNDARIES` 合并进 `60186e8`（保留 Phase 2 事实），补 23 条 AC、FR-16–20、个性化接口/表/编排/主题/agent 注册表/feature flag、Q7–Q8；修正“图片”表述；将 C03/C04 标为部分实现或注明验证边界 |
| `README.md` | 当前状态写“架构与可运行脚手架（2026-12-24）；Phase 2 已落地…”（10）；验证段写“含移动端 51 个单测”（48）；migrations 列表只写 `0001`–`0004`（96）；需求材料写 PRD v1.0（151） | 代码实际移动端 55 单测（`docs/MOBILE-APP.md:114` 与测试文件一致）；实际有 `0005_pagination_indexes.sql`；需求材料已到 v1.1 | 文档漂移：51→55、补 `0005`、PRD v1.0→v1.1、状态加 v1.1 个性化未实现说明 |
| `docs/ADR-0001-architecture.md` | `60186e8` 版状态“已接受（2026-12-24）”，依据 PRD v1.0、17 条 AC（5-6）；主题/个性化/agent 注册表均未涉及 | 与 v1.0 架构一致；**共享基线 `9c09567` 已新增 `ADR-0002-personalization-v1.1.md` 并修订 ADR-0001 §8**；`60186e8` 分支尚未包含这些 v1.1 ADR | 按第 3.6 节把基线 `ADR-0002-personalization-v1.1.md` 与 ADR-0001 修订合并进 `60186e8`；不另建 ADR-0003 |
| 测试/验证记录 | `docs/IMPLEMENTATION-BOUNDARIES.md:328-343` 记录 shared 25 / mobile 55 / server 104 + 10 PG；与代码测试计数一致（104 = 10+14+8+9+12+6+7+10+6+6+12+4；PG 10） | 一致；但全部是 v1.0/Phase 2 测试，无 v1.1 个性化测试 | 新增 v1.1 测试与 AC-D 验收记录；注意文档中“真机未验收/真实凭据未联调”仍成立 |

---

## 3. 共享基线 v1.1 架构（`9c09567`）与当前分支 `60186e8` 的落地对照

> 基线文档：`/home/trae/yai-agent/scaffold/YAI-Agent/docs/ADR-0002-personalization-v1.1.md`（已接受，2026-12-25，待产品/全栈评审细节）、`docs/ADR-0001-architecture.md`（含 v1.1 修订摘要）、`docs/IMPLEMENTATION-BOUNDARIES.md`（含 v1.1 接口/红线/23 条 AC/DoD）、`README.md`；共享基线 commit `9c09567`（`main`，领先 `origin/main` 1，未推送）。  
> **关键前提**：这组文档以 `e77799c`（v1.0 脚手架）为代码基线编写，而 `60186e8` 已包含全部 Phase 2 集成（Postgres 持久化、验证码认证、游客、IAP、研究/文档真实管线、移动端 9 页面等）。因此落地原则是 **“契约按基线、实现接 60186e8、技术栈不变”**：复用现有 TypeScript + pnpm monorepo + Expo/React Native + Fastify + Zod + PostgreSQL/pgvector + Next.js，不另起框架、不重建已有能力。

### 3.1 基线假设与 `60186e8` 现状的口径差异

| 维度 | 共享基线文档的假设（`e77799c`） | `60186e8` 现状 | 落地处理 |
|---|---|---|---|
| 身份/鉴权 | `x-user-id` 占位，认证待实现（`IMPLEMENTATION-BOUNDARIES.md:58,74-85`） | 已实现验证码登录、Bearer access/refresh、`requireAuth`、游客令牌（`routes/auth.ts`、`lib/user.ts`、`modules/auth/*`） | 个性化账号接口直接复用 `AuthService`/`requireAuth`；不重做认证；游客 P0 只走本机，P1 要求登录 |
| 数据层 | 脚手架内存实现，Phase 2 接 Postgres（`ADR-0001:151-165`） | 已落 Postgres，迁移 `0001_init.sql`–`0005_pagination_indexes.sql`，仓储接口 `db/repositories/types.ts` + `postgres/*` | 复用现有迁移执行器与仓储模式；新增迁移必须顺延编号（见 3.3），不覆盖/重跑既有表 |
| 移动端 | 仅脚手架/连接测试，页面待做（`IMPLEMENTATION-BOUNDARIES.md:277-293`） | 已有启动/登录/对话/智能体/模型/配置/我的/额度流水/我的分享 9 页面 + 浮层；静态浅色主题 | 在现有页面/控制器上增量改造；主题系统需要迁移现有 9 页面与组件，但不需要重写业务 |
| 智能体目录 | 计划 `packages/shared/src/agents.ts` 新/重构（`ADR-0002:294`） | 官方目录在 `packages/shared/src/chat.ts:205-242`，`AgentId` 在 `models.ts:12-14`，被服务端/移动端多处引用 | 重构为 `agents.ts`/注册表时保留 `AGENTS`、`P1_AGENTS`、`getAgent`、`AgentId` 兼容导出，逐步迁移调用方，避免破坏现有 3 个官方智能体 |
| 迁移编号 | 基线建议 `0002_v1_1_p0_personalization`、`0003_v1_1_p1_personalization`（`ADR-0002:82-85`） | `0002_auth.sql`、`0003_documents_research.sql`、`0004_iap_account.sql`、`0005_pagination_indexes.sql` 已占用 | **必须重编号**：P0 用 `0006_v1_1_p0_personalization.sql`，P1 用 `0007_v1_1_p1_personalization.sql`；同步更新 `README.md` 迁移清单与 CI 验证 |
| 验收状态 | 基线 §5 以 `e77799c` 标注大量“部分/待实现” | 17 条基线 AC 中 13 条已实现、4 条部分实现（见 2.5） | 合并基线文档时以 `60186e8` 实际状态为准，不能把已实现项降级为待实现；再叠加 AC-D01–D06 |
| 现有文档 | 基线更新了 `README`、`ADR-0001`、`ADR-0002`、`IMPLEMENTATION-BOUNDARIES` | `60186e8` 另有 Phase 2 细节、`MOBILE-APP.md`、`ADR-0002-research-document-pipeline.md` | 合并而非覆盖：把基线 v1.1 契约并入 `60186e8` 文档，保留 Phase 2 事实，并补 `MOBILE-APP.md` 的 v1.1 章节 |

### 3.2 四项冻结契约（`ADR-0002` §0/§3.1；`ADR-0001` §8）

> `ADR-0002` §0 明确“真正的核心契约改动集中在四处：提示词编排、智能体注册表、SSE 消息元数据、账号级同步与冲突模型。这四项应在写页面之前先定契约”。`ADR-0001` §8 的“四处修订”把“主题系统与消息元数据”合并为一处；本报告以 `ADR-0002` 的四项为主，并把主题 token、共享配置/错误码、导出/删除范围列为**支撑冻结项**（同样先冻结再写页面）。

| # | 冻结契约 | 基线冻结内容（必须按此实现） | `60186e8` 当前 | 在 `60186e8` 上如何落地 |
|---|---|---|---|---|
| F-1 | 提示词编排 `PromptAssembler` + 版本 | 共享 `packages/shared/src/prompt.ts`（或 `prompt/`）纯函数、无 IO；输出结构化块 `systemBlocks: [{ id, priority, text, source }]`；块顺序高→低：`safety` → `task_contract` → `custom_agent`（P1）→ `persona`（角色+指令）→ `memory`（P1，参考上下文）→ `style` → `task_context`（服务端检索/文件）→ 用户输入；`PROMPT_ASSEMBLY_VERSION`；服务端内置与移动端 BYOK **共用同一组装函数**；服务端只追加任务契约与检索上下文；人设标签 `role · style`（仅指令为“自定义指令”，全空不显示）；块前后加“只影响表达、不得改变事实/引用/拒答/安全”的约束语；研究/文档仍用确定性后置校验；改块文本/顺序必须递增版本并补回归 | `agent-runtime.ts:61-62` 固定 `GENERAL_SYSTEM_PROMPT`；研究/文档各自构建 system prompt（`modules/research/research.service.ts`、`modules/documents/document-answer.ts`）；`core/history.ts:6-21` 的 BYOK 历史只有 user/assistant；`streamByokChat` 支持 system 但未传（`shared/src/byok.ts:346-367,434-470`）；无版本/评测 | 新增 shared `prompt.ts` + 单测（块顺序、标签、版本、冲突用例）；服务端 `AgentRuntime` 用共享组装器生成通用块，研究/文档追加 `task_contract`/`task_context`（保留现有 `buildReportPrompt`/`buildDocumentPrompt` 的契约内容）；移动端 `providers/directClient.ts` 在直连前调用同一 `assemblePrompt`，通过 `buildByokHistory`/`streamByokChat` 的 system 通道注入；把 `promptVersion`/`personaLabel`/`memoryCount` 写入消息 meta；不改变 BYOK 设备直连、不复制 Key、不把请求转服务端 |
| F-2 | 智能体注册表 `AgentRegistry` / `agentId` 放宽 | 官方 ID `general/research/document` + `writing`（P1 禁用）保留；自建 ID `ca_<uuid>`；`AgentRegistry.resolve(userId, agentId)` 先官方后本人自建，他人 404；`agentId` 从闭集枚举放宽为注册表解析的字符串；自建 `capabilities` 硬编码 `{ tools:false, knowledge:false, webSearch:false }`，DB 不建能力字段；绑定模型只存 ID + 展示 label，不复制 Key；删除自建事务级联删除专属会话/消息；模型不可用沿用当前模型、不改绑定 | `AgentId` 固定 3 枚举（`shared/src/models.ts:12-14`），贯穿 `chat.ts:54`、`account.ts:55,66,86`、服务端 `conversation.service.ts`/`repositories`/`agent-runtime.ts`、移动端 `state.ts`/`sync.ts`/`export.ts`；`getAgent` 只查官方；无注册表/自建 | 从 `chat.ts` 抽出官方目录到 `shared/src/agents.ts`（保留兼容导出）；`AgentIdSchema` 改为官方枚举 ∪ `ca_` 前缀字符串（或注册表解析函数）；服务端新增 `agent-registry.ts`，`chat/stream` 与 sessions 用注册表解析并校验归属；移动端 `sessions` 从 `Record<AgentId,...>` 改为可容纳自建 ID 的动态映射，修正 `AGENT_IDS` 循环/归一化/同步/导出/选择器；**此契约 P1 才启用，但 schema/兼容设计须在 P0-1 冻结，避免后续改协议** |
| F-3 | SSE `message.started.meta` + `messages.meta` | `message.started` 增加可选 `meta: { personaLabel?, memoryCount?, customAgentId?, promptVersion? }`；`messages` 表新增 `meta jsonb NOT NULL DEFAULT '{}'`，白名单同上；旧消息保持 `{}`、不改写；`shares` 不新增字段，快照白名单不含人设/指令/记忆/自建提示词；事件顺序、`usage`、`done`、停止语义不变；共享 schema 为 `strictObject`，服务端/移动端需同版本发布，客户端解析器建议容忍未知字段 | `ChatStreamEventSchema` strict 且无 meta（`shared/src/chat.ts:129-155`）；`messages` 表无 meta（`0001_init.sql:35-48`）；`ChatMessageItem`/`SessionMessage` 无字段；`MessageItem.tsx:229-247` 无标记；分享白名单 strict（`shared/src/share.ts:16-35`） | 先改 shared `chat.ts`/`account.ts`（meta 可选 + 白名单），新增 migration 给 `messages` 加 `meta`（旧行默认 `{}`）；服务端 `AgentRuntime`/`routes/chat.ts` 在 `message.started` 与落库写同一快照；移动端 `types.ts`/`state.ts`/`sync.ts`/`export.ts`/`MessageItem.tsx` 读取并展示“人设：…”“参考 N 条记忆”；分享构造器不拷贝 meta；服务端与移动端同版本发布 |
| F-4 | 账号级同步与冲突模型 | 账号级资源（`user_personas`、`quick_commands`、P1 `memories`、`custom_agents`）统一 `version`（每次写入 +1）+ `updated_at`；客户端提交 `baseVersion`（或 `If-Match`），不匹配返回 `409 CONFLICT` 并附服务端当前值；P0 可先“服务端权威 + 最后写入 + 冲突提示”，但接口必须预留 `version`；上限校验在事务内对 `user_personalization_settings` 行 `SELECT ... FOR UPDATE`；删除用软删除 tombstone；清空全部用批量 tombstone 或用户级 `cleared_at` 水位（实现前定稿）；外观设备级、不入服务端；游客 P0 仅本机，登录后按基线默认合并（账号为空采纳游客本机人设/模板；账号非空保留账号并保留本地草稿提示）；P1 需登录 | 无个性化同步；现有会话/消息同步是“拉取 + 合并”，无 version/409/tombstone（`useAppController.ts:383-495`、`core/sync.ts`）；`serverClient` 有会话 CRUD 但 controller 未调用；`error.ts`/`ERROR_CODES` 无 `CONFLICT`/`LIMIT_EXCEEDED`/`FEATURE_DISABLED` | 新表全部带 `version`/`updated_at`/`deleted_at`（按基线字段）；复用 `db/repositories` 模式实现仓储；服务端加锁/版本校验/409；shared 增错误码；移动端 `serverClient` 增加个性化方法（strict 校验、401 refresh 复用现有机制）、`sync.ts` 合并 + 冲突提示、`localStore` 游客本地缓存；外观独立本地键，不进同步 |

**支撑冻结项（同属 P0-1 契约，先于页面冻结）**：

| 项 | 冻结内容 | 落地位置 |
|---|---|---|
| 共享个性化类型/常量 | `packages/shared/src/personalization.ts`：`PersonaStyle`、`ThemeMode`、`AccentId`、`FontSizeId`、`Appearance`、`QuickCommandScope`、`QuickCommand`、`MemoryTag`、`MemoryItem`、`AvatarIcon`、`CustomAgent`；常量 `PERSONA_ROLE_MAX=40`、`PERSONA_INSTRUCTIONS_MAX=500`、`QUICK_COMMAND_TITLE_MAX=20`、`QUICK_COMMAND_CONTENT_MAX=500`、`QUICK_COMMAND_LIMIT=20`、`QUICK_COMMAND_PRESETS=4`、`MEMORY_TEXT_MAX=200`、`MEMORY_LIMIT=100`、`CUSTOM_AGENT_NAME_MAX=20`、`CUSTOM_AGENT_PROMPT_MAX=500`、`CUSTOM_AGENT_LIMIT=10`、`AVATAR_ICONS`、`DEFAULT_APPEARANCE={mode:'system',accent:'persimmon',font:'standard'}`、`DEFAULT_PERSONA`；预置 4 条快捷指令（总结成 3 条 `all`、改得更简洁 `all`、研究并给来源 `research`、总结文件 `document`） | `packages/shared/src/personalization.ts`（新）+ `index.ts` 导出 + 单测 |
| 主题 token | `packages/shared/src/theme.ts`：语义 token 类型、light/dark 调色板、4 主题色（朱砂 `persimmon` 默认 `#D94F2B/#E86A48`、松石 `teal` `#0D5C57/#7BC9C2`、靛蓝 `blue` `#2B5F8A/#9EC3E3`、琥珀 `amber` `#B97816/#E3A63B`）、3 档字号（`small/standard/large` 约 `0.88/1.0/1.12`）、`resolveTheme`；语义色独立于 accent；启动页固定品牌封面 | `packages/shared/src/theme.ts`（新）；移动端 `apps/mobile/src/theme/*`（新）实现 `ThemeProvider`/`useTheme` |
| 配置与 flags | `packages/shared/src/config.ts`：`GET /api/v1/config` 响应 `{ flags: { memory, customAgents }, limits, promptVersion }`；P1 flag 默认 `false`；服务端 env 可覆盖；客户端不写死 P1 开关 | `packages/shared/src/config.ts`（新）、`apps/server/src/env.ts`、`routes/config.ts`（新）、移动端 `config/*` |
| 错误码 | `FEATURE_DISABLED`（403，P1 flag 关闭）、`LIMIT_EXCEEDED`（422，快捷指令 20/记忆 100/自建 10）、`CONFLICT`（409，version 冲突并返回当前值）；字段校验仍 `INVALID_REQUEST`（400 + `details.issues`） | `packages/shared/src/chat.ts` `ERROR_CODES`、服务端错误映射、`serverClient` 映射 |
| 导出/删除范围 | 完整数据导出包含人设、快捷指令、记忆、自建智能体、外观（设备端生成）；删除全部数据同步清除这些数据；任何导出/分享不含 Key；分享快照白名单不包含人设/指令/记忆/自建提示词 | 移动端 `core/export.ts`、`useAppController.ts`；服务端分享服务保持白名单；云端账号数据删除范围需产品/法务确认（见 Q-09） |

### 3.3 P0/P1 数据模型与迁移落地

**基线表设计（`ADR-0002` §2.1）与 `60186e8` 落点**：

| 表 / 字段 | 优先级 | 基线冻结字段与约束 | 在 `60186e8` 上落地 |
|---|---|---|---|
| `user_personas` | P0 | `user_id PK`、`role varchar(40) not null default ''`、`style text not null default 'default'`（`default/concise/professional/warm/creative`）、`instructions varchar(500) not null default ''`、`version int not null default 1`、`updated_at`；一人一条；空值等价默认 | 新 migration `0006` 建表；仓储 `PersonalizationRepository`（复用 `db/repositories/types.ts` + `postgres/*`）；首次 PUT/GET 按需 UPSERT 默认行 |
| `user_personalization_settings` | P0 | `user_id PK`、`templates_seeded boolean not null default false`、`memory_enabled boolean not null default true`（P1 字段可先建）、`version int`、`updated_at`；用于预置播种一次、记忆开关、并发限流锁 | 同 `0006`；快捷指令首次 GET 在事务内播种 4 条并置 `templates_seeded=true`（幂等，删除后不复活）；上限校验 `SELECT ... FOR UPDATE` |
| `quick_commands` | P0 | `id uuid PK`、`user_id`、`title varchar(20)`、`content varchar(500)`、`scope text`（`all/general/research/document`）、`source text`（`preset/user`）、`sort_order int`、`version int`、`created_at`、`updated_at`、`deleted_at nullable`；每用户有效记录 ≤20；软删除 tombstone | 同 `0006`；索引 `(user_id, deleted_at, sort_order)`；API 按基线 `/api/v1/personalization/quick-commands` |
| `messages.meta` | P0 | 新增 `meta jsonb not null default '{}'`；白名单 `personaLabel?`、`memoryCount?`、`customAgentId?`、`promptVersion?`；旧消息 `{}`，不改写历史 | 同 `0006`：`ALTER TABLE messages ADD COLUMN meta jsonb NOT NULL DEFAULT '{}'::jsonb`；`0001_init.sql:35-48` 现有 `messages` 表已存在，增量加列即可；服务端 `recordAssistantMessage`/SSE 写入 |
| `sessions.agent_id` | P0/P1 | 保持字符串；官方 ID 保留；自建 `ca_<uuid>`；删除自建智能体时事务内级联删除其会话与消息（不加跨表 FK，官方智能体不在 DB） | `0001_init.sql:22-29` 已是 `agent_id text`，无需改列；只需在 P1 删除服务中按 `user_id + agent_id` 事务删除 sessions/messages（现有 `DELETE /sessions/:id` 可复用/扩展） |
| `shares` | P0 | **不新增字段**；快照白名单不变，不包含人设/指令/记忆/自建提示词 | `0001_init.sql:130-141` 已存在；`shared/src/share.ts`/`share.service.ts` 保持白名单；`60186e8` 的 `hideAttachments` 保留 |
| `memories` | P1（flag） | `id uuid PK`、`user_id`、`text varchar(200)`、`tag text`（`preference/background/constraint`）、`source text`（`conversation/manual/edited`）、`source_ref jsonb nullable`、`created_at`、`updated_at`、`deleted_at nullable`；建议上限 100，保留期 TBD | 新 migration `0007` 建表；接口/注入受 `flags.memory` 控制；P1 首发手动添加 + 显式“记住这条”，自动提取独立 flag 后置 |
| `custom_agents` | P1（flag） | `id uuid PK`（`ca_` 前缀）、`user_id`、`name varchar(20)`、`avatar_icon text`（`sparkles/pen/compass/book/bot`）、`prompt varchar(500)`、`bound_model_id varchar(128)`、`bound_model_label varchar(80) nullable`、`inherit_persona boolean not null default true`、`created_at`、`updated_at`、`deleted_at nullable`；每用户有效 ≤10；**不建 tools/knowledge 字段**，能力由注册表硬编码 `false` | 新 migration `0007` 建表；接口/注册表受 `flags.customAgents` 控制；绑定模型只存 ID/label，不复制 Key；删除事务级联会话/消息 |
| `attachments`/`artifacts`/`quota_*`/`subscriptions` | 不变 | 基线明确不变 | 保持 `60186e8` 现有表与逻辑 |

**迁移落地要点**：
1. 基线两份 migration 在 `60186e8` **必须重编号**为 `apps/server/migrations/0006_v1_1_p0_personalization.sql` 与 `0007_v1_1_p1_personalization.sql`；`0002`–`0005` 已存在，不能覆盖。两份均为 additive，可随代码回滚；`README.md` 迁移清单与 CI（`pnpm db:migrate`）同步更新。
2. 旧用户无需回填：`user_personas` 按需 UPSERT 默认空值；快捷指令首次 `GET` 事务内播种 4 条并置 `templates_seeded=true`（只播种一次，删除预置不复活）；P1 表可先建，但接口/注入必须受 flag 控制，flag 默认关闭。
3. 账号级资源统一 `version` + `updated_at`；客户端提交 `baseVersion`；冲突 `409 CONFLICT` 返回当前值；上限（20/10/100）在事务内锁 `user_personalization_settings` 行后校验；删除软删除 tombstone；清空全部采用批量 tombstone 或用户级 `cleared_at` 水位（实现前定稿）。
4. 设备端本地迁移：现有 `60186e8` 本地状态（`yai.mobile.state.v1`）不动；新增外观（设备级、独立本地键或 `AppState.appearance` 且不参与账号同步）、个性化缓存（账号级读缓存 + 写回）、游客本地人设/模板；旧状态按默认值补齐：人设空/`style=default`、外观 `system/persimmon/standard`、快捷指令播种 4 条、记忆开启、自建为空；保持 `normalizeState` 白名单与无 Key 导出。

### 3.4 P0 实施顺序（`ADR-0002` §3.2 / `IMPLEMENTATION-BOUNDARIES` §8.2）与 `60186e8` 映射

| 顺序 | 基线步骤 | 涉及 app/package | 在 `60186e8` 上的落地内容 | 验收 |
|---|---|---|---|---|
| P0-1 | 契约与常量（先写单测，冻结契约） | `packages/shared` | 新增 `personalization.ts`、`theme.ts`、`prompt.ts`、`agents.ts`、`config.ts`；更新 `chat.ts`（`message.started.meta`、`agentId` 预留、错误码）、`models.ts`/`account.ts`/`share.ts` 兼容；`index.ts` 导出；保留现有 `AGENTS`/`AgentId` 兼容导出；补 shared 单测 | shared 单测通过；三端可引用；v1.0 旧数据默认值兼容 |
| P0-2 | 主题系统（移动端，前端最重） | `apps/mobile`（`src/theme/*`、`App.tsx`、全部 screens/components、`app.json`、`localStore`） | 用基线 token/调色板/4 accent/3 字号实现 `ThemeProvider`/`useTheme`；`app.json userInterfaceStyle` 改 `automatic`；首帧前读取外观；状态栏/浮层/配置页统一；启动页固定品牌封面（配色待设计确认）；迁移现有 9 页面硬编码颜色/字号；大字号不截断；视觉回归基线 | 3 模式 × 4 主题色 × 3 字号；刷新保持；不重置会话/模型/登录；AC-D02 |
| P0-3 | 提示词编排接入（服务端 + BYOK） | `packages/shared` + `apps/server`（`agent-runtime.ts`、`modules/research/*`、`modules/documents/*`）+ `apps/mobile`（`providers/directClient.ts`、`core/history.ts`、`useAppController.ts`） | `PromptAssembler` 接入 `AgentRuntime`（通用/研究/文档）；BYOK 直连前调用共享组装；`message.started.meta` + `messages.meta` 落库/同步；补冲突与安全回归（人设“不要引用”仍给来源、文档无依据仍拒答、自建提示词无法越权） | 人设下一轮生效、旧消息不改写；内置与 BYOK 行为一致；AC-D01 冲突回归 |
| P0-4 | 服务端持久化与接口 | `apps/server`（`migrations/0006_*`、`db/repositories/*`、`modules/personalization/*`、`modules/prompt/*`、`routes/personalization.ts`、`routes/config.ts`、`app.ts`） | 复用现有 Postgres 仓储/Auth/`requireAuth`/`AppError`/`ERROR_CODES`；建 P0 表 + `messages.meta`；实现 `/api/v1/config`、`/api/v1/personalization/persona`、`/api/v1/personalization/quick-commands`；预置播种一次；`version`/`baseVersion`/409；上限锁；导出/删除范围扩展；P1 接口/flag 预留 | 账号级读写/冲突/上限/归属；游客不调账号接口；分享白名单不变 |
| P0-5 | 移动端个性化页面与入口 | `apps/mobile`（`App.tsx`、`useAppController.ts`、`LaunchScreen`、`MeScreen`、`ChatScreen`、`MessageItem`、`sheets.tsx`、`src/personalization/*`、`serverClient.ts`、`sync.ts`、`export.ts`） | 启动页右上“个性化”+ 信任区“设置人设”；我的页个性化摘要卡；对话上下文条人设/记忆入口、输入框左侧快捷指令按钮、消息底部人设/记忆标记；个性化 Hub、人设页、外观（可 Hub 内）、快捷指令管理与浮层；游客本地模式 + 登录同步/冲突提示；P1 入口保留占位/flag | AC-D01–D03、D06 页面/交互；不新增底部 Tab；首启不强制个性化 |
| P0-6 | 回归与验收 | 全仓 | AC-D01–D03、D06 + 原 17 条回归；主题 3×4×3 视觉/截断；深色对比度；人设冲突；首启 ≤3 次点击 / ≤60 秒；`pnpm check`/`pnpm build`；真机/模拟器验收 | 首版 P0 三项交付；P1 不阻塞 |

> **P1 顺序（保留入口与验收，延后实施）**：基线 `P1-1` 注册表扩展 + flags → `P1-2` 记忆最小闭环（`memories` 表/接口、手动增删改查、开关、共享 `MemorySelector`、内置注入与“参考 N 条记忆”、导出/删除）→ `P1-3` 自建智能体闭环（CRUD、绑定模型带入/不可用回退、删除级联、无工具/知识库校验）→ `P1-4` 增强（BYOK 记忆本地注入、自动记忆提取独立 flag + 隐私评审、冲突 UI 打磨、评测集扩充）。按产品口径，P1 的入口/关键页与 AC-D04/D05 验收保留在 v1.1 总体验收中，但完整实现延后，不作为首版 P0 阻塞项。

### 3.5 23 条验收合并对照（基线 v1.1 增补口径 + `60186e8` 现状）

> 基线 `IMPLEMENTATION-BOUNDARIES.md` §5 把验收扩为 **23 条 = 原 17 条 + AC-D01–D06**，并逐条给出 v1.1 增补影响。下表把基线增补口径与 `60186e8` 实际状态合并；**基线文档中 `e77799c` 的“部分/待实现”状态已过时，以本表“60186e8 现状”为准**。

| AC | 基线 v1.1 增补口径（`IMPLEMENTATION-BOUNDARIES` §5） | `60186e8` 现状 | 落地动作 / 首版归属 |
|---|---|---|---|
| A01 零配置首聊 | 启动页增加可选“个性化/设置人设”入口，不得阻塞首聊；默认 YAI 极速、3 次点击/60 秒不变；启动页固定品牌封面（D06） | 已实现（真机待验收） | 加启动页入口与封面 token；回归首聊（P0 首版） |
| A02 内置两档与额度 | 个性化不改变额度规则；主题色不得改变错误/成功语义色；消息底部增加人设/记忆标记 | 已实现 | 语义色与 accent 分离；消息 meta 标记（P0 首版） |
| A03 停止、重试与历史 | 旧消息保留原人设/记忆快照，不因后续修改重写；重新生成按当前生效配置并写新快照；停止/扣费语义不变 | 已实现 | `messages.meta` 快照；重新生成写新 meta（P0 首版） |
| A04 研究任务 | 人设/自建提示词/记忆不得覆盖任务契约：即使人设写“不要引用”仍须 ≥5 来源并带引用 | 已实现（mock/本地替身；真实凭据待联调） | PromptAssembler 优先级 + 确定性引用校验 + 冲突回归（P0 首版） |
| A05 文档问答 | 人设/记忆不得覆盖拒答与真实页码引用：即使人设要求“直接编答案”仍须拒答 | 已实现（mock embedding；真实 embedding/OCR 待后续） | 同上 + 文档拒答冲突回归（P0 首版） |
| B01 配置入口与表单 | 五入口/四步/预填不变；个性化入口不得挤占/阻断配置入口 | 已实现（真机待验收） | 启动页布局回归（P0 首版） |
| B02 字段校验 | 不变；人设/快捷指令校验走 shared 个性化校验，不混入模型表单 | 已实现 | shared 校验单测（P0 首版） |
| B03 测试连接与保存 | 不变；测试仍设备端直连，不携带人设/记忆 | 已实现（真机 Keychain 待验收） | 回归（P0 首版） |
| B04 自有模型使用 | BYOK 直连前用共享 `assemblePrompt` 注入人设/自建提示词/记忆（P1）；仍设备直连、不扣额度；上下文条增加“人设：…”入口 | 已实现（真机直连待验收） | 移动端 `directClient` 接 PromptAssembler；不改变密钥/计费边界（P0 首版） |
| B05 同会话切换 | 切换模型保留上下文与旧消息人设/模型标注；切换智能体（含 P1 自建）独立会话、生成中禁止切换 | 已实现 | 旧消息 meta 保留；自建切换 P1 延后（P0 回归 / P1） |
| B06 失败不自动回退 | 不变；自建智能体绑定模型不可用只提示并沿用当前模型，不自动改绑定、不阻断对话（D05） | 已实现（真机网络失败待验收） | 首版硬门槛 B06 保持；自建回退 P1 |
| B07 密钥与删除 | 自建绑定模型只存 ID 不复制 Key；删模型后该智能体显示“模型不可用”；导出/删除新增个性化数据且仍不含 Key | 已实现（真机 Keychain 待验收） | 导出/删除扩展；自建绑定 P1（P0 首版 / P1） |
| B08 本地 Ollama | 不变；绑定本地模型的自建智能体走设备直连，数据去向仍本机 | 部分实现（真机局域网/Android 明文待验证） | 回归；自建绑定 P1 |
| C01 智能体切换 | 官方不变；P1 增加“我的智能体”分组/创建入口；选择自建带入绑定模型；删除级联专属会话；写作仍 P1 禁用 | 部分实现（通用联网无后端效果；默认值不一致） | 官方回归；P1 自建入口/分组延后；通用联网按 Q-11 决策（P0 回归 / P1） |
| C02 数据与隐私 | 导出/删除覆盖人设/快捷指令/记忆/自建智能体/外观；外观仅设备级；记忆可见可删、不训练；分享不含人设/记忆/自建提示词 | 已实现（本地范围；云端删除范围待确认） | 扩展导出/删除；分享白名单不变；云端删除按 Q-09（P0 首版） |
| C03 分享与只读页 | 快照白名单不变，不新增人设/指令/记忆/自建提示词；Web 不读取用户主题；只读/撤销语义不变 | 部分实现（链接/隐藏附件/撤销已实现；图片/敏感信息范围待确认） | 保持白名单；Web 不改；图片/敏感信息按 Q-12（P0 回归） |
| C04 游客/登录/Pro | 游客 P0 个性化仅本机，登录后按 Q7 默认合并；P1 需登录；BYOK 免费与 Pro 权益不变 | 部分实现（mock IAP；真实商店/短信待接；游客合并 TBD） | 游客本地个性化 + 登录合并；真实通道按 Q-16（P0 首版 / 生产） |
| D01 人设与自定义指令 | P0：角色 ≤40/5 风格/指令 ≤500；下一轮生效；上下文条与消息底部人设标记；切官方智能体仍生效；研究/文档保留引用/拒答/结构；清空+默认恢复；旧消息不改写 | **缺失** | **首版必交付**：shared/ persona API / PromptAssembler / 人设页 / 入口 / meta |
| D02 外观主题与字号 | P0：3 明暗 × 4 主题色 × 3 字号；即时/不重启/不丢会话/刷新保持；system 跟随 OS；启动页固定品牌封面（配色待设计确认）；大字号不截断；语义色不被 accent 改变 | **缺失** | **首版必交付**：shared theme + ThemeProvider + 设备持久化 + 全页面迁移 + 视觉回归 |
| D03 快捷指令 | P0：增/改/删（确认）、作用域；≤20；只显示当前智能体可用+全部（自建只见全部）；点击插入不自动发送；空标题/空内容字段级报错；预置 4 条删除不复活 | **缺失** | **首版必交付**：shared 校验 + quick-commands API + 管理/浮层 + 播种一次 |
| D04 记忆与偏好 | P1：默认带开关初始开启；查看/添加/编辑/删除（确认）/清空（确认）；关闭不新增/不注入/已有保留；开启显示“参考 N 条记忆”；完全可见/不训练；关闭不删已有为硬门槛 | **缺失** | **P1 保留入口与验收，延后实施**；首版仅保留入口占位/flag；P1 上线前过 D04 硬门槛 |
| D05 用户自建智能体 | P1：名称/头像 5 选 1/提示词/绑定模型/风格继承；我的智能体与切换浮层；带入绑定模型；编辑/删除确认；无工具/知识库；≤10；模型不可用提示并沿用当前模型；无工具/知识库为硬门槛 | **缺失** | **P1 保留入口与验收，延后实施**；首版仅保留入口占位/flag；P1 上线前过 D05 硬门槛 |
| D06 对现有流程影响 | P0：首启不强制个性化、默认 YAI 极速、3 次点击/60 秒首聊；启动页右上“个性化”+ 信任区“设置人设”；我的页个性化摘要卡且数据/隐私/计划卡保留；对话页上下文条人设/记忆入口、输入框左侧快捷指令按钮、消息底部人设/记忆标记；智能体切换独立会话/生成中禁止；模型中心接入不变 | **部分实现（不通过）**：基线约束成立，但入口/按钮/标记均缺失 | **首版必交付**：入口/摘要卡/上下文条/快捷指令按钮/消息标记 + 回归 |

**硬门槛口径**：原 AC-B06“不自动扣费”、AC-B07“明文 Key 不出现”继续作为首版上线硬门槛；AC-D04“关闭不删已有记忆”、AC-D05“无工具/知识库”保留在 v1.1 总验收中，按产品口径 **P1 延后**，在 P1 上线前作为硬门槛，不阻塞首版 P0 上线。

### 3.6 基线文档落到 `60186e8` 的文件级清单（不另起技术栈）

| 基线文档/模块 | 基线内容 | 落到 `60186e8` 的具体做法 |
|---|---|---|
| `packages/shared/src/personalization.ts`（新） | 类型/Zod/限制/预置/人设标签/校验 | 新增文件并从 `index.ts` 导出；现有 `models.ts`/`chat.ts`/`byok.ts` 保持不变，只做兼容增量 |
| `packages/shared/src/theme.ts`（新） | token 类型/light-dark 调色板/4 accent/3 字号/`resolveTheme` | 新增纯函数模块；移动端 `src/theme/*` 消费，不引入 UI 库；Web 不读取 |
| `packages/shared/src/prompt.ts`（新） | `PromptAssembler`、块优先级、版本、BYOK 组装 | 新增；服务端 `AgentRuntime` 与移动端 `providers/directClient.ts` 共用；保留现有研究/文档任务契约文本，不改变引用/拒答逻辑 |
| `packages/shared/src/agents.ts`（新/重构） | 官方目录、`AgentRegistry` 类型、自建能力常量 | 从 `chat.ts:205-242` 抽出官方目录并保留 `AGENTS`/`P1_AGENTS`/`getAgent` 兼容导出；`AgentId` 放宽在 `models.ts`/`account.ts`/`chat.ts` 同步做，服务端/移动端按 3.2 F-2 迁移 |
| `packages/shared/src/config.ts`（新） | flags/limits/promptVersion schema | 新增；服务端 `/api/v1/config` 与移动端启动读取共用 |
| `packages/shared/src/chat.ts` | `message.started.meta`、`agentId` 放宽、错误码 | 在 `60186e8` 现有 strict schema 上做可选字段增量；服务端/移动端同版本发布；保留事件顺序/停止/计费语义 |
| `apps/server/migrations/0002_*` / `0003_*` | P0/P1 新表 + `messages.meta` + 索引 | **重编号为 `0006_v1_1_p0_personalization.sql` / `0007_v1_1_p1_personalization.sql`**；`0001`–`0005` 不动；P1 表可先建但接口/注入受 flag 控制 |
| `apps/server/src/modules/personalization/*`（新） | persona/quick commands/settings 仓储与服务、播种、锁、版本冲突 | 按 `60186e8` 的 `db/repositories/types.ts` + `postgres/*` + `modules/*` 模式实现；复用 `AppError`/`requireAuth`/`AuthService`；不引入新框架/ORM |
| `apps/server/src/modules/prompt/*`（新） | 服务端任务契约/上下文块注入（复用 shared 组装器） | 可放在 `modules/agents/prompt-assembly.ts` 或 `modules/prompt/*`；`AgentRuntime` 调用 shared `PromptAssembler`，研究/文档只追加 `task_contract`/`task_context` |
| `apps/server/src/modules/agents/agent-registry.ts`（新） | 官方+自建解析、归属校验、能力硬编码 | 复用 `shared/src/agents.ts`；`routes/chat.ts`/`conversation.service.ts` 改为注册表解析；他人资源 404；P1 flag |
| `apps/server/src/routes/personalization.ts` / `config.ts` / `memories.ts` / `custom-agents.ts`（新） | 基线 §2.6 接口 | 在 `app.ts:213-233` 注册；复用 `routes/sessions.ts` 的 `parseInput`/鉴权/错误模式；P1 路由受 flag 保护并返回 403 `FEATURE_DISABLED` |
| `apps/server/src/modules/shares/share.service.ts` | 快照白名单保持不含人设/记忆/自建提示词 | 保持 `60186e8` 现有白名单与 `hideAttachments`；不新增字段 |
| `apps/mobile/src/theme/*`（新） | ThemeProvider/tokens/持久化/状态栏/字号 | 在现有 `theme.ts` 基础上拆分；迁移 9 页面 + `components/*` + `App.tsx`；`app.json` 改 `automatic`；启动页品牌封面集中 `brandCover` token |
| `apps/mobile/src/personalization/*`（新） | 本地缓存/游客模式/同步/草稿保留/P1 入口 | 复用 `localStore.ts`（AsyncStorage）与 `useAppController` 状态模式；外观独立设备键；账号级资源读缓存+写回；不复制 Key |
| `apps/mobile/src/providers/directClient.ts` | BYOK 请求前调用共享 `assemblePrompt` | 在 `60186e8` 现有 `streamChatOnDevice` 前构造 system prompt；不改变 `expo/fetch` 直连、不转发服务端、不复制 Key |
| `apps/mobile/src/security/keyStore.ts` | 不改；自建只存模型 ID | 保持现有 Keychain/Keystore 封装；自建绑定不读写 Key |
| `apps/mobile/App.tsx` 及页面 | 入口/Hub/人设/外观/快捷指令/P1 页/消息标记/上下文条 | 在现有 `App.tsx`/`useAppController` 上增量加屏幕/浮层；不新增底部 Tab；P1 入口占位/flag |
| `apps/web` | 不改；只读分享页不读取用户主题/人设/记忆 | 保持 `60186e8` 的 `/s/[token]`；不新增编辑/对话/登录；不读用户主题 |
| `README.md` / `docs/*` | 基线更新 README、ADR-0001、ADR-0002、IMPLEMENTATION-BOUNDARIES | 合并进 `60186e8` 文档：保留 Phase 2 细节（Postgres/认证/IAP/研究文档/移动端 9 页面/测试数），补 v1.1 契约与 23 AC，更新迁移编号/状态；`docs/MOBILE-APP.md` 另补 v1.1 章节；新增 ADR-0002-personalization-v1.1.md 并修正 `README` 中 51→55、补 `0005` 等漂移 |
| CI/验证 | `pnpm check` / `pnpm build`；Postgres 迁移/集成 | 复用 `.github/workflows/ci.yml`；新增迁移 `0006/0007` 在 CI `pnpm db:migrate` 与 Postgres 集成测试覆盖；不新增基础设施 |

---

## 4. 冲突点、歧义与待产品确认问题

> 共享基线 `9c09567`（ADR-0002/IMPLEMENTATION-BOUNDARIES）已对部分冲突给出默认口径。下表保留原冲突并标注 **【基线已定】**（基线已选择默认，仍需产品追认/同步原型）或 **【仍待产品】**；并补充基线新引入的冲突（C-28–C-32）。

### 4.1 PRD 与原型 / 现有实现文档的直接冲突

| 编号 | 冲突/歧义 | PRD v1.1 | 原型/实现/文档 | 影响 |
|---|---|---|---|---|
| C-01 | 自建智能体绑定模型不可用时的回退 | FR-20、05 节、Change Notes：提示并**沿用当前模型**，不修改绑定、不阻断对话 | **【基线已定】** `ADR-0002` §2.6/§2.7 与 `IMPLEMENTATION-BOUNDARIES` §3.2 采用 PRD 口径（沿用当前模型、不改绑定、不阻断）；但原型“创建智能体”页脚注仍写 `临时使用 YAI 极速`（`YAI-Agent-MVP-Prototype-v1.1.html`；`mock.js` 另有 `模型不可用，沿用 ...` 文案，原型内两处不一致） | 实现/验收按基线 PRD 口径；需产品/设计修正原型文案 |
| C-02 | 原型升级浮层权益与 PRD 范围 | P0 仅 Free + 一档 Pro；超额加油包为 P1；未提“个人空间 5GB”；桌面远程为 P1 | 原型 `mock.js:354-364` 写“1,200 额度/月，支持超额加油包”“个人空间 5GB”“桌面远程（P1 解锁）” | 原型文案可能被误做成 P0；需产品/设计收敛 |
| C-03 | 快捷指令预置数量 | 首版预置 **4 条**可编辑示例（FR-18） | 原型启动/个性化摘要显示 `3 / 20`，但 `mock.js:301-326` 实际有 4 条模板 | 低；确认初始种子为 4 条即可 |
| C-04 | “我的”页是否保留“重置演示” | 页面清单与 v1.1 影响表均写“导出 / 删除 / 重置演示 / 当前数据去向仍在‘我的’”（第 05、08 节） | 实现 `MeScreen.tsx` 只有导出/删除，无重置演示；`README`/docs 未列该入口 | 若要求，需在 P0 补本地重置入口；否则应修订 PRD 明确“仅原型演示能力” |
| C-05 | 游客范围与“1 次内置对话”的智能体 | 权限表：游客可“启动、选择内置模型、完成 1 次内置对话、查看示例”；FR-15：游客可体验 1 次内置对话；未限定通用助手；也未列游客个性化权限 | **【基线已定（个性化部分）】** `ADR-0002` §2.3/§2.7 明确游客 P0 个性化（人设/外观/快捷指令）允许本机使用、不调账号接口；P1 记忆/自建智能体为账号级、未登录引导登录。实现 `routes/chat.ts:76-96` 与 `useAppController.ts:965-975` 仍将游客 1 次限制为 **general + 内置 + 无附件 + 不可重新生成**；研究/文档/上传/自有模型/购买触发登录 | 游客 P0 本机个性化按基线实现；**仍待产品确认**：1 次内置对话是否仅限通用助手；若 PRD 希望研究/文档也可体验 1 次，需调整实现/PRD 权限表 |
| C-06 | 游客对话登录后合并 | FR-15：“登录后游客对话可合并到账号 `[Assumption, TBD]`” | 实现游客对话不落库、不写会话/消息，登录后无合并；`docs/IMPLEMENTATION-BOUNDARIES.md:52` 明确不落库 | 需产品确认是否 v1.1 必做；若做需设计游客本地会话/临时存储与合并策略 |
| C-07 | BYOK 会话是否云同步 | 共享规则：“会话文本：为支持跨端同步，云端会话文本可同步；密钥、请求头与原始 Key 不进入同步”（第 10 节） | **【基线倾向本机但未正面裁决】** `ADR-0002` §2.2/§3.3 与 `IMPLEMENTATION-BOUNDARIES` §2.5/§8.3 坚持 BYOK 设备直连、不经过服务端、不复制 Key；实现 BYOK 消息不落服务端、不回传云端（`useAppController.ts:1270-1384`、`docs/MOBILE-APP.md:139`）；`models.ts:100` 文案写“对话记录仅保存在本机” | **仍待产品/法务**：若要求 BYOK 会话也跨端同步，需单独设计“仅同步文本、密钥不出本机”的显式开关并修订数据去向；若保持本机，应修订 PRD 共享规则，明确 BYOK 例外（建议维持本机） |
| C-08 | 通用助手“联网”是否必须真实生效 | FR-03/FR-09/AC-C01：通用助手可手动开关联网；原型显示通用助手联网开 | 实现 UI 开关 + 请求 `webSearch`，但 `agent-runtime.ts:148-159` 的 `runGeneral` 未使用；且 `shared/src/chat.ts:212` 默认 false、`state.ts:81` 默认 true | 需确认 v1.1 P0 是否要求通用联网真实检索；若要求，需补服务端 general 检索接入；否则应隐藏/标注“即将支持”并统一默认值 |
| C-09 | 图片输入是否 P0 | 第 03 节 P0：“图片/文件输入（内置）”；FR-03：“内置模型支持图片与文件输入” | 实现仅 PDF/Word/TXT 文档上传，无图片选择/上传/解析/视觉模型；`docs/IMPLEMENTATION-BOUNDARIES.md:242` 却写“图片 / 文件” | 需确认图片输入是否真 P0；若 P0，需补图片上传/多模态链路（工作量与上游模型能力相关）；若延后，修订 PRD/文档 |
| C-10 | 分享图片与“敏感信息” | FR-14：“支持生成只读链接或图片；用户可勾选隐藏附件与敏感信息”；AC-C03：“可生成只读链接或图片；可隐藏附件/敏感信息” | 实现只有只读链接；隐藏仅附件/文档引用；`docs/MOBILE-APP.md:142-143` 承认图片待补；`docs/IMPLEMENTATION-BOUNDARIES.md:288` C03 标已实现但注明图片待做 | 确认“或”是否允许只做链接；确认“敏感信息”具体范围（手机号/邮箱/文件名/原文/其他 PII）与是否需要手动勾选/预览 |
| C-11 | 删除全部本地数据 vs 云端数据 | FR-13：“支持删除全部本地数据并二次确认”“删除后本机数据与密钥清除”；权限表“会话/产物归账号”；Q4 保留期/删除 SLA TBD | 实现只删本机 + 登出，不删服务端会话/消息/分享/订阅；`MeScreen.tsx:169-175` 文案明确“本地数据”；云端历史下次登录仍可拉回 | 需产品/法务确认“删除全部本地数据”是否足够；是否需账号注销/云端数据删除 API 与 SLA |
| C-12 | 个性化设置未登录（游客）是否可用 | 05 节表：人设/快捷指令“账号级；未登录仅本机”；记忆/自建智能体“账号级”；权限表游客未列个性化；Change Notes 说 P0 不阻塞首启 | **【基线已定】** `ADR-0002` §2.3/§2.7 明确游客 P0 个性化允许本机使用（不调账号接口）；P1 记忆/自建智能体需登录；实现无个性化；`LaunchScreen` 游客可浏览/进“我的”Tab，但无个性化入口 | 按基线实现游客本机 P0 个性化；登录时按 Q-13 默认策略合并（账号空采纳游客本机人设/模板；账号非空保留账号并保留本地草稿提示） |
| C-13 | 账号级同步冲突策略与本地合并 | Change Notes 风险表建议“账号级采用 updatedAt + 最后写入/冲突提示”；PRD 05 节只写“账号级” | **【基线已定默认】** `ADR-0002` §2.1/§4.2：账号级资源统一 `version` + `updatedAt` + `baseVersion`，冲突 `409 CONFLICT` 返回当前值；P0 可先服务端权威 + 最后写入 + 冲突提示；删除软删除 tombstone；游客合并默认“账号为空采纳游客本机人设/模板；账号非空保留账号并保留本地草稿提示”；实现无个性化同步；会话同步无 version/409 UI | 按基线实现 `version/baseVersion/409/tombstone`；冲突 UI 可 P0 先提示、后续打磨；产品追认游客合并默认与冲突提示文案 |
| C-14 | 外观默认主题色与现有品牌色 | FR-17/原型：默认主题色 **朱砂**；4 个主题色（朱砂/松石/靛蓝/琥珀），未给精确色值 | **【基线已定】** `ADR-0002` §2.4 给出精确 token：朱砂 `#D94F2B/#E86A48`（默认）、松石 `#0D5C57/#7BC9C2`、靛蓝 `#2B5F8A/#9EC3E3`、琥珀 `#B97816/#E3A63B`；实现 `theme.ts:8` 主色 `#1f6f5c`（偏松石/绿），全站视觉基于绿色；无 accent 体系 | 按基线 token 实现，默认朱砂；设计确认现有绿色视觉迁移与 `brandCover` 品牌封面配色（见 C-28） |
| C-15 | 版本标识与 UI 文案 | PRD v1.1、原型 `MVP · 1.1`、Change Notes v1.0→v1.1 | 实现 `LaunchScreen.tsx:51` 徽标 `MVP · 01`、`MeScreen.tsx:187` `YAI-Agent MVP v1.0`、`app.json:5` `version 0.1.0`、`README.md:10` 当前状态 v1.0 | 需产品/设计确认 v1.1 发布时版本号/文案/关于页更新；不阻塞功能但影响验收观感 |
| C-16 | 记忆“来自对话”是否要求自动提取 | FR-19 来源含“来自对话/手动添加/已编辑”；关闭后“不再新增记忆”；原型文案“开启记忆后，它会从对话里记住你的偏好”；但 FR/AC 只明确列表可查看/添加/编辑/删除/清空，未定义提取规则 | **【基线已定默认】** `ADR-0002` §2.7/§4.2：P1 首发只做手动添加 + 用户显式“记住这条”；自动提取独立 flag 后置（需隐私评审，结果可见/可删/带来源）；实现无记忆功能 | P1 按基线默认延后自动提取；产品/法务确认是否接受“首发无自动提取”，以及自动提取的触发/确认/额度/隐私规则 |
| C-17 | 记忆注入策略与“N”的定义 | FR-19：“开启时后续对话可注入相关记忆，助手消息显示‘参考 N 条记忆’”；上限建议 100 条 TBD；未说明注入全部还是检索相关子集；未明确是否对 BYOK/本地模型生效 | **【基线已定默认】** `ADR-0002` §2.7/§4.2：flag + 开关开启时，≤20 条全量注入；超过按相关性 + 最近更新，上限约 20 条 / 1200 字（可配置）；`memoryCount` 记录**实际注入条数**；记忆放在 `persona` 后、`style` 前；BYOK 记忆注入见 C-29 | 按基线默认实现；产品确认 20 条/1200 字阈值与 BYOK 注入范围；若认为“约束类记忆”应高于人设，需调整 `PromptAssembler` 块顺序（单点改动） |
| C-18 | 自建智能体“沿用全局回答风格”的边界 | FR-20：“沿用全局回答风格（默认开）”；“角色以自建智能体提示词为准；关闭时不使用全局风格；全局自定义指令不覆盖智能体提示词”；05 节表“人设与自定义指令：全局；自建可关闭‘沿用全局回答风格’” | **【基线已定】** `ADR-0002` §2.2/§2.6 与 `IMPLEMENTATION-BOUNDARIES` §3.1：`inheritPersona=false` 时整块跳过全局人设/指令/风格（与原型 `personaLabel` 一致）；`true` 时自建提示词优先（优先级 3），全局人设作为低优先级补充；实现无自建智能体/编排 | 按基线实现整块跳过；产品追认“关闭=跳过全局角色+指令+风格”，并确认与 PRD“全局自定义指令不覆盖自建提示词”的文案一致 |
| C-19 | 自建智能体绑定模型的存储与跨端语义 | FR-20：“绑定模型（当前可用内置/自有/本地模型）”“绑定模型只存 ID，不复制 Key”；同步建议“账号级”；未说明自有/本地模型 ID 仅设备本机时如何跨端 | **【基线已定】** `ADR-0002` §2.1/§2.6 与 `IMPLEMENTATION-BOUNDARIES` §3.2：存 `bound_model_id` + 展示用 `bound_model_label` 快照，不复制 Key；绑定内置→服务端内置对话；绑定自有/本地且当前设备可用→BYOK 直连；不存在/已删/跨设备→提示“模型不可用”，沿用当前模型、不改绑定；删除自建事务级联专属会话/消息；实现自有/本地模型元数据仅本机 | 按基线实现；产品确认跨设备绑定本机模型不可用时“沿用当前模型”可接受，且绑定 label 仅展示快照、不复制 Key |
| C-20 | P1 feature flag 与“入口/关键页需可演示” | Change Notes：“P1 用 feature flag 隔离”“P1 接口与入口用 feature flag 灰度，关闭时 v1.1 的 P0 仍完整可用”；同时“P1 入口和关键页先可演示，再决定是否全量”；PRD 08 节原型覆盖 P1 入口/关键页 | **【基线已定默认 + 产品口径】** `ADR-0002` §2.7/`IMPLEMENTATION-BOUNDARIES` §2.6：`GET /api/v1/config` 下发 flags，P1 默认 `false`；flag 关闭时接口 403 `FEATURE_DISABLED`，客户端隐藏或显示禁用入口；实现无 feature flag/P1 页面。**产品口径**：P1 保留入口与验收但延后，首版不交付 P1 完整功能 | 首版保留 P1 入口占位/“逐步开放”与验收映射；P1 完整功能在 flag 后置；需产品/QA 确认演示环境 flag 开启方式（demo/test 配置开、生产关） |
| C-21 | 提示词版本与回归评测集是否 v1.1 验收项 | Change Notes 架构影响：“新增 prompt 版本与回归评测集”；PRD FR/AC 未列独立条目，仅要求人设不弱化引用/拒答/安全 | **【基线已定】** `ADR-0002` §2.2/§4.2 与 `IMPLEMENTATION-BOUNDARIES` §3.1：引入 `PROMPT_ASSEMBLY_VERSION`，写入 `messages.meta.promptVersion` 与 `/api/v1/config`；改块文本/顺序必须递增版本并跑评测集（人设“不要引用”仍引用、文档无依据仍拒答、自建提示词无法越权、记忆关闭不注入）；实现无 prompt 版本/评测 | 纳入 P0-1/P0-3 必交；产品/架构确认评测集范围与评审流程（版本号/黄金用例） |
| C-22 | 真实 IAP / 验证码通道的上线时间 | FR-15/AC-C04 要求应用内购买、恢复购买、手机号/邮箱验证码 | 实现 IAP 移动端 mock + 服务端 mock/Apple/Google 协议；live 模式报错；短信/邮件 noop、非生产 `devCode` | 需产品/商业化/账号确认 v1.1 上线是否必须真实商店 SDK/凭据与短信邮件供应商；否则明确“验收用 mock，上线前补齐” |
| C-23 | 记忆默认开启的隐私合规 | FR-19：默认提供开关、初始开启；首次进入有明显说明；不用于训练；保留期/上限 TBD；Q8 建议上限 100、保留期/删除 SLA TBD | 实现无记忆；现有隐私页只写“默认不用于训练” | 需产品/法务确认默认开启是否满足目标市场合规（是否需要首次弹窗同意/可撤回）；记忆保留期、上限、删除 SLA、导出是否包含记忆 |
| C-24 | 外观“跟随系统”在移动端的实现前提 | FR-17：跟随系统/浅色/深色；系统模式随 OS 变化；无媒体查询回退浅色；启动页固定品牌深色封面 | **【基线已定实现方式】** `ADR-0002` §2.4：用 React Native `useColorScheme`/`Appearance` 监听 OS，取不到系统值回退 `light`；`app.json:8` 当前 `userInterfaceStyle: "light"` 必须改 `automatic`；启动页固定品牌封面不随主题；`StatusBar` 动态 | 按基线实现；启动页封面配色见 C-28（PRD 写“深色封面”而原型固定浅色品牌封面，需设计确认） |
| C-25 | “人设/快捷指令”账号级同步与未登录本机的冲突 | 05 节表：人设/快捷指令“账号级；未登录仅本机”；未说明登录时本机草稿与账号数据谁优先 | **【基线已定默认】** `ADR-0002` §4.2：账号为空 → 采纳游客本机人设/模板；账号非空 → 保留账号，本地留作草稿并提示；实现无同步；会话同步是“远端权威 + 本地保留未同步内容” | 按基线默认实现游客合并；产品/增长确认提示文案与是否允许游客长期使用本机个性化 |
| C-26 | 自建智能体是否允许附件/联网/研究文档能力 | FR-20/Change Notes：本版不支持工具与知识库；不提供工具选择、文件范围、联网策略；只能对话 | **【基线已定】** `ADR-0002` §2.6/§2.7 与 `IMPLEMENTATION-BOUNDARIES` §3.2：DB 不建能力字段，注册表硬编码 `{tools:false, knowledge:false, webSearch:false}`；请求带工具/知识库字段直接 400；自建只做通用对话，不提供文件范围/联网，不参与研究/文档任务；实现无自建智能体；现有 `ChatScreen` 对所有 `AgentId` 展示文件/联网 | 按基线硬编码关闭能力位；P1 UI 隐藏附件/联网/研究文档入口；服务端拒绝自建带附件/任务型调用 |
| C-27 | 文档/原型/PRD 对“MVP 版本”与范围的口径 | PRD v1.1 是待评审增量；Change Notes 说“0 破坏性变更”，但新增 4 页面/2 子域/主题系统 | **【基线已更新文档但未落到 60186e8】** 共享基线 `9c09567` 已更新 `README`/`ADR-0001`/`IMPLEMENTATION-BOUNDARIES` 并新增 `ADR-0002-personalization-v1.1.md`；但 `60186e8` 的文档仍是 v1.0，实现 UI 写 `MVP · 01`/`MVP v1.0`，原型升级浮层仍有超前权益 | 按第 3.6 节把基线文档合并进 `60186e8`（保留 Phase 2 事实）；统一版本号/UI 文案；产品/设计收敛原型超前权益 |
| C-28 | 启动页品牌封面配色 | FR-17/05 节/页面清单写“启动页固定品牌深色封面” | **【基线指出冲突，待设计确认】** `ADR-0002` §2.4：v1.1 原型 CSS 在 dark 模式下把启动页固定为品牌浅色封面（`#F6F2E8` 系）；共同约束是“不随明暗/主题色变化”；`60186e8` 启动页 `Screen dark` 为深色品牌封面 | **需产品/设计拍板**：固定深色封面还是固定浅色品牌封面；实现集中到 `brandCover` token，避免散落 |
| C-29 | 记忆是否对 BYOK/本地模型注入 | PRD 未区分内置/BYOK；FR-19 说开启时后续对话可注入相关记忆 | **【基线内部存在口径差】** `ADR-0002` §2.7 写“BYOK：登录后客户端缓存，直连请求时用共享组装函数注入；数据去向提示需说明记忆文本会随请求发往服务商”；但 §3.3 `P1-4` 又把“BYOK 记忆本地注入”列为增强项；`IMPLEMENTATION-BOUNDARIES` §8.3 第 2 步写“内置 + BYOK 注入”。实现无记忆，BYOK 无 system prompt | **需产品/架构确认**：P1 首发是否包含 BYOK 记忆注入；若包含需明确告知用户“记忆文本会发往自有服务商”，若延后需修订基线文档 |
| C-30 | 快捷指令点击后的插入方式 | FR-18：“点击插入输入框，不自动发送，用户可继续修改” | **【基线已给默认，原型不同】** `ADR-0002` §2.5/§4.2：空输入直接填入，非空建议追加到光标/末尾而非覆盖（原型为覆盖）；两者都不得自动发送；`60186e8` 无快捷指令 | 产品/设计确认“覆盖 vs 追加”；实现按确认结果，但必须不自动发送 |
| C-31 | 记忆在提示词优先级中的位置 | PRD 优先级列表（05 节/共享规则）未列记忆，只列安全→任务契约→自建→人设/指令→风格→用户输入 | **【基线已给默认，待产品确认】** `ADR-0002` §2.2/§4.2：记忆放在 `persona` 之后、`style` 之前，作为参考上下文，不覆盖任务契约；若产品认为“约束类记忆”应高于人设，可在 `PromptAssembler` 单点调整并回归 | 产品确认记忆（尤其约束类）是否应高于人设/指令；默认按基线 |
| C-32 | P1 记忆默认开启的合规与保留期 | FR-19：默认提供开关、初始开启；首次进入明显说明；不用于训练；保留期/上限 TBD；Q8 建议上限 100、保留期/删除 SLA TBD | **【基线给默认，法务待定】** `ADR-0002` §2.7/§4.2：默认开启 + 首次进入说明 + 可一键关闭；上限建议 100；保留期/删除 SLA 待法务；P1 首发手动 + 显式“记住这条”；实现无记忆 | 产品/法务确认首次说明/是否需要单独同意、上限 100、保留期与删除 SLA；P1 延后实施，但验收保留 |

### 4.2 需要产品确认的问题清单（按阻塞程度排序）

> 说明：共享基线 `9c09567` 已给多数问题默认口径；下表 `【基线已定】` 表示默认已写入 ADR-0002/IMPLEMENTATION-BOUNDARIES，产品只需追认或补充细节；`【仍待产品】` 表示基线未裁决或存在文档内部矛盾，需产品拍板。

| 编号 | 待确认问题 | 当前默认/建议 | 阻塞级别 | 建议责任方 |
|---|---|---|---|---|
| Q-01 | 自建智能体绑定模型不可用时，沿用“当前模型”（PRD/Change Notes）还是“YAI 极速”（原型）？ | **【基线已定】** 按 PRD/基线：沿用当前模型，提示“模型不可用”，不修改绑定、不阻断对话；请修正原型文案 | **阻塞 P1 / AC-D05（延后）** | 产品 |
| Q-02 | P1 feature flag 默认值与“入口/关键页可演示”如何同时满足？flag 关闭时 P1 入口隐藏还是展示“逐步开放”？ | **【基线默认 + 产品口径】** flags 默认 `false`（`GET /api/v1/config`），接口 403 `FEATURE_DISABLED`；产品口径 P1 保留入口与验收但延后；建议 demo/test 环境开 flag、生产关，首版入口显示“逐步开放/占位” | **阻塞 P1 演示方式（不阻塞首版 P0）** | 产品 + 架构 + QA |
| Q-03 | 记忆是否要求“从对话自动提取”？触发时机、是否需用户确认、是否消耗额度、如何保证完全可见？ | **【基线已定默认】** P1 首发只做手动添加 + 显式“记住这条”；自动提取独立 flag 后置（需隐私评审、结果可见/可删/带来源）；请产品/法务确认接受 | **阻塞 P1 范围（延后）** | 产品 + 架构 + 法务 |
| Q-04 | 记忆注入策略：注入全部（≤100）还是按相关性 top-k？“参考 N 条记忆”的 N 如何计数？是否对 BYOK/本地模型注入？ | **【基线已定默认】** ≤20 条全量；超过按相关性 + 最近更新，上限约 20 条 / 1200 字（可配置）；`memoryCount` = 实际注入条数；BYOK 注入见 Q-23 | **阻塞 P1 / AC-D04（延后）** | 产品 + 架构 |
| Q-05 | 自建智能体“沿用全局回答风格”关闭时，是否仍应用全局自定义指令？开关控制风格枚举还是整个人设层？ | **【基线已定】** `inheritPersona=false` 整块跳过全局人设/指令/风格；`true` 时自建提示词优先、全局人设低优先级补充；请产品追认与 PRD 文案一致 | **阻塞 P1 prompt 编排（延后）** | 产品 + 架构 |
| Q-06 | 自建智能体绑定模型只存 ID 还是可存 `source` 元数据？跨设备本机模型不可用时如何处理？删除智能体是否级联删除云端会话？ | **【基线已定】** 存 `bound_model_id` + 展示用 `bound_model_label`（不复制 Key）；跨端不可用按 Q-01 沿用当前模型；删除事务级联专属会话/消息（本地+云端）；请产品确认 label 快照可接受 | **阻塞 P1 数据模型（延后）** | 产品 + 架构 |
| Q-07 | 游客 1 次内置对话是否仅限通用助手？游客是否可使用本机个性化（人设/外观/快捷指令）？登录后游客对话是否必须合并？ | **【基线已定（个性化/合并部分）】** 游客 P0 个性化仅本机；登录后默认：账号空采纳游客本机人设/模板，账号非空保留账号并保留本地草稿提示；**【仍待产品】** 1 次内置对话是否仅限通用助手；游客对话登录后是否合并（PRD TBD） | **阻塞 P0 游客范围** | 产品 |
| Q-08 | BYOK/本地模型会话是否云同步？PRD 共享规则与 ADR/实现“仅本机”冲突 | **【仍待产品/法务】** 基线倾向 BYOK 设备直连/不经过服务端；建议维持“BYOK 仅本机 + 明确数据去向文案”，修订 PRD 共享规则；若要求同步，需单独评估隐私/合规与数据流向 | **阻塞 P0 数据边界** | 产品 + 法务 + 架构 |
| Q-09 | “删除全部本地数据”是否需同时删除云端会话/分享/订阅等账号数据？账号注销/删除 SLA 是否 v1.1 要求？ | **【仍待产品/法务】** 基线要求导出/删除覆盖人设/快捷指令/记忆/自建/外观，但未明确云端账号数据删除；建议明确“本地清除”与“账号数据删除”两个动作及 SLA | **阻塞 P0 隐私合规** | 产品 + 法务 |
| Q-10 | 图片输入是否 v1.1 P0 必做？支持哪些格式/大小/视觉模型？ | **【仍待产品】** 基线文档仍写通用支持“图片/文件”，但 `60186e8` 仅 PDF/Word/TXT；建议先确认上游视觉能力，否则 P0 只承诺文件、图片 P1 | **阻塞 P0 范围** | 产品 + 架构 |
| Q-11 | 通用助手“联网”是否必须真实检索？默认开还是关？ | **【仍待产品】** 基线未改通用联网实现；建议默认关（对齐 `AGENTS.webSearchDefault`）并明确是否接入搜索；不接则移除/禁用开关避免误导 | **阻塞 P0 / AC-C01** | 产品 + 架构 |
| Q-12 | 分享是否必须支持图片？“敏感信息”具体指什么、是否需要手动勾选/预览？ | **【仍待产品】** 基线保持分享白名单不变、图片分享待做；建议链接分享满足“或”；敏感信息先覆盖附件/文档引用，PRD 明确范围 | **不阻塞上线（建议确认）** | 产品 + 设计 |
| Q-13 | 未登录本机人设/快捷指令在登录后如何合并？账号级同步冲突策略（LWW vs 冲突提示）？ | **【基线已定默认】** 账号空→采纳游客本机人设/模板；账号非空→保留账号并保留本地草稿提示；账号级 `version/baseVersion`，冲突 409 返回当前值；P0 可服务端权威 + 最后写入 + 冲突提示；请产品确认提示文案 | **阻塞 P0 同步** | 产品 + 架构 |
| Q-14 | 4 个主题色的精确色值？默认是否从现有绿色迁移为朱砂？ | **【基线已定色值】** 朱砂 `#D94F2B/#E86A48`（默认）、松石 `#0D5C57/#7BC9C2`、靛蓝 `#2B5F8A/#9EC3E3`、琥珀 `#B97816/#E3A63B`；请设计确认从现有绿色迁移与 `brandCover` 封面（Q-21） | **阻塞 P0 视觉实现** | 设计 + 产品 |
| Q-15 | 记忆默认开启的合规要求：是否需要首次弹窗同意、保留期、上限、删除 SLA？ | **【基线默认 + 法务待定】** 默认开启 + 首次进入说明 + 可一键关闭；上限建议 100；保留期/删除 SLA 待法务；P1 延后但验收保留 | **阻塞 P1 合规（延后）** | 产品 + 法务 |
| Q-16 | 真实 IAP（App Store/Google Play SDK、凭据、沙箱）与短信/邮件验证码供应商的上线时间？ | **【仍待产品/商业化】** v1.1 验收可用 mock + devCode，但上线前必须补齐；明确“不可上线”门槛 | **阻塞生产上线（不阻塞原型验收）** | 商业化 + 账号 + 平台 |
| Q-17 | “重置演示”是否进入正式 App“我的”页？ | **【仍待产品】** 基线页面清单未取消；实现为本地重置并二次确认（或修订 PRD 为原型能力） | **不阻塞核心功能** | 产品 |
| Q-18 | 提示词版本管理与回归评测集是否 v1.1 必交？ | **【基线已定】** `PROMPT_ASSEMBLY_VERSION` 写入 `messages.meta` 与 `/api/v1/config`；改块文本/顺序必须递增版本并跑评测集（含人设冲突/自建越权/记忆关闭不注入）；纳入 P0 必交 | **不阻塞（已纳入 P0）** | 产品 + 架构 |
| Q-19 | 自建智能体是否完全禁用附件/联网/研究文档能力？UI 是否隐藏？服务端是否拒绝？ | **【基线已定】** DB 不建能力字段、注册表硬编码 `{tools:false,knowledge:false,webSearch:false}`；请求带工具/知识库字段 400；只做通用对话，不参与研究/文档；P1 UI 隐藏附件/联网 | **阻塞 P1 / AC-D05 硬门槛（延后）** | 产品 + 架构 |
| Q-20 | v1.1 版本标识、原型升级浮层文案（超额加油包/5GB/桌面远程）与 PRD 范围对齐 | **【仍待产品/设计】** 建议移除/标注原型超前权益；版本统一 v1.1；更新 README/关于页 | **不阻塞功能** | 产品 + 设计 |
| Q-21 | 启动页固定品牌封面用深色还是浅色？ | **【基线指出冲突，待设计拍板】** PRD 写“品牌深色封面”，v1.1 原型 dark 模式固定浅色品牌封面；共同约束是不随明暗/主题色变化；建议集中到 `brandCover` token | **阻塞 P0 视觉收尾** | 产品 + 设计 |
| Q-22 | 快捷指令点击后空输入/非空输入如何插入？ | **【基线默认，原型不同】** 空输入直接填入；非空建议追加到光标/末尾而非覆盖（原型为覆盖）；均不自动发送；请设计/产品确认 | **不阻塞 P0 功能** | 产品 + 设计 |
| Q-23 | P1 记忆是否对 BYOK/本地模型注入？ | **【基线内部口径不一致，待产品/架构】** ADR-0002 §2.7 写 BYOK 缓存后共享组装注入，§3.3 又把 BYOK 记忆注入列为增强；IMPLEMENTATION-BOUNDARIES §8.3 写“内置 + BYOK 注入”；若注入需明确告知记忆文本发往自有服务商 | **阻塞 P1 范围（延后）** | 产品 + 架构 + 隐私 |
| Q-24 | 记忆（尤其约束类）在提示词中的优先级是否高于人设/指令？ | **【基线默认，待产品确认】** 基线放在 `persona` 后、`style` 前，作为参考上下文、不覆盖任务契约；若产品认为约束类记忆应高于人设，可在 `PromptAssembler` 单点调整并回归 | **阻塞 P1 编排（延后）** | 产品 + 架构 |

---

## 5. 产品口径偏差清单与优先级重排

> 本节按产品口径回答：**PRD v1.1 要求但现有技术/架构无法原样实现的项**，统一给出「项 / 原因 / 建议替代」，并标明需要产品拍板的地方。随后按“**P0 个性化三项首版必交付、P1 保留入口和验收但延后**”重排优先级。

### 5.1 偏差清单（项 / 原因 / 建议替代）

| 编号 | 项（PRD v1.1 要求） | 原因（现有技术/架构为何不能原样实现） | 建议替代（产品口径） | 需产品拍板 |
|---|---|---|---|---|
| DV-01 | 启动页“固定品牌深色封面” | PRD 文字写深色封面，但 v1.1 原型 dark 模式固定为品牌浅色封面（`#F6F2E8` 系）；两者互斥，技术只能实现一个固定封面 | 抽一个 `brandCover` token，固定品牌封面、不随明暗/主题色变化；按设计稿二选一（建议以设计定稿为准） | **是（产品 + 设计）** |
| DV-02 | 人设“不能关闭引用、拒答与安全规则”且研究/文档结构不变 | LLM 提示词是概率性约束，无法仅靠“人设块”硬保证不越权；必须靠系统优先级 + 确定性后置校验 | `PromptAssembler` 把 `safety`/`task_contract` 设为不可覆盖块 + 研究 ≥5 来源/引用校验 + 文档无依据拒答/真实页码校验 + 冲突回归用例；UI 明示“任务型智能体保留结构” | **是（产品接受“确定性校验兜底”而非纯提示词保证）** |
| DV-03 | 人设/自建提示词/记忆对“所有模型”全局生效（含 BYOK/本地） | BYOK 设备端直连、不经过服务端，当前 `buildByokHistory` 只传 user/assistant、无 system prompt；服务端无法替 BYOK 注入 | 共享 `PromptAssembler` 在设备端直连前组装 system prompt（OpenAI 兼容 system 消息 / Anthropic `system` 字段）；不改变 BYOK 直连/不扣费/不复制 Key；研究/文档仍只走内置 | **是（确认 BYOK 注入方式与数据去向文案；P1 记忆是否随请求发往自有服务商见 C-29/Q-23）** |
| DV-04 | 记忆“来自对话”自动提取、且完全可见/无隐性记忆 | 自动提取需额外模型推理/触发/确认与隐私评审，当前无记忆管线；自动结果可能不可控，违反“不做不可见记忆” | P1 首发只做手动添加 + 用户显式“记住这条”（来源可标 `manual/edited`）；自动提取放独立 flag 后置，提取结果必须可见/可删/带来源 | **是（接受 P1 首发无自动提取）** |
| DV-05 | 记忆“注入相关记忆”且显示“参考 N 条记忆” | 当前技术栈无独立记忆向量检索/相关性服务；全量注入 100 条会膨胀 token 与成本 | 基线默认：≤20 条全量注入；超过按相关性 + 最近更新，上限约 20 条 / 1200 字（可配置）；`memoryCount` = 实际注入条数；关闭开关或 flag 关闭为 0 且不显示 | **是（确认阈值与“N”的口径）** |
| DV-06 | 自建智能体“账号级同步”且绑定“当前可用内置/自有/本地模型”、不复制 Key | 自有/本地模型配置与 Key 只在本机（Keychain/Keystore），不云同步；跨设备时本机模型 ID 必然不可用，无法做到“处处可用” | 只存 `bound_model_id` + 展示用 `bound_model_label`；绑定内置→服务端内置；自有/本地且本机可用→BYOK 直连；不可用→提示“模型不可用”、沿用当前模型、不改绑定、不阻断；不复制 Key | **是（接受跨设备回退当前模型）** |
| DV-07 | 会话文本云同步（PRD 共享规则未排除 BYOK） | BYOK 采用设备直连、不经过服务端；若同步文本需新增客户端上传路径与隐私告知；与当前“对话记录仅保存在本机”文案/架构冲突 | 建议保持 BYOK 仅本机，修订 PRD 明确“BYOK 例外”；若产品坚持跨端，则做“仅同步文本、Key 不出本机”的显式开关并补数据去向提示 | **是（产品 + 法务）** |
| DV-08 | 登录后游客对话可合并到账号（PRD `[Assumption, TBD]`） | 当前游客对话不落库、不建账号资产，无临时会话存储；合并需要游客本地/临时存储与登录后归属迁移 | 首版不做自动合并，登录前明确提示“游客对话不保存”；或后续做“登录后上传本机游客对话（需确认）” | **是** |
| DV-09 | “删除全部本地数据”与账号级数据归属 | 人设/快捷指令/记忆/自建智能体/会话为账号级服务端数据；本地删除+登出不能删除服务端数据，无法同时满足“删除全部数据”与“账号资产保留” | 拆分两个动作：①“清除本机数据”（保留账号）；②“删除账号/云端数据”（需二次确认与 SLA）；v1.1 至少扩展本地导出/删除覆盖新实体，云端删除按法务/产品定 | **是（产品 + 法务）** |
| DV-10 | 内置模型“图片/文件输入” | 当前上传/解析/索引管线仅支持 PDF/Word/TXT；图片需要图片上传、视觉模型能力与上游网关支持，不能承诺与文档同一链路 | P0 先交付文件输入；图片输入待确认上游视觉能力后单独立项（或仅特定内置模型支持，提示能力差异）；修订 PRD/实现边界“图片”表述 | **是** |
| DV-11 | 通用助手“可选联网” | 现有搜索/抓取/来源校验管线绑定研究助手；通用助手 `runGeneral` 未使用 `webSearch`，接入需补检索+引用+成本控制 | 若 P0 必做：复用 `YAI_SEARCH_MODE` 检索管线在 `runGeneral` 接入并返回来源；若不做：隐藏/禁用开关并标注“暂不支持”，统一默认值，避免误导 | **是** |
| DV-12 | 分享“只读链接或图片”、隐藏附件与敏感信息 | 当前分享是文本快照 + Web 只读页；图片需客户端渲染/截图；敏感信息自动识别（PII）不可靠且范围未定义 | 链接分享满足 PRD“或”；敏感信息先覆盖附件/文档引用开关（现有 `hideAttachments`）+ 分享前预览确认；图片分享/自动 PII 脱敏后续再评估 | **是（确认链接即可、敏感信息范围）** |
| DV-13 | 真实应用内购买与手机号/邮箱验证码 | 当前 IAP 移动端默认 mock，live 未打包商店 SDK；服务端已有 mock/Apple/Google 协议但缺真实凭据/沙箱；短信/邮件通道 noop、非生产用 `devCode` | 评审/联调用 mock + devCode；上线前必须接入真实商店 SDK/凭据与短信/邮件供应商；明确“mock 不可上线”门槛 | **是（商业化/账号确认上线时间与验收环境）** |
| DV-14 | 账号级同步“冲突提示” | 现有同步无 `version/baseVersion/409` 协议与冲突 UI；多端编辑可能覆盖 | 基线协议：`version` + `updatedAt` + `baseVersion`，冲突 `409 CONFLICT` 返回当前值；P0 先服务端权威 + 最后写入 + 冲突提示，复杂冲突 UI 后续打磨 | **是（确认首版冲突提示形态）** |
| DV-15 | 全局字号/主题作用于所有文本与控件 | React Native 无 CSS 继承/媒体查询；字号散落在各 `StyleSheet`，不能像 Web 一样全局级联 | 共享 `theme.ts` token + 移动端 `ThemeProvider/useTheme` + 统一 Text/控件封装；3 档应用字号 × 系统无障碍缩放；大字号弹性布局/最小高度；迁移现有 9 页面并做 3×4×3 视觉回归 | **是（设计接受统一组件/逐页面迁移方式）** |
| DV-16 | P1“入口/关键页可演示”与 flag 默认关闭 | 基线要求 flags 默认 `false`、接口 403 `FEATURE_DISABLED`；若全部隐藏则无法演示，若默认开启则违背灰度 | 保留 P1 入口占位/“逐步开放”与关键页演示壳；`GET /api/v1/config` 按环境下发 flags（demo/test 开、生产关）；首版不交付 P1 完整能力 | **是（产品/QA 确认演示环境）** |
| DV-17 | 自建智能体删除级联云端会话、模型删除标记“模型不可用” | 当前服务端只有按会话 ID 删除，无按 `user_id + agent_id` 级联；移动端删除模型只处理当前模型回退，不感知自建绑定 | 服务端事务内按 `user_id + agent_id` 删除自建智能体及专属会话/消息；移动端删除模型后只把绑定解析为“不可用”，不自动改绑定；属 P1 延后项 | **否（工程默认，按基线）** |
| DV-18 | 记忆默认开启、保留期/上限合规 | 默认开启涉及隐私同意；保留期/删除 SLA 法务未定；当前无记忆功能 | P1 首发默认开启 + 首次进入显著说明 + 一键关闭；上限建议 100；保留期/删除 SLA 由法务定；不做不可见记忆、不用于训练；P1 延后但验收保留 | **是（产品 + 法务）** |
| DV-19 | 记忆在提示词中的优先级 | PRD 优先级列表未列记忆；若放在人设前可能削弱人设，放在任务契约前会越权 | 基线默认放在 `persona` 之后、`style` 之前，作为参考上下文、不覆盖任务契约；若产品认为约束类记忆应高于人设，可在 `PromptAssembler` 单点调整并回归 | **是（产品确认）** |
| DV-20 | 快捷指令“点击插入输入框” | 原型为覆盖输入框；PRD 只要求“插入、不自动发送”，未定义空/非空行为 | 基线默认：空输入直接填入；非空追加到光标/末尾而非覆盖；两者都不自动发送；按设计/产品确认实现 | **是（产品 + 设计）** |
| DV-21 | P1 记忆/自建智能体范围与交付节奏 | 产品口径已明确：P0 个性化三项首版必交付；P1 保留入口和验收但延后；P1 全量实现会拉长首版并增加隐私/注册表/同步复杂度 | 首版只交付 P0 三项 + 入口/验收映射；P1 保留入口占位、契约/表/flag 预留、AC-D04/D05 验收清单；P1 完整实现/灰度放到后续版本，不阻塞首版 | **是（已按产品口径执行，需在 PRD/排期固化）** |

### 5.2 优先级重排（按产品口径）

| 优先级 | 范围 | 首版是否阻塞 | 验收 / 口径 |
|---|---|---|---|
| **P0-首版必交付** | v1.1 P0 个性化三项：**人设与自定义指令（FR-16）**、**外观主题与字号（FR-17）**、**快捷指令（FR-18）**；含支撑契约（`PromptAssembler`、主题 token、`messages.meta`、账号同步/version、导出/删除、入口/摘要卡/上下文条/快捷指令按钮/消息标记） | **是（首版必须交付）** | AC-D01、D02、D03、D06 + 原 17 条回归；B06/B07 硬门槛；主题 3 模式 × 4 主题色 × 3 字号视觉/截断；人设与任务契约冲突回归；首启 ≤3 次点击 / ≤60 秒 |
| **P0-基线缺口/生产闭环** | 通用助手联网真实生效或下线、内置图片输入决策/实现、重置演示、分享图片/敏感信息、会话云同步补齐、真实 IAP/短信邮件通道 | 部分阻塞首版范围/上线（按 Q-09–Q-16 决策） | 原 17 条中 B08、C01、C03、C04 的补强；生产上线门槛（真实商店/短信） |
| **P1-保留入口与验收，延后实施** | 记忆与偏好（FR-19/AC-D04）、用户自建智能体（FR-20/AC-D05）；保留入口占位/关键页演示壳、契约/表/flag 预留、`AgentRegistry`/`MemorySelector` 设计 | **否（不阻塞首版 P0 上线）** | AC-D04、D05 验收清单保留；P1 上线前仍须过 D04“关闭不删已有记忆”、D05“无工具/知识库”硬门槛；首版只做入口占位/flag 与验收映射，不交付完整能力 |
| **P2/后续** | 其余 v1.0 P1 项（桌面伴侣、知识空间、Projects、MCP、语音、Artifacts/Canvas、自动路由、超额加油包、Web 订阅） | 否 | 不在 v1.1 个性化范围，避免范围蔓延 |

**按产品口径的明确结论**：
1. **首版（v1.1 P0）只把“人设与自定义指令、外观主题与字号、快捷指令”三项作为必交付**，连同入口/摘要卡/上下文条/快捷指令按钮/消息标记（AC-D06）与 `PromptAssembler`、`messages.meta`、账号同步/version 等支撑契约一起上线；首版验收以 AC-D01–D03、D06 + 原 17 条回归为准。
2. **P1 记忆与自建智能体“保留入口和验收但延后”**：首版保留入口占位/“逐步开放”与 AC-D04/D05 验收映射，预留 `0007` 迁移、P1 表/接口/flag 设计与 `AgentRegistry`/`MemorySelector` 契约；**不把 P1 完整表/接口/注入/页面作为首版阻塞项**，待 P0 上线后按 flag 灰度实施，P1 上线前仍须过 D04/D05 硬门槛。
3. **偏差清单中标注“需产品拍板”的项**（DV-01、DV-02、DV-03、DV-04、DV-05、DV-06、DV-07、DV-08、DV-09、DV-10、DV-11、DV-12、DV-13、DV-14、DV-15、DV-16、DV-18、DV-19、DV-20、DV-21）需在首版开工前/对应功能开工前由产品确认；未确认项按基线默认推进并记录假设，不擅自扩大范围。

---

## 6. 按优先级的实现建议（缺失 P0 优先）

### 6.1 优先级总览

| 优先级 | 范围 | 首版是否阻塞 | 理由 |
|---|---|---|---|
| **P0-A（首版必交付）** | v1.1 P0 个性化三项：**人设与自定义指令、外观主题与字号、快捷指令**；含支撑契约（共享契约/主题 token/`PromptAssembler`/`messages.meta`/账号同步 `version`/导出删除/入口与消息标记） | **是** | 产品口径明确“P0 个性化三项首版必交付”；对应 AC-D01–D03、D06；当前为 0 实现；按团队基线 P0-1→P0-6 落地 |
| **P0-B（并行/紧随）** | 基线 P0 缺口：通用联网真实生效或下线、图片输入决策与实现、重置演示、分享图片/敏感信息、真实 IAP/短信通道、会话云同步补齐、文档升级到 v1.1 | 部分阻塞（按 Q 决策） | 属于 PRD v1.1 P0 范围或生产上线门槛；其中多项需先由 Q-07–Q-16 收敛 |
| **P1（保留入口与验收，延后实施）** | 记忆与偏好（FR-19/AC-D04）、用户自建智能体（FR-20/AC-D05）；保留入口占位/关键页演示壳、契约/表/flag 预留、`AgentRegistry`/`MemorySelector` 设计 | **否** | 产品口径明确“P1 保留入口和验收但延后”；不作为首版 P0 阻塞项；P1 上线前仍须过 D04/D05 硬门槛；完整实现按基线 P1-1→P1-4 后续灰度 |
| **P2/后续** | 其余 v1.0 P1 项（桌面伴侣、知识空间、Projects、MCP、语音、Artifacts/Canvas、自动路由、超额加油包、Web 订阅） | 否 | 不在 v1.1 个性化增量范围，避免范围蔓延 |

### 6.2 P0-A：v1.1 P0 个性化三项（首版必交付）实施拆解

> 本节严格按团队基线 `ADR-0002` §3.2 的 **P0-1 → P0-6** 顺序与 `IMPLEMENTATION-BOUNDARIES` §8.2 落地；**不另起技术栈**，复用 `60186e8` 的 Expo/React Native、Fastify、Zod、PostgreSQL 仓储、Next.js 只读页。P0 首版只交付人设、外观、快捷指令三项及其支撑契约；P1 入口/验收保留但延后（见 6.4）。

| 工作项 | 涉及 app / package | 前置依赖 | 关键交付与验收 |
|---|---|---|---|
| P0-1 共享契约与常量（先冻结再写页面） | `packages/shared`：新增 `src/personalization.ts`、`src/theme.ts`、`src/prompt.ts`、`src/agents.ts`、`src/config.ts`；更新 `src/chat.ts`（`message.started.meta`、`agentId` 预留、错误码 `FEATURE_DISABLED`/`LIMIT_EXCEEDED`/`CONFLICT`）、`src/models.ts`/`src/account.ts`/`src/share.ts`/`src/index.ts`；保留 `AGENTS`/`P1_AGENTS`/`getAgent`/`AgentId` 兼容导出 | 产品追认 Q-05/Q-14/Q-18/Q-19/Q-22；现有 `AGENTS`/`AgentId` 引用面（见 3.2 F-2） | 按基线常量/类型冻结：`Persona`（角色≤40/5 风格/指令≤500）、`Appearance`（`system/light/dark`、4 accent、3 font）、`QuickCommand`（标题≤20/内容≤500/4 scope/20 上限/4 预置）、`MemoryItem`/`CustomAgent`（先定义，P1 用）、`DEFAULT_APPEARANCE={system,persimmon,standard}`、`DEFAULT_PERSONA`；`PromptAssembler` 块顺序与 `PROMPT_ASSEMBLY_VERSION`；`config.ts` flags/limits/promptVersion；shared 单测 `test/personalization.test.ts`/`prompt.test.ts`/`theme.test.ts`；**保持 v1.0 旧数据默认值兼容** |
| P0-2 移动端主题系统（外观 P0，前端最重） | `apps/mobile`：新增 `src/theme/*`（ThemeProvider/tokens/持久化）；改 `src/theme.ts`、`App.tsx`、全部 `src/screens/*` 与 `src/components/*`、`app.json`、`src/storage/localStore.ts`、`src/core/types.ts`/`state.ts` | 工作项 P0-1 的 `theme.ts` 类型/调色板；Q-14/Q-21 设计确认 | 按基线 §2.4 语义 token（`bg.canvas/surface/subtle/strong`、`border.*`、`text.*`、`accent.*`、`status.*`）与 light/dark 色值；4 accent 默认朱砂；3 档字号 `0.88/1.0/1.12`；`useColorScheme`/`Appearance` 监听 OS，null 回退 `light`；`app.json` `userInterfaceStyle: "automatic"`；首帧前读取外观避免闪烁；状态栏/浮层/配置页统一；启动页固定品牌封面（`brandCover` token，配色待设计确认）；外观设备级持久化（独立 key 或 `AppState.appearance` 且不参与账号同步）；迁移现有 9 页面硬编码颜色/字号；大字号核心按钮/输入框不截断；3 模式 × 4 主题色 × 3 字号视觉回归 |
| P0-3 提示词编排接入（服务端 + BYOK） | `packages/shared`（`prompt.ts`）；`apps/server`：`agent-runtime.ts`、`modules/research/*`、`modules/documents/*`、`routes/chat.ts`；`apps/mobile`：`providers/directClient.ts`、`core/history.ts`、`useAppController.ts`、`packages/shared/src/byok.ts` | 工作项 P0-1、P0-2；Q-05；安全层设计 | `PromptAssembler` 接入 `AgentRuntime`：通用块来自共享组装器，研究/文档追加 `task_contract`/`task_context`（保留现有引用/拒答/结构）；BYOK 直连前调用同一 `assemblePrompt`，通过 system 通道注入（OpenAI 兼容 system 消息 / Anthropic `system` 字段）；`message.started.meta` 与 `messages.meta` 写 `personaLabel/promptVersion`（P1 预留 `memoryCount/customAgentId`）；块前后加约束语；确定性后置校验（研究 ≥5 来源/引用、文档无依据拒答）保留；补冲突回归（人设“不要引用”仍引用、文档“直接编”仍拒答） |
| P0-4 服务端持久化与接口 | `apps/server`：新增 `migrations/0006_v1_1_p0_personalization.sql`、仓储（`db/repositories/types.ts` + `postgres/*`）、`modules/personalization/*`、`modules/prompt/*`、`routes/personalization.ts`、`routes/config.ts`；更新 `app.ts`、`env.ts`、`.env.example` | 工作项 P0-1；复用现有 Postgres/Auth/`requireAuth`/`AppError`/`ERROR_CODES`；Q-13 冲突策略 | **基线 `0002` 在本分支重编号为 `0006`**：建 `user_personas`、`user_personalization_settings`（含 `templates_seeded`、P1 预留 `memory_enabled`）、`quick_commands`；`ALTER TABLE messages ADD COLUMN meta jsonb NOT NULL DEFAULT '{}'`；索引 `(user_id, deleted_at, sort_order)`、`(user_id, updated_at)`；实现 `/api/v1/config`、`GET/PUT /api/v1/personalization/persona`、`GET/POST/PATCH/DELETE /api/v1/personalization/quick-commands`；首次 GET 事务内播种 4 条预置并置 `templates_seeded=true`（幂等、删除不复活）；`version`/`baseVersion` 冲突 409 `CONFLICT`；上限 20 事务锁 `SELECT ... FOR UPDATE`；strict schema/归属校验；导出/删除范围扩展；P1 表/接口/flag 留到 `0007` 与 6.4，不在 P0 迁移建 P1 表（`memory_enabled` 字段按基线可先建） |
| P0-5 移动端个性化页面与入口 | `apps/mobile`：新增 `src/screens/PersonalizationScreen.tsx`、`PersonaScreen.tsx`、`src/personalization/*`；改 `App.tsx`、`useAppController.ts`、`LaunchScreen.tsx`、`MeScreen.tsx`、`ChatScreen.tsx`、`MessageItem.tsx`、`sheets.tsx`、`ui.tsx`、`serverClient.ts`、`sync.ts`、`export.ts` | 工作项 P0-2/P0-3/P0-4；登录/游客（已有）；Q-13 | 不新增底部 Tab；入口：启动页右上“个性化”+ 信任区“设置人设”、我的页“个性化”摘要卡、对话上下文条人设/记忆入口、输入框左侧快捷指令按钮；页面：Hub（人设摘要/外观/快捷指令/P1 入口占位）、人设页（角色/5 风格/指令/示例/恢复默认/保存/字段错误/草稿保留/不半保存）、外观（Hub 内）、快捷指令管理（新建/编辑/删除确认/作用域/20 上限/重复标题提示/空态）；消息底部“人设：…”（P1 预留“参考 N 条记忆”）；快捷指令浮层按当前智能体过滤（自建只见 `all`），点击插入不自动发送（空填入/非空追加按 Q-22）；游客本地模式 + 登录同步/冲突提示；P1 入口保留占位/“逐步开放” |
| P0-6 回归与验收 | 全仓（shared/server/mobile/web） | 工作项 P0-1–P0-5 | AC-D01–D03、D06 + 原 17 条回归；主题 3 模式 × 4 主题色 × 3 字号视觉/截断/深色对比度；人设与任务契约冲突回归；首启不强制个性化、默认 YAI 极速、≤3 次点击/≤60 秒；`pnpm check`/`pnpm build`；真机/模拟器验收清单；P1 不阻塞首版 |
| P0-7 文档与版本合并（支撑） | `README.md`、`docs/ADR-0001-architecture.md`、`docs/ADR-0002-personalization-v1.1.md`、`docs/IMPLEMENTATION-BOUNDARIES.md`、`docs/MOBILE-APP.md` | 工作项 P0-1–P0-6；基线 `9c09567` 文档 | 把基线 4 份文档合并进 `60186e8`（保留 Phase 2 事实），不新建 `ADR-0003`（直接采用基线 `ADR-0002-personalization-v1.1.md`）；更新迁移编号 `0006/0007`、23 条 AC、`README` 51→55 与补 `0005`、版本 v1.1、P1 延后口径、测试计数；补 `MOBILE-APP` v1.1 章节 |

### 6.3 P0-B：基线 P0 缺口与生产闭环

| 工作项 | 涉及 app / package | 前置依赖 | 建议 |
|---|---|---|---|
| 通用助手联网真实生效（或下线开关） | `apps/server`（`agent-runtime.ts`、research/search provider 复用）、`apps/mobile`（`ChatScreen.tsx`、`state.ts`、`shared/src/chat.ts`） | Q-11；现有 `YAI_SEARCH_MODE`/搜索 provider（`modules/research`） | 若要求 P0：在 `runGeneral` 中对 `webSearch=true` 执行检索并把来源注入 system/回答、返回 `sources`；若不做：隐藏或标注“暂不支持”，并统一 `AGENTS.webSearchDefault` 与移动端默认值，避免 AC-C01 误判 |
| 内置模型图片输入 | `packages/shared/src/documents.ts`、`apps/server`（uploads/documents/agent-runtime/upstream gateway）、`apps/mobile`（ChatScreen、attachmentService、ConfigScreen 提示）、`apps/web`（分享/产物如涉及） | Q-10；上游模型视觉能力；20MB/格式策略 | 若 P0：新增图片 MIME/扩展名白名单、上传/存储、按模型能力路由（或明确仅内置视觉模型支持）、移动端图片选择器、预览/引用；若延后：修订 PRD 与 `docs/IMPLEMENTATION-BOUNDARIES.md:242` 的“图片”表述 |
| “重置演示”入口 | `apps/mobile`：`MeScreen.tsx`、`useAppController.ts`、`state.ts`、`localStore.ts` | Q-17 | 若要求：本地重置当前模型/会话/个性化/演示数据并二次确认（保留账号登录态或按产品定义）；否则修订 PRD 为原型能力 |
| 分享图片与敏感信息 | `apps/server`（shares）、`apps/mobile`（ShareSheet/导出）、`apps/web` | Q-12 | 若要求：移动端把分享内容渲染为图片（如 view-shot 或本地生成）并保存相册；扩展 `CreateShareRequestSchema`/快照白名单；敏感信息明确范围（附件/文档引用/手机号邮箱/文件名等）并做预览确认 |
| 会话云同步补齐 | `apps/mobile`（`useAppController.ts`、`sync.ts`、`serverClient.ts`）、`apps/server`（sessions 已有 CRUD） | Q-08/Q-09；已有 `POST/PATCH/DELETE /sessions` 客户端方法未在 controller 调用 | 至少补齐：会话新建/改名/删除/清空与云端同步；删除/清空需确认；BYOK 是否同步按 Q-08 决策；避免“云端已删但本机仍在/本机删了云端仍在”的不一致；注意 `serverClient` 已有方法但未接入（`serverClient.ts:288-327`） |
| 真实 IAP / 短信邮件通道 | `apps/mobile/src/services/iapService.ts`、`apps/mobile/src/config/iap.ts`、`apps/server/src/modules/subscriptions/*`、`apps/server/src/modules/auth/*`、`apps/server/src/env.ts` | Q-16；商店/供应商凭据 | 接入真实商店 SDK（expo-iap/StoreKit/Play Billing）与商品配置；Apple 迁移 App Store Server API + JWS 建议；Google 服务账号令牌/退款通知；短信/邮件供应商替换 noop；生产关闭 `devCode`；保留 mock 模式供测试 |
| 文档与版本一致性 | 同 6.2 P0-7 | — | 合并基线 `9c09567` 的 README/ADR-0001/ADR-0002-personalization-v1.1/IMPLEMENTATION-BOUNDARIES 到 `60186e8`；修正 README 51→55、migrations 补 0005 并顺延 0006/0007、版本 v1.1、PRD 引用 v1.1；更新 `IMPLEMENTATION-BOUNDARIES` 为 23 AC；C03/C04 标注部分实现边界；`MOBILE-APP` 补 v1.1 |

### 6.4 P1：记忆与用户自建智能体（保留入口与验收，延后实施）

> **产品口径**：P1 记忆与自建智能体 **保留入口与验收（AC-D04/D05）但延后实施**；首版不交付 P1 完整表/接口/注入/页面，不阻塞 v1.1 P0 上线。以下按基线 `ADR-0002` §3.3 的 P1-1→P1-4 规划，作为后续版本 backlog 与首版预留项；首版只做入口占位/“逐步开放”、契约/flag 预留与验收映射。P1 上线前仍须过 D04“关闭不删已有记忆”、D05“无工具/知识库”硬门槛。

| 工作项（延后实施） | 涉及 app / package | 前置依赖 | 关键交付与验收（P1 上线时） |
|---|---|---|---|
| P1-1 注册表扩展 + flags | `packages/shared`（`config.ts` flags、`agents.ts` 注册表、`chat.ts`/`account.ts` 放宽 `agentId`）、`apps/server`（`agent-registry.ts`、`env.ts`、`routes/config.ts`）、`apps/mobile`（`config/*`、入口占位/flag） | P0-1 契约预留；Q-02/Q-19；基线 flags 默认 `false` | `GET /api/v1/config` 下发 `{flags:{memory,customAgents},limits,promptVersion}`；P1 接口 flag 关闭返回 403 `FEATURE_DISABLED`；首版保留 P1 入口占位/“逐步开放”；`AgentRegistry` 支持 `ca_<uuid>`、归属校验、能力硬编码 `{tools:false,knowledge:false,webSearch:false}`；`agentId` 放宽为字符串 + 注册表，官方 ID 兼容 |
| P1-2 记忆最小闭环 | `packages/shared`（`MemoryItem`/`MemorySelector`）、`apps/server`（新增 `migrations/0007_v1_1_p1_personalization.sql`、`memories` 仓储/服务、`routes/personalization.ts`/`memories.ts`）、`apps/mobile`（`MemoryScreen`/入口占位、`serverClient.ts`、`state.ts`） | P0 完成；P1-1 flags；登录鉴权；Q-03/Q-04/Q-23/Q-24 | **基线 `0003` 在本分支重编号为 `0007`**：建 `memories(id,user_id,text≤200,tag,source,source_ref,created_at,updated_at,deleted_at)`；`GET/PATCH /api/v1/personalization/settings`（`memoryEnabled` 默认 true，关闭不删已有）；`GET/POST /api/v1/memories`；`PATCH/DELETE /api/v1/memories/:id`（软删除）；`DELETE /api/v1/memories?confirm=true`（清空需确认）；上限 100 事务锁；`MemorySelector` 共享（≤20 全量，超过相关性+最近更新约 20 条/1200 字）；内置注入 + `memoryCount` 实际注入条数；消息显示“参考 N 条记忆”；关闭不新增/不注入/已有保留；导出/删除覆盖；P1 首发手动 + 显式“记住这条”，自动提取独立 flag 后置；BYOK 记忆注入按 Q-23 确认（若做需告知发往自有服务商） |
| P1-3 自建智能体闭环 | `packages/shared`（`CustomAgent`、注册表）、`apps/server`（`custom_agents` 仓储/服务、`routes/custom-agents.ts`、`agent-runtime.ts`）、`apps/mobile`（`CustomAgentScreen`、`AgentsScreen`“我的智能体”、`AgentPickerSheet`、`ModelsScreen`、`useAppController`） | P0 完成；P1-1；Q-01/Q-06/Q-19 | 建 `custom_agents(id ca_ 前缀,user_id,name≤20,avatar_icon 5 选 1,prompt≤500,bound_model_id,bound_model_label,inherit_persona default true,created_at,updated_at,deleted_at)`；无 tools/knowledge 字段；`GET/POST/PATCH/DELETE /api/v1/custom-agents`；上限 10 事务锁；名称/提示词必填；不复制 Key；删除事务级联专属会话/消息；当前智能体回退 `general`；选择自建带入绑定模型（内置→服务端；自有/本地且可用→BYOK；不可用→提示“模型不可用”沿用当前模型、不改绑定）；`inheritPersona=false` 整块跳过全局人设/指令/风格；仅通用对话，拒绝附件/联网/研究文档；UI 明确无工具/知识库；AC-D05 硬门槛 |
| P1-4 增强（后置） | `apps/server` + `apps/mobile` + `packages/shared` | P1-2/P1-3；隐私评审 | BYOK 记忆本地注入（按 Q-23）、自动记忆提取独立 flag（结果可见/可删/带来源）、多端冲突 UI 打磨、评测集扩充；AC-D04/D05 真机验收与硬门槛复验 |

### 6.5 依赖关系

```
产品确认（Q-01..Q-24，含偏差清单 DV-01..DV-21）
        │
        ▼
P0-1 packages/shared 契约/常量（personalization / theme / prompt / agents / config / chat.meta）
        ├──► P0-2 apps/mobile 主题系统（外观 P0，可独立先行；token/Provider/设备持久化）
        │           └──► P0-5 个性化 Hub/人设页/外观/入口
        ├──► P0-3 统一 PromptAssembler（server AgentRuntime + mobile BYOK system prompt）
        │           └──► 消息 meta（message.started.meta / messages.meta）
        ├──► P0-4 apps/server 迁移 0006（P0 表 + messages.meta）+ persona/quick-commands/config 接口
        │           └──► P0-5 账号同步/version/冲突提示（mobile ServerClient/sync）
        └──► P0-5 移动端入口/摘要卡/上下文条/快捷指令按钮/消息标记（AC-D06）
                    │
                    ▼
P0-6 回归：AC-D01–D03、D06 + 原 17 条 + 主题 3×4×3 + 冲突回归

【P1 保留入口与验收，延后实施（不阻塞首版）】
P1-1 注册表扩展 + flags（默认 false；GET /api/v1/config）
   ├──► P1-2 迁移 0007 + memories + MemorySelector + 记忆页/注入（AC-D04）
   └──► P1-3 迁移 0007 + custom_agents + AgentRegistry + 自建页/绑定回退（AC-D05）
              └──► P1-4 BYOK 记忆注入/自动提取/冲突 UI/评测扩充（后置）
```

**关键依赖说明**：
- `packages/shared` 是唯一被三端共享的契约层，必须先扩展类型/schema/默认值，再改 `apps/server` 与 `apps/mobile`；否则会出现 strict schema 400/编译失败。基线 `ADR-0002` §4.3 要求“先冻结共享契约，再做页面”。
- **主题系统与后端解耦**，可立即开工；但它会触及所有移动端屏幕/组件的样式与字号，建议先建立 token/Provider，再逐个迁移，避免与功能开发冲突；启动页封面配色需 Q-21 设计确认。
- **PromptAssembler 必须同时服务内置（服务端）与 BYOK/本地（设备端）**：当前 `streamByokChat` 支持 system 消息但无人传；只做服务端会导致“人设对自有模型不生效”，不满足 FR-16 的“全局作用于所有官方智能体”。按基线把“安全/通用契约/人设/风格”的纯函数编排放到 `packages/shared`，服务端只追加 `task_contract`/`task_context`，移动端直连前调用同一函数。
- **P0 的 `agentId` 只需预留、P1 才放宽**：基线 `ADR-0002` §3.2 要求 P0-1 在 `chat.ts` 预留 `agentId`/`message.started.meta`，但自建智能体注册表/`ca_<uuid>` 是 P1-1；P0 不得因为 P1 延迟而阻塞，但 schema/兼容设计要一次冻结，避免后续改协议。
- **自建智能体是跨层改动**：`AgentId` 枚举同时被 `shared/chat.ts`、`shared/account.ts`、服务端 `conversation.service.ts`/`repositories`/`agent-runtime.ts`、移动端 `state.ts`/`sync.ts`/`export.ts`/`AgentsScreen`/`sheets.tsx` 使用；P1 实施时必须先完成注册表扩展与旧数据兼容，再上 UI/API，否则会话归属、同步、导出、选择器都会出现类型/运行时错误。
- **记忆与自建智能体均依赖 feature flag**：基线 flags 默认 `false`、接口 403 `FEATURE_DISABLED`；产品口径 P1 保留入口占位与验收但延后，首版只预留 flag/入口/关键页演示壳，不交付完整 P1；演示环境 flag 由 `/api/v1/config` 按环境开启（Q-02）。
- **消息标记（人设/记忆）依赖消息契约/DB/SSE/同步/导出/分享的联动**：若只改 UI 不改消息快照，刷新/跨设备/导出后标记会丢失或随当前人设变化，违反“已有消息不改写”；分享快照白名单保持不变，不把 meta 带进分享。
- **账号同步冲突策略**（Q-13）影响 `sync.ts` 合并逻辑与 `serverClient` 接口设计；按基线 `version/baseVersion/409 CONFLICT` + 软删除实现，P0 先 LWW/冲突提示。
- **Web 只读页**按基线不改：不读取用户主题/人设/记忆，不新增编辑/对话/登录；只有分享图片/敏感信息需求确认后才涉及（Q-12）。

### 6.6 建议落地顺序与验收门槛

1. **先定产品决策**：至少收敛偏差清单中需拍板的项（DV-01–DV-21，尤其 DV-01/DV-02/DV-03/DV-07/DV-09/DV-10/DV-11/DV-13/DV-14）与 Q-01–Q-24；未定项按基线默认推进并记录假设。
2. **按基线建立共享契约（P0-1）**：`packages/shared/src/personalization.ts`、`theme.ts`、`prompt.ts`、`agents.ts`、`config.ts`、`chat.ts`（meta/错误码/agentId 预留）；不新建 `ADR-0003`，直接采用团队基线 `docs/ADR-0002-personalization-v1.1.md`，并将其与 `ADR-0001`/`IMPLEMENTATION-BOUNDARIES`/`README` 合并进 `60186e8` 文档（保留 Phase 2 事实，迁移编号改 `0006/0007`）。
3. **主题系统先行（P0-2）**：按基线 token/调色板/4 accent/3 字号 + `ThemeProvider` + `app.json automatic` + 设备级持久化；迁移现有 9 页面/组件；补 3×4×3 视觉/截断/深色对比度回归；启动页固定品牌封面（配色按 Q-21）。
4. **PromptAssembler 双平面接入（P0-3）**：共享组装器 → 服务端 `AgentRuntime`（通用/研究/文档）与移动端 `directClient`（BYOK/本地）共用；写 `message.started.meta`/`messages.meta`；保留确定性引用/拒答校验；补冲突回归。
5. **服务端持久化与接口（P0-4）**：新增 `0006_v1_1_p0_personalization.sql`（基线 0002 重编号）；复用 Postgres 仓储/认证/错误信封；实现 `/api/v1/config`、`/api/v1/personalization/persona`、`/api/v1/personalization/quick-commands`；预置播种一次、`version/baseVersion/409`、上限锁、导出/删除扩展；P1 表/接口留 `0007` 与 flag。
6. **移动端 P0 页面与入口（P0-5）**：Hub、人设页、外观（Hub 内）、快捷指令管理/浮层；启动页/我的页/对话页入口与消息标记；游客本机模式 + 登录同步；P1 入口保留占位/“逐步开放”；不新增底部 Tab。
7. **P0 验收（P0-6）**：AC-D01–D03、D06 + 原 17 条回归；B06/B07 硬门槛；主题 3×4×3；人设冲突；首启 ≤3 次点击/≤60 秒；`pnpm check`/`pnpm build`；真机/模拟器验收。
8. **基线 P0 缺口并行**：按 Q 决策处理通用联网、图片输入、重置演示、分享图片/敏感信息、会话同步补齐、真实 IAP/短信通道；更新文档。
9. **P1 延后实施（保留入口与验收）**：首版只保留 P1 入口占位/关键页演示壳、`0007` 迁移/flag/注册表/`MemorySelector` 设计、AC-D04/D05 验收映射；后续按 P1-1→P1-4 灰度实施，P1 上线前过 D04/D05 硬门槛（关闭不删已有记忆、无工具/知识库、不复制 Key）。
10. **验收与发布**：全仓 `pnpm check`、`pnpm build`、真机/模拟器验收、暗色/大字号视觉回归、真实商店/短信凭据联调；文档与版本号更新到 v1.1（合并基线文档，修正 README 51→55、补 0005、迁移 0006/0007、23 条 AC、P1 延后口径）。

---

## 7. 附录：关键证据索引（`60186e8` + 共享基线 `9c09567`）

| 主题 | 文件 / 位置 | 说明 |
|---|---|---|
| 静态主题 | `apps/mobile/src/theme.ts:1-20` | 仅静态浅色 `colors`、radius、spacing；无 token/主题上下文 |
| 浅色锁定 | `apps/mobile/app.json:8` | `"userInterfaceStyle": "light"` |
| 状态模型 | `apps/mobile/src/core/types.ts:68-76` | `AppState` 无 persona/appearance/templates/memories/customAgents |
| 默认状态/归一化 | `apps/mobile/src/core/state.ts:67-84,287-375` | 仅现有模型/会话/文档/额度；无个性化默认值与旧数据迁移 |
| 模型删除回退 | `apps/mobile/src/core/state.ts:747-766` | 仅当前模型回退 `builtin-fast`；无自建智能体绑定感知 |
| 移动端导航 | `apps/mobile/App.tsx:26-31,51-55`；`src/hooks/useAppController.ts:95-96` | 固定 4 Tab + 5 屏幕 + ledger/shares 子页；无个性化/记忆/自建智能体页面 |
| 启动页 | `apps/mobile/src/screens/LaunchScreen.tsx:44-105` | 无个性化/设置人设入口；徽标 `MVP · 01` |
| 我的页 | `apps/mobile/src/screens/MeScreen.tsx:40-64,146-195` | 无个性化摘要卡/重置演示；版本文案 `MVP v1.0` |
| 对话页 | `apps/mobile/src/screens/ChatScreen.tsx:22-34,90-128,282-344` | 硬编码推荐任务；无快捷指令按钮/人设记忆入口/图片输入；通用联网仅 UI |
| 消息渲染 | `apps/mobile/src/components/MessageItem.tsx:229-247` | 仅模型/额度/停止/拒答标记；无人设/记忆标记 |
| 智能体页/选择器 | `apps/mobile/src/screens/AgentsScreen.tsx:17-84`；`src/components/sheets.tsx:100-132` | 仅官方 3 个 + 写作 P1；无我的智能体分组/创建 |
| 模型页/配置页 | `apps/mobile/src/screens/ModelsScreen.tsx:92-149`；`ConfigScreen.tsx:47-124,150-264` | 基线 BYOK 完整；无自建绑定不可用状态 |
| BYOK 历史/流式 | `apps/mobile/src/core/history.ts:6-21`；`packages/shared/src/byok.ts:346-367,434-470` | BYOK 历史仅 user/assistant，无 system prompt；`streamByokChat` 支持 system 但未使用 |
| 服务端 prompt | `apps/server/src/modules/agents/agent-runtime.ts:61-62,131-194` | 固定 `GENERAL_SYSTEM_PROMPT`；`runGeneral` 未使用 `webSearch` |
| 服务端对话入口 | `apps/server/src/routes/chat.ts:58-114,138-146` | strict `BuiltinChatRequestSchema`；无个性化字段；游客限制 general |
| 服务端路由注册 | `apps/server/src/app.ts:213-233` | 无 personalization 路由 |
| 服务端目录/额度 | `apps/server/src/routes/catalog.ts:22-63` | 仅模型/智能体/额度/流水 |
| 服务端会话 | `apps/server/src/modules/conversations/conversation.service.ts:65-91,111-208`；`routes/sessions.ts:72-134` | 会话 CRUD/分页；`agentId` 类型为 `AgentId` 枚举 |
| 数据迁移 | `apps/server/migrations/0001_init.sql:22-48`；`0001`–`0005` | `sessions.agent_id text`、`messages` 无个性化标记；无个性化表 |
| 上传/文档类型 | `packages/shared/src/documents.ts:9-20`；`apps/server/src/routes/uploads.ts:24-44`；`apps/server/src/app.ts:95-102` | 仅 PDF/Word/TXT；无图片 MIME/解析 |
| 分享契约/路由 | `packages/shared/src/share.ts:16-35`；`apps/server/src/routes/shares.ts:24-74`；`apps/web/app/s/[token]/page.tsx:26-120` | 只读链接/隐藏附件/撤销；无图片分享；`hideAttachments` 白名单 |
| 认证/游客/IAP | `packages/shared/src/auth.ts`；`apps/server/src/modules/guest/guest.service.ts`；`apps/server/src/modules/subscriptions/*`；`apps/mobile/src/services/iapService.ts:52-107` | 验证码登录/游客 1 次/mock IAP/恢复购买；真实通道待接 |
| 会话同步 | `apps/mobile/src/hooks/useAppController.ts:383-495`；`src/core/sync.ts:258-263`；`src/api/serverClient.ts:288-327` | 拉取/合并；`serverClient` 有 CRUD 方法但 controller 未调用创建/改名/删除 |
| 导出/删除 | `apps/mobile/src/core/export.ts:86-128`；`useAppController.ts:1628-1685` | 本机导出/删除；不含 Key；不含云端删除 |
| 文档口径 | `README.md:10,48,96,151`；`docs/MOBILE-APP.md:4,8-20,142-145`；`docs/IMPLEMENTATION-BOUNDARIES.md:3-4,242,267-305`；`docs/ADR-0001-architecture.md:5-6,17-21` | 均为 v1.0/Phase 2；缺 v1.1 FR/AC/表/接口/主题/flag；存在 51 vs 55、0005 漏列、“图片”表述等漂移 |
| 共享基线 v1.1 架构 | `/home/trae/yai-agent/scaffold/YAI-Agent/docs/ADR-0002-personalization-v1.1.md`（`9c09567`）§0（四项契约）、§2.1（数据模型/迁移）、§2.2（PromptAssembler/优先级/版本/评测）、§2.3（接口）、§2.4（主题 token/4 accent/3 字号/启动页封面冲突）、§2.5（快捷指令）、§2.6（注册表）、§2.7（P1 预留）、§3.2（P0-1–P0-6）、§3.3（P1-1–P1-4）、§4.2（待决策默认） | 团队架构基线；以 `e77799c` 为代码基线编写；落到 `60186e8` 需按第 3 节重编号迁移、复用已有认证/Postgres/移动端/AGENTS |
| 共享基线边界/验收 | `/home/trae/yai-agent/scaffold/YAI-Agent/docs/IMPLEMENTATION-BOUNDARIES.md`（`9c09567`）§2.6（个性化接口）、§3.1（提示词/人设编排）、§3.2（注册表）、§4（v1.1 红线）、§5（23 条 AC：原 17 + AC-D01–D06）、§8.2/§8.3（P0/P1 DoD） | 明确 `FEATURE_DISABLED`/`LIMIT_EXCEEDED`/`CONFLICT`、`/api/v1/config`、P1 flag 默认 false、硬门槛 B06/B07/D04/D05 |
| 共享基线 ADR-0001/README | `/home/trae/yai-agent/scaffold/YAI-Agent/docs/ADR-0001-architecture.md`（`9c09567`）§5 数据模型（v1.1 新增表）、§7 待决（Q7/Q8）、§8 v1.1 修订摘要；`README.md` 当前状态/文档列表 | 技术栈与双平面边界不变；`README` 已更新到 v1.1 架构评估；合并到 `60186e8` 时保留 Phase 2 事实与测试数 |

---

## 8. 结论

- **范围覆盖结论**：`60186e8` 已把 v1.0 的“两条模型主线 + 研究/文档任务 + 账号/额度/分享/登录/游客/Pro(mock)”做到可运行、可测试，基线 17 条 AC 中 13 条已实现、4 条部分实现；但 **PRD v1.1 的个性化全局层（FR-16–18）与 P1 子域（FR-19–20）没有任何实现**，4 个新增页面/子页、所有入口与标记、主题系统、prompt assembly、个性化数据模型/接口/同步/feature flag 全部缺失，AC-D01–D05 缺失、AC-D06 不通过。
- **团队 v1.1 架构基线结论**：共享基线 `9c09567` 已给出四项冻结契约（`PromptAssembler` + 版本、`AgentRegistry`/`agentId`、SSE/messages `meta`、账号级 `version`/冲突/软删除同步）、P0/P1 数据模型、P0-1→P0-6 实施顺序与 23 条 AC；它基于 `e77799c` 编写，落到 `60186e8` 必须复用现有 Expo/Fastify/Postgres/Next/shared 技术栈，并做迁移重编号（`0002/0003` → `0006/0007`）、已有认证/仓储/移动端页面/`AGENTS` 目录适配与文档合并，**不另起技术栈**（详见第 3 节）。
- **产品口径结论**：首版必交付 P0 个性化三项（人设与自定义指令、外观主题与字号、快捷指令）及入口/标记（AC-D01–D03、D06 + 原 17 条回归）；P1 记忆与自建智能体保留入口与验收（AC-D04/D05）但延后实施，不阻塞首版；偏差清单（第 5 节，DV-01–DV-21）中需产品拍板的项须在对应功能开工前确认，未定项按基线默认推进并记录假设。
- **建议决策**：先由产品收敛第 4 节 Q-01–Q-24 与第 5 节 DV-01–DV-21（尤其 Q-05/Q-07/Q-08/Q-09/Q-10/Q-11/Q-13/Q-14/Q-19/Q-21 与 DV-01/DV-02/DV-03/DV-07/DV-09/DV-10/DV-11/DV-13/DV-14），再按第 3/6 节基线 P0-1→P0-6 实施首版，同时并行处理基线 P0 缺口与生产通道；P1 只保留入口占位/验收映射，后续按 flag 灰度。文档（README、MOBILE-APP、IMPLEMENTATION-BOUNDARIES、ADR-0001、ADR-0002-personalization-v1.1）需合并进 `60186e8` 并与 v1.1 同步，否则会继续出现“文档写 v1.0、PRD 已到 v1.1”的验收歧义。
