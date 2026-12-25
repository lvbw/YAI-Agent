import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  DocumentChunkRecord,
  DocumentChunkRepository,
  DocumentChunkSearchResult,
} from '../types';
import { query, toDate, withTransaction } from '../../sql';
import { formatVector, parseVector } from './helpers';

interface DocumentChunkRow {
  id: string;
  attachment_id: string;
  page: number | null;
  paragraph: number | null;
  ordinal: number | null;
  content: string;
  embedding: unknown;
  created_at: Date | string;
}

interface DocumentChunkSearchRow extends DocumentChunkRow {
  distance: string | number;
}

function mapChunk(row: DocumentChunkRow): DocumentChunkRecord {
  return {
    id: row.id,
    attachmentId: row.attachment_id,
    page: row.page,
    paragraph: row.paragraph,
    ordinal: row.ordinal ?? null,
    content: row.content,
    embedding: parseVector(row.embedding),
    createdAt: toDate(row.created_at),
  };
}

export function createPostgresDocumentChunkRepository(pool: Pool): DocumentChunkRepository {
  return {
    async createMany(inputs) {
      if (inputs.length === 0) return [];
      return withTransaction(pool, async (client) => {
        const created: DocumentChunkRecord[] = [];
        for (const input of inputs) {
          const id = input.id ?? randomUUID();
          const embedding = input.embedding ? formatVector(input.embedding) : null;
          const result = await query<DocumentChunkRow>(
            client,
            `INSERT INTO document_chunks (id, attachment_id, page, paragraph, ordinal, content, embedding)
             VALUES ($1, $2, $3, $4, $5, $6, $7::vector)
             RETURNING *`,
            [
              id,
              input.attachmentId,
              input.page ?? null,
              input.paragraph ?? null,
              input.ordinal ?? null,
              input.content,
              embedding,
            ],
          );
          const row = result.rows[0];
          if (!row) throw new Error('create document chunk returned no row');
          created.push(mapChunk(row));
        }
        return created;
      });
    },

    async listByAttachment(attachmentId, options = {}) {
      const params: unknown[] = [attachmentId];
      let sql =
        'SELECT * FROM document_chunks WHERE attachment_id = $1 ORDER BY COALESCE(page, 0) ASC, COALESCE(paragraph, 0) ASC, ordinal ASC NULLS LAST, created_at ASC, id ASC';
      if (options.limit !== undefined) {
        params.push(options.limit);
        sql += ` LIMIT $${params.length}`;
      }
      const result = await query<DocumentChunkRow>(pool, sql, params);
      return result.rows.map(mapChunk);
    },

    async deleteByAttachment(attachmentId) {
      const result = await pool.query('DELETE FROM document_chunks WHERE attachment_id = $1', [attachmentId]);
      return result.rowCount ?? 0;
    },

    async searchByEmbedding(input) {
      if (input.attachmentIds.length === 0) return [];
      const vector = formatVector(input.embedding);
      const limit = input.limit ?? 5;
      const result = await query<DocumentChunkSearchRow>(
        pool,
        `SELECT *, embedding <=> $2::vector AS distance
         FROM document_chunks
         WHERE attachment_id = ANY($1::text[]) AND embedding IS NOT NULL
         ORDER BY embedding <=> $2::vector
         LIMIT $3`,
        [input.attachmentIds, vector, limit],
      );
      return result.rows.map<DocumentChunkSearchResult>((row) => ({
        chunk: mapChunk(row),
        distance: Number(row.distance),
      }));
    },
  };
}
