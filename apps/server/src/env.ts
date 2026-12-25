import { z } from 'zod';
import { isLocalEndpoint } from '@yai/shared';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('*'),

  /** mock = 本地演示（不调用上游）；upstream = 调用 YAI 云 / 合规 API 网关 */
  YAI_MODEL_MODE: z.enum(['mock', 'upstream']).default('mock'),
  YAI_CLOUD_BASE_URL: z.string().default(''),
  YAI_CLOUD_API_KEY: z.string().default(''),
  YAI_CLOUD_MODEL_FAST: z.string().default(''),
  YAI_CLOUD_MODEL_DEEP: z.string().default(''),

  /** 上游网关：首包超时、流式空闲超时、失败重试（仅 YAI_MODEL_MODE=upstream 生效） */
  YAI_UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(15_000),
  YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(60_000),
  YAI_UPSTREAM_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  YAI_UPSTREAM_RETRY_BASE_DELAY_MS: z.coerce.number().int().nonnegative().max(10_000).default(300),
  YAI_UPSTREAM_RETRY_MAX_DELAY_MS: z.coerce.number().int().nonnegative().max(30_000).default(5_000),

  /** token → 额度点换算（测试值，最终由商业化配置决定） */
  YAI_POINTS_PER_1K_FAST: z.coerce.number().nonnegative().default(0.5),
  YAI_POINTS_PER_1K_DEEP: z.coerce.number().nonnegative().default(2),

  QUOTA_FREE_MONTHLY: z.coerce.number().int().positive().default(100),
  QUOTA_PRO_MONTHLY: z.coerce.number().int().positive().default(1200),

  SHARE_WEB_BASE_URL: z.string().default('http://localhost:3000'),
  /** Mock 流式输出间隔（毫秒），测试中设为 0 */
  MOCK_DELAY_MS: z.coerce.number().int().nonnegative().default(12),

  /** 验证码登录：HMAC 密钥（生产环境必填）、有效期、发送冷却与限流 */
  AUTH_CODE_SECRET: z.string().default('dev-insecure-auth-code-secret'),
  AUTH_CODE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  AUTH_CODE_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().nonnegative().default(60),
  AUTH_CODE_MAX_PER_HOUR: z.coerce.number().int().positive().default(5),
  AUTH_CODE_MAX_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(20),
  AUTH_CODE_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  AUTH_VERIFY_MAX_PER_IP: z.coerce.number().int().positive().default(20),
  AUTH_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(7200),
  AUTH_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),

  /** Postgres 连接串；服务端启动（未注入仓储时）必填，见 .env.example */
  DATABASE_URL: z.string().default(''),
  DATABASE_SSL: z.enum(['disable', 'require']).default('disable'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(30_000),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(10_000),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const env = EnvSchema.parse(source);
  if (env.YAI_MODEL_MODE === 'upstream') {
    const required = ['YAI_CLOUD_BASE_URL', 'YAI_CLOUD_API_KEY', 'YAI_CLOUD_MODEL_FAST', 'YAI_CLOUD_MODEL_DEEP'] as const;
    const missing = required.filter((key) => !(source[key] ?? '').trim());
    if (missing.length > 0) {
      throw new Error(`YAI_MODEL_MODE=upstream 缺少环境变量: ${missing.join(', ')}`);
    }
    validateCloudBaseUrl(env.YAI_CLOUD_BASE_URL, env.NODE_ENV);
  }
  if (env.NODE_ENV === 'production' && !source.AUTH_CODE_SECRET) {
    throw new Error('生产环境必须设置 AUTH_CODE_SECRET（用于验证码 HMAC 摘要）');
  }
  return env;
}

function validateCloudBaseUrl(raw: string, nodeEnv: Env['NODE_ENV']): void {
  const value = raw.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('YAI_CLOUD_BASE_URL 必须是合法的 http(s) URL');
  }
  if (url.username || url.password) {
    throw new Error('YAI_CLOUD_BASE_URL 不能包含用户名或密码');
  }
  if (url.protocol === 'https:') return;
  if (url.protocol !== 'http:') {
    throw new Error('YAI_CLOUD_BASE_URL 仅支持 http(s) 协议');
  }
  if (nodeEnv === 'production') {
    throw new Error('生产环境 YAI_CLOUD_BASE_URL 必须使用 https://');
  }
  if (!isLocalEndpoint(value)) {
    throw new Error('非本地上游 YAI_CLOUD_BASE_URL 必须使用 https://（仅本地 mock upstream 允许 http://）');
  }
}
