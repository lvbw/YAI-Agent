-- v1.1 P0 个性化（FR-16 ~ FR-18）：人设与自定义指令、快捷指令、消息元数据快照。
-- 说明：
--   - 全部为增量变更（新表 / 新列 / 默认值），不覆盖 0001–0005 既有结构；
--   - 外观（明暗 / 主题色 / 字号）仅存设备本地，不进入服务端 DB；
--   - 账号级资源统一带 version + updated_at；删除采用软删除 tombstone（deleted_at）；
--   - 预置快捷指令只播种一次（user_personalization_settings.templates_seeded），删除后不复活；
--   - 上限（快捷指令 20 条）在事务内对 user_personalization_settings 行 SELECT ... FOR UPDATE 后校验。

CREATE TABLE IF NOT EXISTS user_personas (
  user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  role varchar(40) NOT NULL DEFAULT '',
  style text NOT NULL DEFAULT 'default'
    CHECK (style IN ('default', 'concise', 'professional', 'warm', 'creative')),
  instructions varchar(500) NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_personalization_settings (
  user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  templates_seeded boolean NOT NULL DEFAULT false,
  -- P1 预留字段：记忆开关（默认开启）；接口与注入受 feature flag 控制。
  memory_enabled boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quick_commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title varchar(20) NOT NULL,
  content varchar(500) NOT NULL,
  scope text NOT NULL CHECK (scope IN ('all', 'general', 'research', 'document')),
  source text NOT NULL DEFAULT 'user' CHECK (source IN ('preset', 'user')),
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS quick_commands_user_deleted_sort_idx
  ON quick_commands (user_id, deleted_at, sort_order, created_at, id);

CREATE INDEX IF NOT EXISTS quick_commands_user_updated_idx
  ON quick_commands (user_id, updated_at DESC);

-- 消息元数据快照：白名单字段 personaLabel / memoryCount / customAgentId / promptVersion。
-- 旧消息默认 {}，不改写历史内容；分享快照不读取此列。
ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb;
