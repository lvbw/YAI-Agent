import type { FastifyInstance } from 'fastify';
import type { ZodError, ZodType } from 'zod';
import {
  AuthCodeRequestSchema,
  AuthRefreshRequestSchema,
  AuthVerifyRequestSchema,
  ERROR_CODES,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { GuestService } from '../modules/guest/guest.service';

function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw invalidRequestError(parsed.error);
  }
  return parsed.data;
}

function invalidRequestError(error: ZodError): AppError {
  return new AppError(ERROR_CODES.INVALID_REQUEST, '请求参数不合法', {
    statusCode: 400,
    details: {
      issues: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    },
  });
}

/**
 * 验证码登录：POST /api/v1/auth/code、/verify、/refresh、/logout；
 * 游客体验会话：POST /api/v1/auth/guest（不建账号资产，仅 1 次内置通用对话）。
 * 请求体均使用 strictObject，额外字段直接 400；请求 IP 用于防刷限流。
 */
export function registerAuthRoutes(
  app: FastifyInstance,
  deps: { auth: AuthService; guest: GuestService },
): void {
  app.post('/api/v1/auth/guest', async (request) => deps.guest.issue({ ip: request.ip }));

  app.post('/api/v1/auth/code', async (request) => {
    const input = parseBody(AuthCodeRequestSchema, request.body);
    return deps.auth.requestCode({ ...input, ip: request.ip });
  });

  app.post('/api/v1/auth/verify', async (request) => {
    const input = parseBody(AuthVerifyRequestSchema, request.body);
    return deps.auth.verify({ ...input, ip: request.ip });
  });

  app.post('/api/v1/auth/refresh', async (request) => {
    const input = parseBody(AuthRefreshRequestSchema, request.body);
    return deps.auth.refresh(input.refreshToken);
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const session = await requireAuth(request, deps.auth);
    await deps.auth.logout(session.sessionId);
    reply.code(204).send();
  });
}
