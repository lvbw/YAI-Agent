-- Phase 2 第 5 项：IAP 订阅与账号能力
-- 说明：
--   - 订阅表 subscriptions 已在 0001_init.sql 中建立（user_id / plan / provider /
--     original_transaction_id / expires_at / status）；收据与 purchaseToken 永不落库，只存拆分后的交易标识。
--   - 游客会话不创建 users 行（游客不建账号资产），只保存令牌摘要与剩余体验次数；
--     一次内置通用对话消耗 1 次，消费通过原子 UPDATE 保证并发下不超用。

CREATE TABLE IF NOT EXISTS guest_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  remaining_chats integer NOT NULL DEFAULT 1 CHECK (remaining_chats >= 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS guest_sessions_expires_idx
  ON guest_sessions (expires_at);
