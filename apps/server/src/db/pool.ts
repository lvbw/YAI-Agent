import { Pool } from 'pg';

export interface CreatePoolOptions {
  connectionString: string;
  max?: number;
  idleTimeoutMs?: number;
  connectionTimeoutMs?: number;
  ssl?: boolean;
  onError?: (error: Error) => void;
}

export function createPool(options: CreatePoolOptions): Pool {
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMs ?? 30_000,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 10_000,
    ...(options.ssl ? { ssl: true } : {}),
  });
  // 空闲连接异常不能导致进程崩溃；具体错误由调用方日志记录。
  pool.on('error', (error) => {
    options.onError?.(error);
  });
  return pool;
}
