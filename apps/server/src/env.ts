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

  /** 游客体验：不建账号资产，仅 1 次内置通用对话；令牌有效期与每 IP 发放限流 */
  GUEST_SESSION_TTL_SECONDS: z.coerce.number().int().positive().max(2_592_000).default(86_400),
  GUEST_MAX_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(20),

  /**
   * IAP 订阅收据校验：mock = 本地可验证的模拟商店（零外部依赖）；
   * live = 调用 Apple verifyReceipt / Google Play Developer API（需下方凭据）。
   */
  IAP_MODE: z.enum(['mock', 'live']).default('mock'),
  IAP_PROVIDER_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(10_000),
  /** 允许的 Pro 商品 ID（逗号分隔），默认 yai.pro.monthly,yai.pro.yearly */
  IAP_PRODUCT_IDS: z.string().default('yai.pro.monthly,yai.pro.yearly'),
  /** Apple App Store 收据校验：共享密钥（必填）、可选 bundle id 校验、生产 / 沙箱端点 */
  IAP_APPLE_SHARED_SECRET: z.string().default(''),
  IAP_APPLE_BUNDLE_ID: z.string().default(''),
  IAP_APPLE_BASE_URL: z.string().default('https://buy.itunes.apple.com'),
  IAP_APPLE_SANDBOX_BASE_URL: z.string().default('https://sandbox.itunes.apple.com'),
  /** Google Play Developer API：OAuth2 access token、包名、端点（access token 生产建议由服务账号刷新） */
  IAP_GOOGLE_ACCESS_TOKEN: z.string().default(''),
  IAP_GOOGLE_PACKAGE_NAME: z.string().default(''),
  IAP_GOOGLE_BASE_URL: z.string().default('https://androidpublisher.googleapis.com'),

  /** Postgres 连接串；服务端启动（未注入仓储时）必填，见 .env.example */
  DATABASE_URL: z.string().default(''),
  DATABASE_SSL: z.enum(['disable', 'require']).default('disable'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(30_000),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(10_000),

  /** 对象存储（附件与产物）：本地磁盘驱动；S3 兼容驱动待凭据接入 */
  STORAGE_DRIVER: z.enum(['local']).default('local'),
  /** 本地存储根目录；留空时使用 <cwd>/data/storage */
  YAI_STORAGE_DIR: z.string().default(''),
  /** 对外可访问的服务端根地址（用于拼预签名上传 URL）；留空返回相对路径 */
  PUBLIC_API_BASE_URL: z.string().default(''),
  YAI_UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(900),

  /** 文档 embedding：mock = 本地确定性哈希向量；openai-compatible = 外部 /embedding 接口 */
  YAI_EMBEDDING_MODE: z.enum(['mock', 'openai-compatible']).default('mock'),
  YAI_EMBEDDING_BASE_URL: z.string().default(''),
  YAI_EMBEDDING_API_KEY: z.string().default(''),
  YAI_EMBEDDING_MODEL: z.string().default(''),
  YAI_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(8).max(4096).default(384),
  YAI_EMBEDDING_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(15_000),
  YAI_EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(256).default(64),

  /** 研究检索：mock = 本地语料；tavily / searxng = 真实搜索 API */
  YAI_SEARCH_MODE: z.enum(['mock', 'tavily', 'searxng']).default('mock'),
  YAI_SEARCH_BASE_URL: z.string().default(''),
  YAI_SEARCH_API_KEY: z.string().default(''),
  YAI_SEARCH_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(12_000),
  YAI_FETCH_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(12_000),
  YAI_FETCH_MAX_BYTES: z.coerce.number().int().positive().max(10 * 1024 * 1024).default(2 * 1024 * 1024),
  YAI_FETCH_MAX_REDIRECTS: z.coerce.number().int().min(0).max(10).default(3),
  /** 是否允许抓取本机 / 私有网段（仅本地联调与测试；生产环境禁止） */
  YAI_ALLOW_PRIVATE_FETCH: z
    .string()
    .default('false')
    .transform((value) => value === 'true' || value === '1'),

  /** 研究 / 文档管线参数 */
  YAI_RESEARCH_MIN_SOURCES: z.coerce.number().int().min(3).max(10).default(5),
  YAI_RESEARCH_MAX_SOURCES: z.coerce.number().int().min(3).max(12).default(8),
  YAI_RESEARCH_QUERY_LIMIT: z.coerce.number().int().min(1).max(20).default(8),
  YAI_DOCUMENT_TOP_K: z.coerce.number().int().min(1).max(20).default(5),
  /** 余弦距离上限（distance = 1 - cosine similarity）；超过视为无依据；0 = 按模式自动（mock 0.92 / 外部 0.45） */
  YAI_DOCUMENT_MAX_DISTANCE: z.coerce.number().min(0).max(2).default(0),
  YAI_CHUNK_SIZE: z.coerce.number().int().min(100).max(4000).default(800),
  YAI_CHUNK_OVERLAP: z.coerce.number().int().min(0).max(1000).default(100),
  /** PDF 导出中文字体路径（留空自动探测常见 Noto / 文泉驿字体） */
  YAI_PDF_FONT_PATH: z.string().default(''),

  /**
   * v1.1 个性化 P1 feature flags（默认关闭；demo/test 环境可显式开启，生产保持关闭）。
   * 关闭时 P1 接口返回 403 FEATURE_DISABLED，P0 与 v1.0 主线零影响。
   */
  FEATURE_MEMORY: z
    .string()
    .default('false')
    .transform((value) => value === 'true' || value === '1'),
  FEATURE_CUSTOM_AGENTS: z
    .string()
    .default('false')
    .transform((value) => value === 'true' || value === '1'),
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
    validateServiceBaseUrl(env.YAI_CLOUD_BASE_URL, env.NODE_ENV, 'YAI_CLOUD_BASE_URL');
  }
  if (env.YAI_EMBEDDING_MODE === 'openai-compatible') {
    const required = ['YAI_EMBEDDING_BASE_URL', 'YAI_EMBEDDING_MODEL'] as const;
    const missing = required.filter((key) => !(source[key] ?? '').trim());
    if (missing.length > 0) {
      throw new Error(`YAI_EMBEDDING_MODE=openai-compatible 缺少环境变量: ${missing.join(', ')}`);
    }
    validateServiceBaseUrl(env.YAI_EMBEDDING_BASE_URL, env.NODE_ENV, 'YAI_EMBEDDING_BASE_URL');
    if (!isLocalEndpoint(env.YAI_EMBEDDING_BASE_URL) && !(source.YAI_EMBEDDING_API_KEY ?? '').trim()) {
      throw new Error('YAI_EMBEDDING_MODE=openai-compatible 非本地端点必须设置 YAI_EMBEDDING_API_KEY');
    }
  }
  if (env.YAI_SEARCH_MODE === 'tavily') {
    if (!(source.YAI_SEARCH_API_KEY ?? '').trim()) {
      throw new Error('YAI_SEARCH_MODE=tavily 缺少环境变量: YAI_SEARCH_API_KEY');
    }
    const baseUrl = env.YAI_SEARCH_BASE_URL.trim() || 'https://api.tavily.com';
    validateServiceBaseUrl(baseUrl, env.NODE_ENV, 'YAI_SEARCH_BASE_URL');
  }
  if (env.YAI_SEARCH_MODE === 'searxng') {
    if (!env.YAI_SEARCH_BASE_URL.trim()) {
      throw new Error('YAI_SEARCH_MODE=searxng 缺少环境变量: YAI_SEARCH_BASE_URL');
    }
    validateServiceBaseUrl(env.YAI_SEARCH_BASE_URL, env.NODE_ENV, 'YAI_SEARCH_BASE_URL');
  }
  if (env.NODE_ENV === 'production' && env.YAI_ALLOW_PRIVATE_FETCH) {
    throw new Error('生产环境禁止 YAI_ALLOW_PRIVATE_FETCH=true（研究抓取必须阻止私有网段 / SSRF）');
  }
  if (env.YAI_CHUNK_OVERLAP >= env.YAI_CHUNK_SIZE) {
    throw new Error('YAI_CHUNK_OVERLAP 必须小于 YAI_CHUNK_SIZE');
  }
  if (env.YAI_RESEARCH_MIN_SOURCES > env.YAI_RESEARCH_MAX_SOURCES) {
    throw new Error('YAI_RESEARCH_MIN_SOURCES 不能大于 YAI_RESEARCH_MAX_SOURCES');
  }
  if (env.NODE_ENV === 'production' && !source.AUTH_CODE_SECRET) {
    throw new Error('生产环境必须设置 AUTH_CODE_SECRET（用于验证码 HMAC 摘要）');
  }
  const productIds = env.IAP_PRODUCT_IDS.split(',').map((item) => item.trim()).filter(Boolean);
  if (productIds.length === 0) {
    throw new Error('IAP_PRODUCT_IDS 至少需要配置一个 Pro 商品 ID');
  }
  if (env.IAP_MODE === 'live') {
    const missing: string[] = [];
    if (!env.IAP_APPLE_SHARED_SECRET.trim()) missing.push('IAP_APPLE_SHARED_SECRET');
    if (!env.IAP_GOOGLE_ACCESS_TOKEN.trim()) missing.push('IAP_GOOGLE_ACCESS_TOKEN');
    if (!env.IAP_GOOGLE_PACKAGE_NAME.trim()) missing.push('IAP_GOOGLE_PACKAGE_NAME');
    if (missing.length > 0) {
      throw new Error(`IAP_MODE=live 缺少环境变量: ${missing.join(', ')}`);
    }
    validateServiceBaseUrl(env.IAP_APPLE_BASE_URL, env.NODE_ENV, 'IAP_APPLE_BASE_URL');
    validateServiceBaseUrl(env.IAP_APPLE_SANDBOX_BASE_URL, env.NODE_ENV, 'IAP_APPLE_SANDBOX_BASE_URL');
    validateServiceBaseUrl(env.IAP_GOOGLE_BASE_URL, env.NODE_ENV, 'IAP_GOOGLE_BASE_URL');
  }
  return env;
}

/** 解析逗号分隔的 Pro 商品 ID（去空白与去重）；空串时回退默认值。 */
export function getIapProductIds(env: Pick<Env, 'IAP_PRODUCT_IDS'>): string[] {
  const parsed = env.IAP_PRODUCT_IDS.split(',').map((item) => item.trim()).filter(Boolean);
  return parsed.length > 0 ? [...new Set(parsed)] : ['yai.pro.monthly', 'yai.pro.yearly'];
}

/** 读取个性化 P1 feature flags（GET /api/v1/config 与 P1 路由共用）。 */
export function getFeatureFlags(env: Pick<Env, 'FEATURE_MEMORY' | 'FEATURE_CUSTOM_AGENTS'>): {
  memory: boolean;
  customAgents: boolean;
} {
  return { memory: env.FEATURE_MEMORY, customAgents: env.FEATURE_CUSTOM_AGENTS };
}

export function validateServiceBaseUrl(raw: string, nodeEnv: Env['NODE_ENV'], name = 'YAI_CLOUD_BASE_URL'): void {
  const value = raw.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} 必须是合法的 http(s) URL`);
  }
  if (url.username || url.password) {
    throw new Error(`${name} 不能包含用户名或密码`);
  }
  if (url.protocol === 'https:') return;
  if (url.protocol !== 'http:') {
    throw new Error(`${name} 仅支持 http(s) 协议`);
  }
  if (nodeEnv === 'production') {
    throw new Error(`生产环境 ${name} 必须使用 https://`);
  }
  if (!isLocalEndpoint(value)) {
    throw new Error(`非本地上游 ${name} 必须使用 https://（仅本地 mock upstream 允许 http://）`);
  }
}
