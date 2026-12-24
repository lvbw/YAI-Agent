import type { Pool } from 'pg';
import type { PlanId } from '@yai/shared';
import type { SubscriptionRecord, SubscriptionRepository, SubscriptionStatus } from '../types';
import { ensureUserRow, query, toDate, withTransaction } from '../../sql';

interface SubscriptionRow {
  id: string;
  user_id: string;
  plan: PlanId;
  provider: string;
  original_transaction_id: string;
  expires_at: Date | string | null;
  status: SubscriptionStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapSubscription(row: SubscriptionRow): SubscriptionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    plan: row.plan,
    provider: row.provider,
    originalTransactionId: row.original_transaction_id,
    expiresAt: row.expires_at ? toDate(row.expires_at) : null,
    status: row.status,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

export function createPostgresSubscriptionRepository(pool: Pool): SubscriptionRepository {
  return {
    async upsert(input) {
      return withTransaction(pool, async (client) => {
        await ensureUserRow(client, input.userId);
        const result = await query<SubscriptionRow>(
          client,
          `INSERT INTO subscriptions (user_id, plan, provider, original_transaction_id, expires_at, status)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (provider, original_transaction_id) DO UPDATE SET
             user_id = EXCLUDED.user_id,
             plan = EXCLUDED.plan,
             expires_at = EXCLUDED.expires_at,
             status = EXCLUDED.status,
             updated_at = now()
           RETURNING *`,
          [
            input.userId,
            input.plan,
            input.provider,
            input.originalTransactionId,
            input.expiresAt ?? null,
            input.status ?? 'active',
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('upsert subscription returned no row');
        return mapSubscription(row);
      });
    },

    async findByTransaction(provider, originalTransactionId) {
      const result = await query<SubscriptionRow>(
        pool,
        'SELECT * FROM subscriptions WHERE provider = $1 AND original_transaction_id = $2',
        [provider, originalTransactionId],
      );
      const row = result.rows[0];
      return row ? mapSubscription(row) : null;
    },

    async listByUser(userId) {
      const result = await query<SubscriptionRow>(
        pool,
        'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC, id DESC',
        [userId],
      );
      return result.rows.map(mapSubscription);
    },

    async updateStatus(provider, originalTransactionId, status, options = {}) {
      const hasExpires = Object.prototype.hasOwnProperty.call(options, 'expiresAt');
      const result = await query<SubscriptionRow>(
        pool,
        `UPDATE subscriptions
         SET status = $3,
             expires_at = CASE WHEN $4::boolean THEN $5 ELSE expires_at END,
             plan = COALESCE($6, plan),
             updated_at = now()
         WHERE provider = $1 AND original_transaction_id = $2
         RETURNING *`,
        [
          provider,
          originalTransactionId,
          status,
          hasExpires,
          options.expiresAt ?? null,
          options.plan ?? null,
        ],
      );
      const row = result.rows[0];
      return row ? mapSubscription(row) : null;
    },
  };
}
