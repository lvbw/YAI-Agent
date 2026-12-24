import { createPool } from './pool';
import { runMigrations } from './migrate';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('缺少环境变量 DATABASE_URL，请参考 .env.example 配置 Postgres 连接');
  process.exit(1);
}

const pool = createPool({
  connectionString,
  max: 1,
  ssl: process.env.DATABASE_SSL === 'require',
  onError: (error) => console.error('[db] pool error:', error.message),
});

try {
  const result = await runMigrations(pool);
  console.log(
    `[db] migrations dir=${result.dir} applied=${result.applied.length} skipped=${result.skipped.length}` +
      (result.applied.length > 0 ? ` (${result.applied.join(', ')})` : ''),
  );
} catch (error) {
  console.error('[db] migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
