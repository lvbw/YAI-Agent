import type { Pool } from 'pg';
import type { PlanId } from '@yai/shared';
import type { UserRecord, UserRepository } from '../types';
import { query, toDate } from '../../sql';

interface UserRow {
  id: string;
  phone: string | null;
  email: string | null;
  plan: PlanId;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    phone: row.phone,
    email: row.email,
    plan: row.plan,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

export function createPostgresUserRepository(pool: Pool): UserRepository {
  return {
    async ensure(id) {
      const result = await query<UserRow>(
        pool,
        `INSERT INTO users (id) VALUES ($1)
         ON CONFLICT (id) DO UPDATE SET id = users.id
         RETURNING *`,
        [id],
      );
      const row = result.rows[0];
      if (!row) throw new Error('ensure user returned no row');
      return mapUser(row);
    },

    async findById(id) {
      const result = await query<UserRow>(pool, 'SELECT * FROM users WHERE id = $1', [id]);
      const row = result.rows[0];
      return row ? mapUser(row) : null;
    },

    async findByPhone(phone) {
      const result = await query<UserRow>(pool, 'SELECT * FROM users WHERE phone = $1', [phone]);
      const row = result.rows[0];
      return row ? mapUser(row) : null;
    },

    async findByEmail(email) {
      const result = await query<UserRow>(pool, 'SELECT * FROM users WHERE email = $1', [email]);
      const row = result.rows[0];
      return row ? mapUser(row) : null;
    },

    async getOrCreateByIdentity(input) {
      const column = input.channel === 'phone' ? 'phone' : 'email';
      const result = await query<UserRow>(
        pool,
        `INSERT INTO users (id, ${column}) VALUES ($1, $2)
         ON CONFLICT (${column}) DO UPDATE SET updated_at = users.updated_at
         RETURNING *`,
        [input.id, input.target],
      );
      const row = result.rows[0];
      if (!row) throw new Error('getOrCreateByIdentity returned no row');
      return mapUser(row);
    },

    async setPlan(id, plan) {
      const result = await query<UserRow>(
        pool,
        'UPDATE users SET plan = $2, updated_at = now() WHERE id = $1 RETURNING *',
        [id, plan],
      );
      const row = result.rows[0];
      return row ? mapUser(row) : null;
    },
  };
}
