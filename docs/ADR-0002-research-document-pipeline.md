# ADR-0002：真实研究检索与文档管线（Phase 2 第 3 项）

- 状态：已实施（2026-12-25，待架构师评审确认）
- 决策人：全栈开发工程师
- 依据：`ADR-0001` 第 3、4、5、7 节，`IMPLEMENTATION-BOUNDARIES` 第 5 节 A04 / A05 与第 8 节第 3 项
- 适用范围：服务端研究助手 / 文档助手的真实管线（替换脚手架静态 Mock），以及附件上传、解析、pgvector 检索与产物导出

## 1. 背景

脚手架中 `research` / `document` 仅返回静态 Mock 事件（固定 6 个来源、固定页码引用）；`upstream` 模式返回 `AGENT_NOT_IMPLEMENTED`。Phase 2 第 3 项要求：

- 研究：真实检索（≥5 来源、来源校验、引用注入防护）、产物 MD / PDF 导出；
- 文档：上传、解析、分页分块、pgvector 检索、真实引用与拒答；
- 外部搜索 / embedding / 上游模型凭据尚未提供，需用可插拔 provider + 本地 mock 验证协议与链路，并保持 mock 模式零外部依赖可用。

## 2. 决策

| # | 决策 | 选择 | 理由 |
|---|------|------|------|
| D1 | 搜索与抓取 provider | `SearchProvider`：`mock`（本地语料）/ `tavily` / `searxng`；`ContentFetcher`：`mock` / `http` | 接口与协议解耦；默认 mock 离线可跑；真实 API 用本地 HTTP 替身验证协议 |
| D2 | Embedding provider | `EmbeddingProvider`：`mock`（本地确定性哈希向量，默认 384 维）/ `openai-compatible`（`POST {base}/embeddings`） | 免凭据可跑通 pgvector 全链路；切换真实模型只需环境变量；维度必须与已存分块一致 |
| D3 | 检索参数（默认值） | 分块 800 字符 / 重叠 100；`top_k=5`；余弦距离上限 `0=auto`（mock 0.92 / 外部 0.45）；研究来源 min 5 / max 8 | 见 ADR-0001 第 7 节待决项；默认值写入 env 可调，mock 阈值针对哈希向量标定 |
| D4 | 文档解析 | PDF 逐页通过 `unpdf`（PDF.js）提取并按页分块；DOCX 用 `jszip` 解析 `word/document.xml` 按段落；DOC 用 `word-extractor` 取正文段落；TXT 按空行（退化按行）分段 | 页码必须真实（不跨页合并）；段落 / 行号可定位；不依赖本地 Office / 原生二进制 |
| D5 | 分块与引用 | 分块不跨页 / 不跨解析块；`quote` 必须是分块原文的精确子串；PDF 引用真实 `page`，其余用 `paragraph`；`Source.id` 为真实分块 ID | 满足「引用页码必须真实存在」「点击可定位原文」；`ordinal` 列保证稳定顺序 |
| D6 | 研究来源校验与注入防护 | 仅 http(s)、禁止 URL 内嵌凭证与私有 / 本机地址（DNS 解析后校验、手动重定向逐跳校验、超时 / 大小 / 跳数上限）；网页文本按句剔除中英文提示注入片段；给模型的内容以 JSON + `<untrusted_sources>` 标记 | 网页是不可信输入；避免 SSRF、密钥外泄与提示注入影响报告 |
| D7 | 引用可追溯 | 研究报告引用 `[n]` 必须落在真实来源范围内；越界编号移除；正文无有效引用时补证据摘录；权威「参考来源」列表由服务端重建。文档回答同样清理越界引用并在无引用时补原文摘录 | 不编造来源 / 页码；保证「正文带引用」 |
| D8 | 无依据 / 来源不足 | 研究有效来源 <5 或检索失败：明确报错（`INSUFFICIENT_SOURCES` / `SEARCH_FAILED`），不产出报告与产物、0 扣费；文档检索无命中：拒答（`refused`）且无 sources，仍记录实际消耗（mock 4 点 / upstream 1 点） | AC-A04 / AC-A05 硬性要求；失败不扣费 |
| D9 | 产物持久化与导出 | `artifacts.content` 保存 Markdown 源文，`file_key` 同时写入存储；`POST /artifacts/:id/export?format=md\|pdf` 需登录且仅归属用户；PDF 由 Markdown 同源渲染（`pdfkit` + CJK 字体自动探测 / `YAI_PDF_FONT_PATH`），按产物缓存 | 「服务端生成、与 Markdown 同源」；完成后才可导出（停止时删除未完成产物） |
| D10 | 对象存储 | `ObjectStorage` 抽象 + 本地磁盘驱动（`STORAGE_DRIVER=local`，`YAI_STORAGE_DIR`）；预签名上传用 HMAC-SHA256 限时 URL 指向本服务 `PUT /uploads/:id/content` | 无 S3 凭据时保持零外部依赖；S3 驱动后续按同一接口接入 |
| D11 | 迁移 | `0003_documents_research.sql`：`attachments` 增加 `page_count / chunk_count / error`；`artifacts` 增加 `content`；`document_chunks` 增加 `ordinal`；暂不建向量索引 | 分块顺序稳定、失败原因可重试；`embedding vector` 维度未固定前无法建 ivfflat / hnsw，单文档规模顺序扫描可接受 |
| D12 | 上游模式生成 | 研究 / 文档在 `upstream` 模式调用内置 `ModelGateway`，先缓冲输出做引用校验 / 注入清洗，再以受控分块流式回放；mock 模型模式用本地确定性、仅基于检索证据的报告 / 回答合成 | 先保证引用可追溯再输出；同时保留 mock 模式事件协议 |

## 3. 影响

- 服务端新增 `modules/research/*`、`modules/documents/*`、`modules/artifacts/*`、`storage/*` 与路由 `uploads / documents / artifacts`；`AgentRuntime` 不再使用静态 fixtures，研究 / 文档在两种模型模式下均可运行。
- 上传限制在 presign 阶段拦截：仅 PDF / Word（.doc、.docx）/ TXT，单文件 ≤20MB，扩展名与 MIME 需匹配；请求体为 `strictObject`（含 `apiKey` 等额外字段直接 400）。
- 文档文件范围：优先请求中的 `attachmentIds`（校验归属），否则回退当前会话附件；无文件引导添加，索引失败返回 `DOCUMENT_NOT_READY`（可重试 `complete` 或换文件）。
- 新增环境变量见 `.env.example`；`YAI_ALLOW_PRIVATE_FETCH=true` 仅允许非生产本地联调，生产启动即拒绝。

## 4. 待真实凭据 / 后续验证

- `YAI_CLOUD_*` 真实上游模型在研究与文档模式下的生成质量与限流（当前以注入 `ModelGateway` 验证运行时分支，上游协议由既有 `upstream` 集成测试覆盖）。
- Tavily / SearXNG 与 OpenAI 兼容 embedding 真实厂商兼容性（当前以本地 HTTP 替身验证请求 / 响应协议、错误映射、超时与中止）。
- S3 兼容对象存储驱动（仅定义 `ObjectStorage` 接口与本地实现）。
- 向量索引（待固定 embedding 维度后补 ivfflat / hnsw）；扫描件 PDF OCR；DNS rebinding 的更高强度防护（当前为解析后校验 + `redirect: manual`）；生产镜像需安装或挂载 CJK 字体以正确渲染中文 PDF。
