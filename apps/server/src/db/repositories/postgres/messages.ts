import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { MessageMeta, Source, TaskStep, Usage } from '@yai/shared';
import type {
  FinishReason,
  MessageRecord,
  MessageRepository,
  MessageRole,
  ModelSource,
} from '../types';
import { query, toDate } from '../../sql';
import { parseJsonArray, toJson } from './helpers';

interface MessageRow {
  id: string;
  session_id: string;
  role: MessageRole;
  content: string;
  model_source: ModelSource | null;
  model_label: string | null;
  steps: unknown;
  sources: unknown;
  artifact_id: string | null;
  usage: unknown;
  finish_reason: FinishReason | null;
  meta: unknown;
  created_at: Date | string;
}

function mapMessage(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    content: row.content,
    modelSource: row.model_source,
    modelLabel: row.model_label,
    steps: parseJsonArray<TaskStep>(row.steps),
    sources: parseJsonArray<Source>(row.sources),
    artifactId: row.artifact_id,
    usage:
      row.usage && typeof row.usage === 'object' && !Array.isArray(row.usage)
        ? (row.usage as Usage)
        : null,
    finishReason: row.finish_reason,
    meta:
      row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
        ? (row.meta as MessageMeta)
        : {},
    createdAt: toDate(row.created_at),
  };
}

export function createPostgresMessageRepository(pool: Pool): MessageRepository {
  return {
    async create(input) {
      const id = input.id ?? randomUUID();
      const result = await query<MessageRow>(
        pool,
        `INSERT INTO messages (
           id, session_id, role, content, model_source, model_label,
           steps, sources, artifact_id, usage, finish_reason, meta
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10::jsonb, $11, $12::jsonb)
         RETURNING *`,
        [
          id,
          input.sessionId,
          input.role,
          input.content,
          input.modelSource ?? null,
          input.modelLabel ?? null,
          toJson(input.steps ?? null),
          toJson(input.sources ?? null),
          input.artifactId ?? null,
          toJson(input.usage ?? null),
          input.finishReason ?? null,
          toJson(input.meta ?? {}),
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('create message returned no row');
      return mapMessage(row);
    },

    async findById(id) {
      const result = await query<MessageRow>(pool, 'SELECT * FROM messages WHERE id = $1', [id]);
      const row = result.rows[0];
      return row ? mapMessage(row) : null;
    },

    async listBySession(sessionId, options = {}) {
      const params: unknown[] = [sessionId];
      let where = 'WHERE session_id = $1';
      if (options.before) {
        params.push(options.before.createdAt, options.before.id);
        where += ` AND (created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
      }
      let limitClause = '';
      if (options.limit !== undefined) {
        params.push(options.limit);
        limitClause = ` LIMIT $${params.length}`;
      }
      const result = await query<MessageRow>(
        pool,
        `SELECT * FROM (
           SELECT * FROM messages
           ${where}
           ORDER BY created_at DESC, id DESC${limitClause}
         ) page
         ORDER BY created_at ASC, id ASC`,
        params,
      );
      return result.rows.map(mapMessage);
    },

    async deleteBySession(sessionId) {
      const result = await pool.query('DELETE FROM messages WHERE session_id = $1', [sessionId]);
      return result.rowCount ?? 0;
    },
  };
}
