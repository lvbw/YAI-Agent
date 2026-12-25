import type { Pool } from 'pg';
import type { AuthChannel } from '@yai/shared';
import type { AuthCodeRecord, AuthRepository, AuthSessionRecord } from '../types';
import { query, toDate, withTransaction, type DbClient } from '../../sql';

interface AuthCodeRow {
  id: string;
  channel: AuthChannel;
  target: string;
  code_hash: string;
  expires_at: Date | string;
  consumed_at: Date | string | null;
  attempts: number;
  created_at: Date | string;
}

interface AuthSessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  refresh_token_hash: string;
  expires_at: Date | string;
  refresh_expires_at: Date | string;
  revoked_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapCode(row: AuthCodeRow): AuthCodeRecord {
  return {
    id: row.id,
    channel: row.channel,
    target: row.target,
    codeHash: row.code_hash,
    expiresAt: toDate(row.expires_at),
    consumedAt: row.consumed_at ? toDate(row.consumed_at) : null,
    attempts: Number(row.attempts),
    createdAt: toDate(row.created_at),
  };
}

function mapSession(row: AuthSessionRow): AuthSessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    refreshTokenHash: row.refresh_token_hash,
    expiresAt: toDate(row.expires_at),
    refreshExpiresAt: toDate(row.refresh_expires_at),
    revokedAt: row.revoked_at ? toDate(row.revoked_at) : null,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

async function insertCode(client: DbClient, input: {
  channel: AuthChannel;
  target: string;
  codeHash: string;
  expiresAt: Date;
}): Promise<AuthCodeRecord> {
  const result = await query<AuthCodeRow>(
    client,
    `INSERT INTO auth_codes (channel, target, code_hash, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [input.channel, input.target, input.codeHash, input.expiresAt],
  );
  const row = result.rows[0];
  if (!row) throw new Error('insert auth code returned no row');
  return mapCode(row);
}

export function createPostgresAuthRepository(pool: Pool): AuthRepository {
  return {
    async createCode(input) {
      return withTransaction(pool, async (client) => {
        // 新验证码签发后，旧的未消费验证码立即失效（防重放 / 多次尝试）
        await query(
          client,
          `UPDATE auth_codes
           SET consumed_at = now()
           WHERE channel = $1 AND target = $2 AND consumed_at IS NULL`,
          [input.channel, input.target],
        );
        return insertCode(client, input);
      });
    },

    async findActiveCode(input) {
      const result = await query<AuthCodeRow>(
        pool,
        `SELECT * FROM auth_codes
         WHERE channel = $1 AND target = $2
           AND consumed_at IS NULL
           AND expires_at > $3
         ORDER BY created_at DESC
         LIMIT 1`,
        [input.channel, input.target, input.now],
      );
      const row = result.rows[0];
      return row ? mapCode(row) : null;
    },

    async incrementCodeAttempts(id) {
      const result = await query<AuthCodeRow>(
        pool,
        `UPDATE auth_codes
         SET attempts = attempts + 1
         WHERE id = $1
         RETURNING *`,
        [id],
      );
      const row = result.rows[0];
      return row ? mapCode(row) : null;
    },

    async consumeCode(id, consumedAt) {
      const result = await query<{ id: string }>(
        pool,
        `UPDATE auth_codes
         SET consumed_at = $2
         WHERE id = $1 AND consumed_at IS NULL
         RETURNING id`,
        [id, consumedAt],
      );
      return result.rowCount === 1;
    },

    async createSession(input) {
      const result = await query<AuthSessionRow>(
        pool,
        `INSERT INTO auth_sessions (user_id, token_hash, refresh_token_hash, expires_at, refresh_expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [input.userId, input.tokenHash, input.refreshTokenHash, input.expiresAt, input.refreshExpiresAt],
      );
      const row = result.rows[0];
      if (!row) throw new Error('create auth session returned no row');
      return mapSession(row);
    },

    async findByTokenHash(tokenHash) {
      const result = await query<AuthSessionRow>(
        pool,
        'SELECT * FROM auth_sessions WHERE token_hash = $1',
        [tokenHash],
      );
      const row = result.rows[0];
      return row ? mapSession(row) : null;
    },

    async findByRefreshTokenHash(refreshTokenHash) {
      const result = await query<AuthSessionRow>(
        pool,
        'SELECT * FROM auth_sessions WHERE refresh_token_hash = $1',
        [refreshTokenHash],
      );
      const row = result.rows[0];
      return row ? mapSession(row) : null;
    },

    async rotateSession(id, input, updatedAt) {
      const result = await query<AuthSessionRow>(
        pool,
        `UPDATE auth_sessions
         SET token_hash = $2,
             refresh_token_hash = $3,
             expires_at = $4,
             refresh_expires_at = $5,
             updated_at = $6
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING *`,
        [id, input.tokenHash, input.refreshTokenHash, input.expiresAt, input.refreshExpiresAt, updatedAt],
      );
      const row = result.rows[0];
      return row ? mapSession(row) : null;
    },

    async revokeSession(id, revokedAt) {
      const result = await query<{ id: string }>(
        pool,
        `UPDATE auth_sessions
         SET revoked_at = COALESCE(revoked_at, $2), updated_at = now()
         WHERE id = $1
         RETURNING id`,
        [id, revokedAt],
      );
      return result.rowCount === 1;
    },
  };
}
