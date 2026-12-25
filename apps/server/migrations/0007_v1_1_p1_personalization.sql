-- v1.1 P1 个性化预留（FR-19 记忆与偏好 / FR-20 用户自建智能体）。
-- 说明：
--   - 首版仅建表与预留（feature flag 默认关闭，接口 403 FEATURE_DISABLED，不交付完整能力）；
--   - 记忆：完全可见可编辑可删除、软删除 tombstone；关闭开关不删除已有；建议上限 100 条；
--   - 自建智能体：能力硬编码 { tools:false, knowledge:false, webSearch:false }，
--     DB 不建 tools / knowledge / web_search 等能力字段（从结构上防止范围蔓延）；
--     绑定模型只存 bound_model_id + 展示用 label 快照，不复制 Key；每用户 ≤10 个；
--   - 删除自建智能体时在事务内按 user_id + agent_id 级联删除专属会话与消息（不加跨表 FK）。

CREATE TABLE IF NOT EXISTS memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text varchar(200) NOT NULL,
  tag text NOT NULL CHECK (tag IN ('preference', 'background', 'constraint')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('conversation', 'manual', 'edited')),
  source_ref jsonb,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS memories_user_deleted_updated_idx
  ON memories (user_id, deleted_at, updated_at DESC, id);

CREATE TABLE IF NOT EXISTS custom_agents (
  id text PRIMARY KEY CHECK (id LIKE 'ca_%'),
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name varchar(20) NOT NULL,
  avatar_icon text NOT NULL CHECK (avatar_icon IN ('sparkles', 'pen', 'compass', 'book', 'bot')),
  prompt varchar(500) NOT NULL,
  bound_model_id varchar(128) NOT NULL,
  bound_model_label varchar(80),
  inherit_persona boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS custom_agents_user_deleted_updated_idx
  ON custom_agents (user_id, deleted_at, updated_at DESC, id);
