import type { Pool } from 'pg';
import type { PlanId } from '@yai/shared';
import type {
  QuotaAccountContext,
  QuotaAccountRecord,
  QuotaLedgerReason,
  QuotaLedgerRecord,
  QuotaRepository,
} from '../types';
import { ensureUserRow, query, toDate, withTransaction, type DbClient } from '../../sql';
import { parseJsonObject, toJson } from './helpers';

interface QuotaAccountRow {
  user_id: string;
  plan: PlanId;
  total: number;
  used: number;
  period_start: Date | string;
  period_end: Date | string;
}

interface QuotaLedgerRow {
  id: string;
  user_id: string;
  period_start: Date | string;
  delta: number;
  reason: QuotaLedgerReason;
  ref_id: string | null;
  meta: unknown;
  created_at: Date | string;
}

function mapAccount(row: QuotaAccountRow): QuotaAccountRecord {
  return {
    userId: row.user_id,
    plan: row.plan,
    total: Number(row.total),
    used: Number(row.used),
    periodStart: toDate(row.period_start),
    periodEnd: toDate(row.period_end),
  };
}

function mapLedger(row: QuotaLedgerRow): QuotaLedgerRecord {
  return {
    id: row.id,
    userId: row.user_id,
    periodStart: toDate(row.period_start),
    delta: Number(row.delta),
    reason: row.reason,
    refId: row.ref_id,
    meta: parseJsonObject(row.meta),
    createdAt: toDate(row.created_at),
  };
}

/** 保证用户与当前周期账户存在；跨周期时 used 归零并保留 plan。 */
async function ensureAccount(client: DbClient, input: QuotaAccountContext): Promise<QuotaAccountRecord> {
  await ensureUserRow(client, input.userId);
  const result = await query<QuotaAccountRow>(
    client,
    `INSERT INTO quota_accounts (user_id, plan, period_start, period_end, total, used)
     VALUES ($1, 'free', $2, $3, $4, 0)
     ON CONFLICT (user_id) DO UPDATE SET
       used = CASE WHEN quota_accounts.period_start = EXCLUDED.period_start THEN quota_accounts.used ELSE 0 END,
       total = CASE
         WHEN quota_accounts.period_start = EXCLUDED.period_start THEN quota_accounts.total
         WHEN quota_accounts.plan = 'pro' THEN $5
         ELSE $4
       END,
       period_start = EXCLUDED.period_start,
       period_end = EXCLUDED.period_end,
       updated_at = now()
     RETURNING *`,
    [input.userId, input.periodStart, input.periodEnd, input.freeTotal, input.proTotal],
  );
  const row = result.rows[0];
  if (!row) throw new Error('ensure quota account returned no row');
  return mapAccount(row);
}

async function insertLedger(
  client: DbClient,
  input: {
    userId: string;
    periodStart: Date;
    delta: number;
    reason: QuotaLedgerReason;
    refId?: string | null;
    meta?: Record<string, unknown> | null;
  },
): Promise<QuotaLedgerRecord> {
  const result = await query<QuotaLedgerRow>(
    client,
    `INSERT INTO quota_ledger (user_id, period_start, delta, reason, ref_id, meta)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING *`,
    [
      input.userId,
      input.periodStart,
      input.delta,
      input.reason,
      input.refId ?? null,
      toJson(input.meta ?? null),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error('insert quota ledger returned no row');
  return mapLedger(row);
}

export function createPostgresQuotaRepository(pool: Pool): QuotaRepository {
  return {
    async getOrCreateAccount(input) {
      return withTransaction(pool, (client) => ensureAccount(client, input));
    },

    async applyCharge(input) {
      return withTransaction(pool, async (client) => {
        await ensureAccount(client, input);
        const locked = await query<QuotaAccountRow>(
          client,
          'SELECT * FROM quota_accounts WHERE user_id = $1 FOR UPDATE',
          [input.userId],
        );
        const lockedRow = locked.rows[0];
        if (!lockedRow) throw new Error('quota account missing during charge');
        let account = mapAccount(lockedRow);

        const remaining = Math.max(0, account.total - account.used);
        const points = Math.max(0, Math.round(input.points));
        const charged = Math.min(points, remaining);

        if (charged > 0) {
          const updated = await query<QuotaAccountRow>(
            client,
            `UPDATE quota_accounts
             SET used = used + $2, updated_at = now()
             WHERE user_id = $1
             RETURNING *`,
            [input.userId, charged],
          );
          const updatedRow = updated.rows[0];
          if (!updatedRow) throw new Error('quota account missing after update');
          account = mapAccount(updatedRow);
        }

        const ledger = await insertLedger(client, {
          userId: input.userId,
          periodStart: account.periodStart,
          delta: charged,
          reason: input.reason,
          refId: input.refId ?? null,
          meta: input.meta ?? null,
        });

        return { charged, account, ledger };
      });
    },

    async appendLedger(input) {
      return withTransaction(pool, async (client) => {
        await ensureUserRow(client, input.userId);
        return insertLedger(client, input);
      });
    },

    async listLedger(userId, options = {}) {
      const params: unknown[] = [userId];
      let where = 'WHERE user_id = $1';
      if (options.before) {
        params.push(options.before.createdAt, options.before.id);
        where += ` AND (created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
      }
      const limit = options.limit ?? 50;
      params.push(limit);
      const result = await query<QuotaLedgerRow>(
        pool,
        `SELECT * FROM quota_ledger
         ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length}`,
        params,
      );
      return result.rows.map(mapLedger);
    },

    async setPlan(input) {
      return withTransaction(pool, async (client) => {
        await ensureAccount(client, input);
        const total = input.plan === 'pro' ? input.proTotal : input.freeTotal;
        const updated = await query<QuotaAccountRow>(
          client,
          `UPDATE quota_accounts
           SET plan = $2, total = $3, updated_at = now()
           WHERE user_id = $1
           RETURNING *`,
          [input.userId, input.plan, total],
        );
        const row = updated.rows[0];
        if (!row) throw new Error('quota account missing after setPlan');
        await query(client, 'UPDATE users SET plan = $2, updated_at = now() WHERE id = $1', [
          input.userId,
          input.plan,
        ]);
        const account = mapAccount(row);
        await insertLedger(client, {
          userId: input.userId,
          periodStart: account.periodStart,
          delta: 0,
          reason: 'adjust',
          meta: { plan: input.plan, total },
        });
        return account;
      });
    },
  };
}
