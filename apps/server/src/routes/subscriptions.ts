import type { FastifyInstance } from 'fastify';
import type { ZodType } from 'zod';
import {
  ERROR_CODES,
  SubscriptionRestoreRequestSchema,
  SubscriptionVerifyRequestSchema,
  type SubscriptionRestoreRequest,
  type SubscriptionRestoreResponse,
  type SubscriptionStatusResponse,
  type SubscriptionVerifyRequest,
  type SubscriptionVerifyResponse,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { SubscriptionService } from '../modules/subscriptions/subscription.service';

function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, '请求参数不合法', {
      statusCode: 400,
      details: {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }
  return parsed.data;
}

/**
 * IAP 订阅：POST /api/v1/subscriptions/verify、/restore，GET /api/v1/subscriptions。
 * 需要登录（游客购买前必须登录）；请求体 strictObject 拒绝 apiKey 等额外字段。
 * 收据 / purchaseToken 不写日志、不进入响应。
 */
export function registerSubscriptionRoutes(
  app: FastifyInstance,
  deps: { subscriptions: SubscriptionService; auth: AuthService },
): void {
  app.post('/api/v1/subscriptions/verify', async (request): Promise<SubscriptionVerifyResponse> => {
    const session = await requireAuth(request, deps.auth);
    const input = parseBody<SubscriptionVerifyRequest>(SubscriptionVerifyRequestSchema, request.body);
    return deps.subscriptions.verify(session.userId, input);
  });

  app.post('/api/v1/subscriptions/restore', async (request): Promise<SubscriptionRestoreResponse> => {
    const session = await requireAuth(request, deps.auth);
    const input = parseBody<SubscriptionRestoreRequest>(SubscriptionRestoreRequestSchema, request.body);
    return deps.subscriptions.restore(session.userId, input);
  });

  app.get('/api/v1/subscriptions', async (request): Promise<SubscriptionStatusResponse> => {
    const session = await requireAuth(request, deps.auth);
    return deps.subscriptions.getStatus(session.userId);
  });
}
