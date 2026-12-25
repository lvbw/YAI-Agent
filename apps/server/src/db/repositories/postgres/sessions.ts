import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { AgentId } from '@yai/shared';
import type { SessionRecord, SessionRepository } from '../types';
import { ensureUserRow, query, toDate, withTransaction } from '../../sql';

interface SessionRow {
  id: string;
  user_id: string;
  agent_id: AgentId;
  title: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    agentId: row.agent_id,
    title: row.title,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

export function createPostgresSessionRepository(pool: Pool): SessionRepository {
  return {
    async findById(id) {
      const result = await query<SessionRow>(pool, 'SELECT * FROM sessions WHERE id = $1', [id]);
      const row = result.rows[0];
      return row ? mapSession(row) : null;
    },

    async listByUser(userId, options = {}) {
      const params: unknown[] = [userId];
      let sql = 'SELECT * FROM sessions WHERE user_id = $1';
      if (options.agentId) {
        params.push(options.agentId);
        sql += ` AND agent_id = $${params.length}`;
      }
      if (options.before) {
        params.push(options.before.updatedAt, options.before.createdAt, options.before.id);
        sql += ` AND (updated_at, created_at, id) < ($${params.length - 2}::timestamptz, $${params.length - 1}::timestamptz, $${params.length}::text)`;
      }
      sql += ' ORDER BY updated_at DESC, created_at DESC, id DESC';
      if (options.limit !== undefined) {
        params.push(options.limit);
        sql += ` LIMIT $${params.length}`;
      }
      const result = await query<SessionRow>(pool, sql, params);
      return result.rows.map(mapSession);
    },

    async getOrCreate(input) {
      const id = input.id ?? randomUUID();
      return withTransaction(pool, async (client) => {
        await ensureUserRow(client, input.userId);
        const result = await query<SessionRow>(
          client,
          `INSERT INTO sessions (id, user_id, agent_id, title)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET id = sessions.id
           RETURNING *`,
          [id, input.userId, input.agentId, input.title ?? null],
        );
        const row = result.rows[0];
        if (!row) throw new Error('getOrCreate session returned no row');
        return mapSession(row);
      });
    },

    async touch(id, patch = {}) {
      const hasTitle = patch.title !== undefined;
      const result = await query<SessionRow>(
        pool,
        `UPDATE sessions
         SET title = CASE WHEN $2::boolean THEN $3 ELSE title END,
             updated_at = COALESCE($4, now())
         WHERE id = $1
         RETURNING *`,
        [id, hasTitle, patch.title ?? null, patch.updatedAt ?? null],
      );
      const row = result.rows[0];
      return row ? mapSession(row) : null;
    },

    async delete(id) {
      const result = await pool.query('DELETE FROM sessions WHERE id = $1', [id]);
      return (result.rowCount ?? 0) > 0;
    },
  };
}
