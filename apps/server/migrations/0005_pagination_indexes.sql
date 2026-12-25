-- Phase 2 移动端细节：跨设备会话 / 消息与额度流水游标分页的排序索引。
-- 说明：
--   - 会话按 updated_at DESC, created_at DESC, id DESC 排序；游标条件使用同一组键做 keyset 分页。
--   - 消息与额度流水按 created_at DESC, id DESC 做 keyset 分页，返回时消息再转为时间正序。
--   - 分享快照的 hideAttachments 保存在 snapshot_json 白名单中，无需新增列。

CREATE INDEX IF NOT EXISTS sessions_user_updated_id_idx
  ON sessions (user_id, updated_at DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS messages_session_created_id_idx
  ON messages (session_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS quota_ledger_user_created_id_idx
  ON quota_ledger (user_id, created_at DESC, id DESC);
