import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import { ERROR_CODES } from '@yai/shared';
import type { Env } from './env';
import { AppError } from './lib/errors';
import { AgentRuntime } from './modules/agents/agent-runtime';
import { createGateway } from './modules/models/create-gateway';
import type { ModelGateway } from './modules/models/model-gateway';
import { QuotaService } from './modules/quota/quota.service';
import { ShareService } from './modules/shares/share.service';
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
    allowedHeaders: ['content-type', 'x-user-id'],
  });

  const gateway = options.gateway ?? createGateway(env);
  const quota =
    options.quota ??
    new QuotaService({ freeMonthly: env.QUOTA_FREE_MONTHLY, proMonthly: env.QUOTA_PRO_MONTHLY });
  const shares = options.shares ?? new ShareService();
  const runtime = new AgentRuntime({
    gateway,
    mockDelayMs: env.MOCK_DELAY_MS,
    upstreamMode: env.YAI_MODEL_MODE === 'upstream',
  });

  registerHealthRoutes(app, { mode: env.YAI_MODEL_MODE, version: SERVER_VERSION });
  registerCatalogRoutes(app, { quota });
  registerChatRoutes(app, { quota, runtime });
  registerShareRoutes(app, { shares, env });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: { code: ERROR_CODES.NOT_FOUND, message: `接口不存在：${request.method} ${request.url}` },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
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
