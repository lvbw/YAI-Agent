import type { Pool } from 'pg';
import type { ShareSnapshot } from '@yai/shared';
import type { ShareRecord, ShareRepository } from '../types';
import { ensureUserRow, query, toDate, withTransaction } from '../../sql';

interface ShareRow {
  token: string;
  user_id: string | null;
  title: string;
  snapshot_json: unknown;
  revoked_at: Date | string | null;
  expires_at: Date | string | null;
  created_at: Date | string;
}

function mapShare(row: ShareRow): ShareRecord {
  const payload =
    row.snapshot_json && typeof row.snapshot_json === 'object' && !Array.isArray(row.snapshot_json)
      ? (row.snapshot_json as Partial<ShareSnapshot>)
      : {};
  const createdAt = toDate(row.created_at);
  const snapshot: ShareSnapshot = {
    token: row.token,
    title: row.title,
    createdAt: createdAt.toISOString(),
    messages: Array.isArray(payload.messages) ? payload.messages : [],
    ...(payload.sources ? { sources: payload.sources } : {}),
    ...(payload.artifact ? { artifact: payload.artifact } : {}),
    ...(payload.hideAttachments ? { hideAttachments: true } : {}),
  };
  return {
    token: row.token,
    userId: row.user_id,
    title: row.title,
    snapshot,
    revokedAt: row.revoked_at ? toDate(row.revoked_at) : null,
    expiresAt: row.expires_at ? toDate(row.expires_at) : null,
    createdAt,
  };
}

export function createPostgresShareRepository(pool: Pool): ShareRepository {
  return {
    async create(input) {
      return withTransaction(pool, async (client) => {
        if (input.userId) await ensureUserRow(client, input.userId);
        const snapshotJson = JSON.stringify(input.snapshot);
        const result = await query<ShareRow>(
          client,
          `INSERT INTO shares (token, user_id, title, snapshot_json, expires_at, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6)
           RETURNING *`,
          [
            input.token,
            input.userId ?? null,
            input.title,
            snapshotJson,
            input.expiresAt ?? null,
            input.snapshot.createdAt,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('create share returned no row');
        return mapShare(row);
      });
    },

    async findByToken(token) {
      const result = await query<ShareRow>(pool, 'SELECT * FROM shares WHERE token = $1', [token]);
      const row = result.rows[0];
      return row ? mapShare(row) : null;
    },

    async listByUser(userId, options = {}) {
      const limit = options.limit ?? 100;
      const result = await query<ShareRow>(
        pool,
        `SELECT * FROM shares
         WHERE user_id = $1
         ORDER BY created_at DESC, token DESC
         LIMIT $2`,
        [userId, limit],
      );
      return result.rows.map(mapShare);
    },

    async revoke(token, revokedAt) {
      const result = await query<ShareRow>(
        pool,
        `UPDATE shares
         SET revoked_at = COALESCE(revoked_at, $2)
         WHERE token = $1
         RETURNING *`,
        [token, revokedAt ?? new Date()],
      );
      const row = result.rows[0];
      return row ? mapShare(row) : null;
    },
  };
}
