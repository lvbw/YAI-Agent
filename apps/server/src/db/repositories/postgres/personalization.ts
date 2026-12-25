import type { Pool } from 'pg';
import type { PersonaStyle, QuickCommandScope, QuickCommandSource } from '@yai/shared';
import type {
  PersonaRecord,
  PersonaWriteResult,
  PersonalizationRepository,
  PersonalizationSettingsRecord,
  QuickCommandCreateResult,
  QuickCommandDeleteResult,
  QuickCommandRecord,
  QuickCommandUpdateResult,
} from '../types';
import { ensureUserRow, query, toDate, withTransaction } from '../../sql';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PersonaRow {
  user_id: string;
  role: string;
  style: PersonaStyle;
  instructions: string;
  version: number;
  updated_at: Date | string;
}

interface SettingsRow {
  user_id: string;
  templates_seeded: boolean;
  memory_enabled: boolean;
  version: number;
  updated_at: Date | string;
}

interface QuickCommandRow {
  id: string;
  user_id: string;
  title: string;
  content: string;
  scope: QuickCommandScope;
  source: QuickCommandSource;
  sort_order: number;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

function mapPersona(row: PersonaRow): PersonaRecord {
  return {
    userId: row.user_id,
    role: row.role,
    style: row.style,
    instructions: row.instructions,
    version: row.version,
    updatedAt: toDate(row.updated_at),
  };
}

function mapSettings(row: SettingsRow): PersonalizationSettingsRecord {
  return {
    userId: row.user_id,
    templatesSeeded: row.templates_seeded,
    memoryEnabled: row.memory_enabled,
    version: row.version,
    updatedAt: toDate(row.updated_at),
  };
}

function mapQuickCommand(row: QuickCommandRow): QuickCommandRecord {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    content: row.content,
    scope: row.scope,
    source: row.source,
    sortOrder: row.sort_order,
    version: row.version,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
    deletedAt: row.deleted_at ? toDate(row.deleted_at) : null,
  };
}

export function createPostgresPersonalizationRepository(pool: Pool): PersonalizationRepository {
  async function ensurePersonaRow(client: Parameters<typeof ensureUserRow>[0], userId: string): Promise<PersonaRow> {
    await ensureUserRow(client, userId);
    await query(
      client,
      `INSERT INTO user_personas (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    const result = await query<PersonaRow>(
      client,
      `SELECT * FROM user_personas WHERE user_id = $1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) throw new Error('ensure persona row returned no row');
    return row;
  }

  async function ensureSettingsRow(client: Parameters<typeof ensureUserRow>[0], userId: string): Promise<SettingsRow> {
    await ensureUserRow(client, userId);
    await query(
      client,
      `INSERT INTO user_personalization_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    const result = await query<SettingsRow>(
      client,
      `SELECT * FROM user_personalization_settings WHERE user_id = $1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) throw new Error('ensure personalization settings row returned no row');
    return row;
  }

  return {
    async getOrCreatePersona(userId) {
      return withTransaction(pool, async (client) => {
        const row = await ensurePersonaRow(client, userId);
        return mapPersona(row);
      });
    },

    async updatePersona(userId, input): Promise<PersonaWriteResult> {
      return withTransaction(pool, async (client) => {
        await ensurePersonaRow(client, userId);
        const locked = await query<PersonaRow>(
          client,
          `SELECT * FROM user_personas WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const current = locked.rows[0];
        if (!current) throw new Error('locked persona row missing');
        if (input.baseVersion !== undefined && input.baseVersion !== current.version) {
          return { status: 'conflict', current: mapPersona(current) };
        }
        const updated = await query<PersonaRow>(
          client,
          `UPDATE user_personas
           SET role = $2, style = $3, instructions = $4,
               version = version + 1, updated_at = now()
           WHERE user_id = $1
           RETURNING *`,
          [userId, input.role, input.style, input.instructions],
        );
        const row = updated.rows[0];
        if (!row) throw new Error('update persona returned no row');
        return { status: 'ok', persona: mapPersona(row) };
      });
    },

    async getOrCreateSettings(userId) {
      return withTransaction(pool, async (client) => {
        const row = await ensureSettingsRow(client, userId);
        return mapSettings(row);
      });
    },

    async listQuickCommands(userId, presets, limit) {
      return withTransaction(pool, async (client) => {
        await ensureUserRow(client, userId);
        await query(
          client,
          `INSERT INTO user_personalization_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
          [userId],
        );
        const locked = await query<SettingsRow>(
          client,
          `SELECT * FROM user_personalization_settings WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const settings = locked.rows[0];
        if (!settings) throw new Error('locked settings row missing');
        if (!settings.templates_seeded) {
          const activeCount = await query<{ count: string }>(
            client,
            `SELECT COUNT(*)::text AS count FROM quick_commands WHERE user_id = $1 AND deleted_at IS NULL`,
            [userId],
          );
          const existing = Number(activeCount.rows[0]?.count ?? '0');
          const toSeed = presets.slice(0, Math.max(0, limit - existing));
          for (let index = 0; index < toSeed.length; index += 1) {
            const preset = toSeed[index]!;
            await query(
              client,
              `INSERT INTO quick_commands (user_id, title, content, scope, source, sort_order)
               VALUES ($1, $2, $3, $4, 'preset', $5)`,
              [userId, preset.title, preset.content, preset.scope, index + 1],
            );
          }
          await query(
            client,
            `UPDATE user_personalization_settings
             SET templates_seeded = true, version = version + 1, updated_at = now()
             WHERE user_id = $1`,
            [userId],
          );
        }
        const result = await query<QuickCommandRow>(
          client,
          `SELECT * FROM quick_commands
           WHERE user_id = $1 AND deleted_at IS NULL
           ORDER BY sort_order ASC, created_at ASC, id ASC`,
          [userId],
        );
        return result.rows.map(mapQuickCommand);
      });
    },

    async createQuickCommand(userId, input, limit): Promise<QuickCommandCreateResult> {
      return withTransaction(pool, async (client) => {
        await ensureUserRow(client, userId);
        await query(
          client,
          `INSERT INTO user_personalization_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
          [userId],
        );
        // 事务内对 settings 行加锁，避免并发创建超过上限
        await query(
          client,
          `SELECT user_id FROM user_personalization_settings WHERE user_id = $1 FOR UPDATE`,
          [userId],
        );
        const countResult = await query<{ count: string }>(
          client,
          `SELECT COUNT(*)::text AS count FROM quick_commands WHERE user_id = $1 AND deleted_at IS NULL`,
          [userId],
        );
        if (Number(countResult.rows[0]?.count ?? '0') >= limit) {
          return { status: 'limit', limit };
        }
        const orderResult = await query<{ next_order: number }>(
          client,
          `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM quick_commands WHERE user_id = $1`,
          [userId],
        );
        const nextOrder = orderResult.rows[0]?.next_order ?? 1;
        const inserted = await query<QuickCommandRow>(
          client,
          `INSERT INTO quick_commands (user_id, title, content, scope, source, sort_order)
           VALUES ($1, $2, $3, $4, 'user', $5)
           RETURNING *`,
          [userId, input.title, input.content, input.scope, nextOrder],
        );
        const row = inserted.rows[0];
        if (!row) throw new Error('create quick command returned no row');
        return { status: 'ok', item: mapQuickCommand(row) };
      });
    },

    async updateQuickCommand(userId, id, input): Promise<QuickCommandUpdateResult> {
      if (!UUID_RE.test(id)) return { status: 'not_found' };
      return withTransaction(pool, async (client) => {
        const locked = await query<QuickCommandRow>(
          client,
          `SELECT * FROM quick_commands
           WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
           FOR UPDATE`,
          [id, userId],
        );
        const current = locked.rows[0];
        if (!current) return { status: 'not_found' };
        if (input.baseVersion !== undefined && input.baseVersion !== current.version) {
          return { status: 'conflict', current: mapQuickCommand(current) };
        }
        const updated = await query<QuickCommandRow>(
          client,
          `UPDATE quick_commands
           SET title = COALESCE($3, title),
               content = COALESCE($4, content),
               scope = COALESCE($5, scope),
               version = version + 1,
               updated_at = now()
           WHERE id = $1 AND user_id = $2
           RETURNING *`,
          [id, userId, input.title ?? null, input.content ?? null, input.scope ?? null],
        );
        const row = updated.rows[0];
        if (!row) return { status: 'not_found' };
        return { status: 'ok', item: mapQuickCommand(row) };
      });
    },

    async deleteQuickCommand(userId, id): Promise<QuickCommandDeleteResult> {
      if (!UUID_RE.test(id)) return { status: 'not_found' };
      return withTransaction(pool, async (client) => {
        const locked = await query<QuickCommandRow>(
          client,
          `SELECT * FROM quick_commands
           WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
           FOR UPDATE`,
          [id, userId],
        );
        if (!locked.rows[0]) return { status: 'not_found' };
        await query(
          client,
          `UPDATE quick_commands
           SET deleted_at = now(), version = version + 1, updated_at = now()
           WHERE id = $1 AND user_id = $2`,
          [id, userId],
        );
        return { status: 'ok' };
      });
    },
  };
}
