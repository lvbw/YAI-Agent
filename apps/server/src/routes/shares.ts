import type { FastifyInstance } from 'fastify';
import { CreateShareRequestSchema, ERROR_CODES, type CreateShareResponse } from '@yai/shared';
import type { Env } from '../env';
import { AppError } from '../lib/errors';
import { getUserId } from '../lib/user';
import type { ShareService } from '../modules/shares/share.service';

/**
 * Web 只读分享页接口。
 * TODO(全栈)：POST / DELETE 需接入登录鉴权并校验资源归属；当前脚手架为开放接口。
 * 请求体使用 strictObject 白名单，任何 apiKey 等额外字段都会被拒绝。
 */
export function registerShareRoutes(
  app: FastifyInstance,
  deps: { shares: ShareService; env: Env },
): void {
  app.post('/api/v1/shares', async (request, reply) => {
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

    const snapshot = await deps.shares.create(parsed.data, { userId: getUserId(request) });
    const base = deps.env.SHARE_WEB_BASE_URL.replace(/\/+$/, '');
    const response: CreateShareResponse = {
      token: snapshot.token,
      url: `${base}/s/${snapshot.token}`,
      createdAt: snapshot.createdAt,
    };
    reply.code(201);
    return response;
  });

  app.get('/api/v1/shares/:token', async (request) => {
    const { token } = request.params as { token: string };
    return deps.shares.get(token);
  });

  app.delete('/api/v1/shares/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    await deps.shares.revoke(token);
    reply.code(204).send();
  });
}
