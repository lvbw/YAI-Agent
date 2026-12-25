import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

export type DbClient = Pool | PoolClient;

/** 统一包装 pg 查询，避免各仓储重复处理泛型与参数类型。 */
export async function query<Row extends QueryResultRow>(
  db: DbClient,
  text: string,
  params?: unknown[],
): Promise<QueryResult<Row>> {
  return db.query<Row>(text, params);
}

/** 事务封装：回调抛错自动回滚，结束后释放连接。 */
export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * 保证用户行存在以满足外键完整性（幂等）。
 * 登录流程由 AuthService 按手机号 / 邮箱创建真实用户，此处仅作兜底。
 */
export async function ensureUserRow(db: DbClient, userId: string): Promise<void> {
  await query(db, `INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [userId]);
}

export function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}
