-- Phase 2 第 3 项：真实研究检索与文档管线所需字段。
-- 附件：记录解析出的页数与分块数，以及失败原因（可重试 / 换文件）。
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS page_count integer;
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS chunk_count integer;
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS error text;

-- 产物：保存 Markdown 源文，供导出 MD / 渲染 PDF 使用；完成后才写入。
ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS content text;

-- 文档分块：记录原始顺序，保证文档详情与引用定位稳定排序（分块在页 / 段落内按顺序排列）。
ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS ordinal integer;

-- 说明：document_chunks.embedding 为不限定维度的 vector（嵌入模型维度由配置决定），
-- 因此暂不建 ivfflat / hnsw 索引；单文档规模下顺序扫描即可，后续确定固定维度后再补索引。
