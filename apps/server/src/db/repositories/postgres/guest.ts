import type { Pool } from 'pg';
import type { GuestRepository, GuestSessionRecord } from '../types';
import { query, toDate } from '../../sql';

interface GuestSessionRow {
  id: string;
  token_hash: string;
  remaining_chats: number;
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapGuestSession(row: GuestSessionRow): GuestSessionRecord {
  return {
    id: row.id,
    tokenHash: row.token_hash,
    remainingChats: Number(row.remaining_chats),
    expiresAt: toDate(row.expires_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

export function createPostgresGuestRepository(pool: Pool): GuestRepository {
  return {
    async create(input) {
      const result = await query<GuestSessionRow>(
        pool,
        `INSERT INTO guest_sessions (token_hash, remaining_chats, expires_at)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [input.tokenHash, input.remainingChats ?? 1, input.expiresAt],
      );
      const row = result.rows[0];
      if (!row) throw new Error('create guest session returned no row');
      return mapGuestSession(row);
    },

    async findByTokenHash(tokenHash) {
      const result = await query<GuestSessionRow>(
        pool,
        'SELECT * FROM guest_sessions WHERE token_hash = $1',
        [tokenHash],
      );
      const row = result.rows[0];
      return row ? mapGuestSession(row) : null;
    },

    async consumeChat(id, now) {
      const result = await query<GuestSessionRow>(
        pool,
        `UPDATE guest_sessions
         SET remaining_chats = remaining_chats - 1, updated_at = now()
         WHERE id = $1 AND remaining_chats > 0 AND expires_at > $2
         RETURNING *`,
        [id, now],
      );
      const row = result.rows[0];
      return row ? mapGuestSession(row) : null;
    },
  };
}
