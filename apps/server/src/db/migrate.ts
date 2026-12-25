import { access, readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Pool } from 'pg';

const MIGRATION_LOCK_KEY = 728_163_427;

async function resolveMigrationsDir(explicit?: string): Promise<string> {
  const candidates = [
    explicit,
    process.env.MIGRATIONS_DIR,
    fileURLToPath(new URL('../../migrations/', import.meta.url)),
    // 生产镜像中 dist/migrate-cli.js 与 migrations/ 同属 /app
    fileURLToPath(new URL('../migrations/', import.meta.url)),
    path.resolve(process.cwd(), 'migrations'),
    path.resolve(process.cwd(), 'apps/server/migrations'),
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // 尝试下一个候选目录
    }
  }
  throw new Error(`找不到数据库迁移目录，已尝试: ${candidates.join(', ')}`);
}

/**
 * 顺序执行 migrations 目录下的 *.sql 脚本，已执行版本记录在 schema_migrations。
 * 幂等：可重复调用；使用 advisory lock 避免多实例并发迁移。
 */
export async function runMigrations(
  pool: Pool,
  options: { dir?: string } = {},
): Promise<{ dir: string; applied: string[]; skipped: string[] }> {
  const dir = await resolveMigrationsDir(options.dir);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
    const existing = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
    const appliedSet = new Set(existing.rows.map((row) => row.version));

    const applied: string[] = [];
    const skipped: string[] = [];
    for (const file of files) {
      if (appliedSet.has(file)) {
        skipped.push(file);
        continue;
      }
      const sql = await readFile(path.join(dir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`迁移失败: ${file}`, { cause: error });
      }
      applied.push(file);
    }
    return { dir, applied, skipped };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}
