import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { ArtifactFormat, ArtifactRecord, ArtifactRepository } from '../types';
import { query, toDate } from '../../sql';
import { parseJsonObject, toJson } from './helpers';

interface ArtifactRow {
  id: string;
  session_id: string;
  message_id: string | null;
  title: string;
  format: ArtifactFormat;
  file_key: string | null;
  meta: unknown;
  content: string | null;
  created_at: Date | string;
}

function mapArtifact(row: ArtifactRow): ArtifactRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    messageId: row.message_id,
    title: row.title,
    format: row.format,
    fileKey: row.file_key,
    meta: parseJsonObject(row.meta),
    content: row.content,
    createdAt: toDate(row.created_at),
  };
}

export function createPostgresArtifactRepository(pool: Pool): ArtifactRepository {
  return {
    async create(input) {
      const id = input.id ?? randomUUID();
      const result = await query<ArtifactRow>(
        pool,
        `INSERT INTO artifacts (id, session_id, message_id, title, format, file_key, meta, content)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
         RETURNING *`,
        [
          id,
          input.sessionId,
          input.messageId ?? null,
          input.title,
          input.format,
          input.fileKey ?? null,
          toJson(input.meta ?? null),
          input.content ?? null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('create artifact returned no row');
      return mapArtifact(row);
    },

    async findById(id) {
      const result = await query<ArtifactRow>(pool, 'SELECT * FROM artifacts WHERE id = $1', [id]);
      const row = result.rows[0];
      return row ? mapArtifact(row) : null;
    },

    async listBySession(sessionId) {
      const result = await query<ArtifactRow>(
        pool,
        'SELECT * FROM artifacts WHERE session_id = $1 ORDER BY created_at ASC, id ASC',
        [sessionId],
      );
      return result.rows.map(mapArtifact);
    },

    async delete(id) {
      const result = await pool.query('DELETE FROM artifacts WHERE id = $1', [id]);
      return (result.rowCount ?? 0) > 0;
    },
  };
}
