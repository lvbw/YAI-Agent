import type { FastifyInstance } from 'fastify';
import {
  CreateShareRequestSchema,
  ERROR_CODES,
  type CreateShareResponse,
  type ShareListResponse,
} from '@yai/shared';
import type { Env } from '../env';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { ShareService } from '../modules/shares/share.service';

/**
 * Web 只读分享页接口。
 * - GET 公开只读（无需登录），不存在 404、已撤销 / 过期 410；
 * - POST / DELETE 需要验证后的登录会话（401），撤销校验归属（403）。
 * 请求体使用 strictObject 白名单，任何 apiKey 等额外字段都会被拒绝。
 */
export function registerShareRoutes(
  app: FastifyInstance,
  deps: { shares: ShareService; auth: AuthService; env: Env },
): void {
  app.post('/api/v1/shares', async (request, reply) => {
    const session = await requireAuth(request, deps.auth);

    const parsed = CreateShareRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, '分享内容不合法（只允许白名单字段）', {
        statusCode: 400,
        details: {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      });
    }

    const snapshot = await deps.shares.create(parsed.data, { userId: session.userId });
    const base = deps.env.SHARE_WEB_BASE_URL.replace(/\/+$/, '');
    const response: CreateShareResponse = {
      token: snapshot.token,
      url: `${base}/s/${snapshot.token}`,
      createdAt: snapshot.createdAt,
    };
    reply.code(201);
    return response;
  });

  /** 我创建的分享列表（管理 / 撤销）。 */
  app.get('/api/v1/shares', async (request): Promise<ShareListResponse> => {
    const session = await requireAuth(request, deps.auth);
    const base = deps.env.SHARE_WEB_BASE_URL.replace(/\/+$/, '');
    const shares = await deps.shares.list(session.userId);
    return {
      shares: shares.map((item) => ({
        ...item,
        url: `${base}/s/${item.token}`,
      })),
    };
  });

  app.get('/api/v1/shares/:token', async (request) => {
    const { token } = request.params as { token: string };
    return deps.shares.get(token);
  });

  app.delete('/api/v1/shares/:token', async (request, reply) => {
    const session = await requireAuth(request, deps.auth);
    const { token } = request.params as { token: string };
    await deps.shares.revoke(token, { userId: session.userId });
    reply.code(204).send();
  });
}
