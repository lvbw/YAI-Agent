-- YAI-Agent Phase 2 初始数据模型（对应 ADR-0001 第 5 节）
-- 依赖：PostgreSQL 16+ 与 pgvector 扩展（document_chunks.embedding）。
-- 约定：
--   - 时间统一使用 timestamptz；
--   - 外部输入或跨端契约中的标识（用户、会话、附件、产物、分享 token）使用 text；
--   - 服务端生成的记录（消息、账本流水、订阅）使用 uuid；
--   - 密钥（apiKey / 请求头）永不入库。

CREATE EXTENSION IF NOT EXISTS vector;

-- 用户：登录体系尚未落地，当前由 x-user-id 占位身份按需 ensure 占位用户。
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  phone text UNIQUE,
  email text UNIQUE,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 会话：每个智能体独立会话；模型是全局选择，不在会话上固化。
CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  title text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_agent_updated_idx
  ON sessions (user_id, agent_id, updated_at DESC);

-- 消息：保留旧消息的模型标注；BYOK 消息只存文本与模型标签，不存 Key / 请求头。
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL,
  model_source text CHECK (model_source IN ('builtin', 'custom', 'local')),
  model_label text,
  steps jsonb,
  sources jsonb,
  artifact_id text,
  usage jsonb,
  finish_reason text CHECK (finish_reason IN ('stop', 'stopped', 'refused', 'error')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messages_session_created_idx
  ON messages (session_id, created_at ASC);

-- 产物：完成后才可导出；file_key 指向对象存储（Phase 2 后续接入）。
CREATE TABLE IF NOT EXISTS artifacts (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  message_id uuid REFERENCES messages (id) ON DELETE SET NULL,
  title text NOT NULL,
  format text NOT NULL CHECK (format IN ('md', 'pdf')),
  file_key text,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS artifacts_session_idx ON artifacts (session_id, created_at ASC);

-- 附件：状态 indexing / ready / failed；storage_key 指向对象存储。
CREATE TABLE IF NOT EXISTS attachments (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  session_id text REFERENCES sessions (id) ON DELETE SET NULL,
  name text NOT NULL,
  mime text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  status text NOT NULL DEFAULT 'indexing' CHECK (status IN ('indexing', 'ready', 'failed')),
  storage_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS attachments_user_created_idx
  ON attachments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS attachments_session_idx
  ON attachments (session_id);

-- 文档分块：引用必须映射到真实页码 / 段落；embedding 维度由嵌入模型决定，先用不限定维度的 vector。
CREATE TABLE IF NOT EXISTS document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attachment_id text NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
  page integer CHECK (page IS NULL OR page > 0),
  paragraph integer CHECK (paragraph IS NULL OR paragraph > 0),
  content text NOT NULL,
  embedding vector,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_chunks_attachment_idx
  ON document_chunks (attachment_id, created_at ASC);

-- 额度账户：按自然月周期（UTC）保存总额与已用；used 永不超过 total（写入方封顶）。
CREATE TABLE IF NOT EXISTS quota_accounts (
  user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  total integer NOT NULL CHECK (total >= 0),
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 额度账本：delta 表示对「已用点数 used」的变化量（正数增加已用；预估 / 失败为 0）。
-- reason: estimate（发送前预估审计）/ charge（完成实扣）/ stop（停止按已产生内容扣）/
--         failure（失败 0 扣）/ adjust（权益或套餐调整）/ refund（人工或系统退回）。
CREATE TABLE IF NOT EXISTS quota_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  period_start timestamptz NOT NULL,
  delta integer NOT NULL,
  reason text NOT NULL CHECK (reason IN ('estimate', 'charge', 'stop', 'failure', 'adjust', 'refund')),
  ref_id text,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quota_ledger_user_created_idx
  ON quota_ledger (user_id, created_at DESC);

-- 分享：快照为白名单 JSON，不存任何 Key / 模型配置；撤销或过期后 GET 返回 410。
CREATE TABLE IF NOT EXISTS shares (
  token text PRIMARY KEY,
  user_id text REFERENCES users (id) ON DELETE SET NULL,
  title text NOT NULL,
  snapshot_json jsonb NOT NULL,
  revoked_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shares_user_created_idx
  ON shares (user_id, created_at DESC);

-- 订阅：IAP 收据校验与恢复购买（Phase 2 后续接入）。
CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('free', 'pro')),
  provider text NOT NULL,
  original_transaction_id text NOT NULL,
  expires_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'pending')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, original_transaction_id)
);

CREATE INDEX IF NOT EXISTS subscriptions_user_idx
  ON subscriptions (user_id, created_at DESC);
