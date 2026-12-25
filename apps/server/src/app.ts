import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import type { Pool } from 'pg';
import { ERROR_CODES } from '@yai/shared';
import type { Env } from './env';
import { createPool } from './db/pool';
import { createPostgresRepositories, type Repositories } from './db/repositories';
import { AppError } from './lib/errors';
import { AgentRuntime } from './modules/agents/agent-runtime';
import { AuthService } from './modules/auth/auth.service';
import { ConversationService } from './modules/conversations/conversation.service';
import { createGateway } from './modules/models/create-gateway';
import type { ModelGateway } from './modules/models/model-gateway';
import { QuotaService } from './modules/quota/quota.service';
import { ShareService } from './modules/shares/share.service';
import { registerAuthRoutes } from './routes/auth';
import { registerCatalogRoutes } from './routes/catalog';
import { registerChatRoutes } from './routes/chat';
import { registerHealthRoutes } from './routes/health';
import { registerShareRoutes } from './routes/shares';

const SERVER_VERSION = '0.1.0';

export interface BuildAppOptions {
  env: Env;
  gateway?: ModelGateway;
  quota?: QuotaService;
  shares?: ShareService;
  conversations?: ConversationService;
  auth?: AuthService;
  /** 测试可注入替身；缺省按 env.DATABASE_URL 创建 Postgres 连接池与仓储。 */
  repositories?: Repositories;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { env } = options;
  const useLogger = options.logger ?? env.NODE_ENV !== 'test';

  const app = Fastify({
    logger: useLogger
      ? {
          level: env.LOG_LEVEL,
          ...(env.NODE_ENV === 'development' && env.LOG_LEVEL !== 'silent'
            ? {
                transport: {
                  target: 'pino-pretty',
                  options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
                },
              }
            : {}),
          // 密钥绝不允许进入日志
          redact: {
            paths: ['req.headers.authorization', 'req.headers["x-api-key"]', 'req.headers.cookie', 'apiKey', '*.apiKey'],
            censor: '[REDACTED]',
          },
        }
      : false,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: env.CORS_ORIGINS === '*' ? true : env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization'],
  });

  let pool: Pool | undefined;
  let repositories = options.repositories;
  if (!repositories) {
    if (!env.DATABASE_URL) {
      await app.close().catch(() => undefined);
      throw new Error('缺少环境变量 DATABASE_URL：服务端数据层已切换为 Postgres，请参考 .env.example 并执行 pnpm db:migrate');
    }
    pool = createPool({
      connectionString: env.DATABASE_URL,
      max: env.DATABASE_POOL_MAX,
      idleTimeoutMs: env.DATABASE_IDLE_TIMEOUT_MS,
      connectionTimeoutMs: env.DATABASE_CONNECTION_TIMEOUT_MS,
      ssl: env.DATABASE_SSL === 'require',
      onError: (error) => app.log.error({ err: error }, 'postgres pool error'),
    });
    const createdPool = pool;
    app.addHook('onClose', async () => {
      await createdPool.end();
    });
    repositories = createPostgresRepositories(createdPool);
  }

  const gateway = options.gateway ?? createGateway(env);
  const quota =
    options.quota ??
    new QuotaService({
      repository: repositories.quota,
      freeMonthly: env.QUOTA_FREE_MONTHLY,
      proMonthly: env.QUOTA_PRO_MONTHLY,
    });
  const shares = options.shares ?? new ShareService({ repository: repositories.shares });
  const auth =
    options.auth ??
    new AuthService({
      users: repositories.users,
      auth: repositories.auth,
      codeSecret: env.AUTH_CODE_SECRET,
      codeTtlSeconds: env.AUTH_CODE_TTL_SECONDS,
      codeResendCooldownSeconds: env.AUTH_CODE_RESEND_COOLDOWN_SECONDS,
      codeMaxPerHour: env.AUTH_CODE_MAX_PER_HOUR,
      codeMaxPerIpPerHour: env.AUTH_CODE_MAX_PER_IP_PER_HOUR,
      codeMaxAttempts: env.AUTH_CODE_MAX_ATTEMPTS,
      verifyMaxPerIp: env.AUTH_VERIFY_MAX_PER_IP,
      accessTokenTtlSeconds: env.AUTH_ACCESS_TTL_SECONDS,
      refreshTokenTtlSeconds: env.AUTH_REFRESH_TTL_SECONDS,
      echoCode: env.NODE_ENV !== 'production',
    });
  const conversations =
    options.conversations ??
    new ConversationService({
      sessions: repositories.sessions,
      messages: repositories.messages,
    });
  const runtime = new AgentRuntime({
    gateway,
    mockDelayMs: env.MOCK_DELAY_MS,
    upstreamMode: env.YAI_MODEL_MODE === 'upstream',
  });

  registerHealthRoutes(app, { mode: env.YAI_MODEL_MODE, version: SERVER_VERSION });
  registerAuthRoutes(app, { auth });
  registerCatalogRoutes(app, { quota, auth });
  registerChatRoutes(app, { quota, runtime, conversations, auth });
  registerShareRoutes(app, { shares, auth, env });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: { code: ERROR_CODES.NOT_FOUND, message: `接口不存在：${request.method} ${request.url}` },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      if (error.code === ERROR_CODES.RATE_LIMITED) {
        const retryAfter = error.details?.retryAfterSeconds;
        if (typeof retryAfter === 'number') reply.header('retry-after', String(retryAfter));
      }
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.actions ? { actions: error.actions } : {}),
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }

    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: { code: ERROR_CODES.INVALID_REQUEST, message: '请求参数不合法' },
      });
    }

    const rawStatus = (error as { statusCode?: unknown }).statusCode;
    const statusCode = typeof rawStatus === 'number' ? rawStatus : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: { code: ERROR_CODES.INVALID_REQUEST, message: '请求参数不合法' },
      });
    }

    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send({
      error: { code: ERROR_CODES.INTERNAL_ERROR, message: '服务暂时不可用，请稍后重试' },
    });
  });

  return app;
}
