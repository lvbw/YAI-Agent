import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  AttachmentRecord,
  AttachmentRepository,
  AttachmentStatus,
} from '../types';
import { ensureUserRow, query, toDate, withTransaction } from '../../sql';

interface AttachmentRow {
  id: string;
  user_id: string;
  session_id: string | null;
  name: string;
  mime: string;
  size_bytes: string | number;
  status: AttachmentStatus;
  storage_key: string;
  page_count: number | string | null;
  chunk_count: number | string | null;
  error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapAttachment(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    userId: row.user_id,
    sessionId: row.session_id,
    name: row.name,
    mime: row.mime,
    sizeBytes: Number(row.size_bytes),
    status: row.status,
    storageKey: row.storage_key,
    pageCount: row.page_count === null || row.page_count === undefined ? null : Number(row.page_count),
    chunkCount: row.chunk_count === null || row.chunk_count === undefined ? null : Number(row.chunk_count),
    error: row.error ?? null,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

export function createPostgresAttachmentRepository(pool: Pool): AttachmentRepository {
  return {
    async create(input) {
      const id = input.id ?? randomUUID();
      return withTransaction(pool, async (client) => {
        await ensureUserRow(client, input.userId);
        const result = await query<AttachmentRow>(
          client,
          `INSERT INTO attachments (id, user_id, session_id, name, mime, size_bytes, status, storage_key, page_count, chunk_count, error)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING *`,
          [
            id,
            input.userId,
            input.sessionId ?? null,
            input.name,
            input.mime,
            input.sizeBytes,
            input.status ?? 'indexing',
            input.storageKey,
            input.pageCount ?? null,
            input.chunkCount ?? null,
            input.error ?? null,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('create attachment returned no row');
        return mapAttachment(row);
      });
    },

    async findById(id) {
      const result = await query<AttachmentRow>(pool, 'SELECT * FROM attachments WHERE id = $1', [id]);
      const row = result.rows[0];
      return row ? mapAttachment(row) : null;
    },

    async listByUser(userId, options = {}) {
      const params: unknown[] = [userId];
      let sql = 'SELECT * FROM attachments WHERE user_id = $1';
      if (options.sessionId) {
        params.push(options.sessionId);
        sql += ` AND session_id = $${params.length}`;
      }
      sql += ' ORDER BY created_at DESC, id DESC';
      if (options.limit !== undefined) {
        params.push(options.limit);
        sql += ` LIMIT $${params.length}`;
      }
      const result = await query<AttachmentRow>(pool, sql, params);
      return result.rows.map(mapAttachment);
    },

    async updateStatus(id, status) {
      const result = await query<AttachmentRow>(
        pool,
        'UPDATE attachments SET status = $2, updated_at = now() WHERE id = $1 RETURNING *',
        [id, status],
      );
      const row = result.rows[0];
      return row ? mapAttachment(row) : null;
    },

    async updateIndexing(id, patch) {
      const result = await query<AttachmentRow>(
        pool,
        `UPDATE attachments
         SET status = $2,
             page_count = CASE WHEN $3::boolean THEN $4 ELSE page_count END,
             chunk_count = CASE WHEN $5::boolean THEN $6 ELSE chunk_count END,
             error = CASE WHEN $7::boolean THEN $8 ELSE error END,
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [
          id,
          patch.status,
          patch.pageCount !== undefined,
          patch.pageCount ?? null,
          patch.chunkCount !== undefined,
          patch.chunkCount ?? null,
          patch.error !== undefined,
          patch.error ?? null,
        ],
      );
      const row = result.rows[0];
      return row ? mapAttachment(row) : null;
    },

    async delete(id) {
      const result = await pool.query('DELETE FROM attachments WHERE id = $1', [id]);
      return (result.rowCount ?? 0) > 0;
    },
  };
}
