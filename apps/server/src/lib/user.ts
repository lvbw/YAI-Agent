import type { FastifyRequest } from 'fastify';
import { ERROR_CODES } from '@yai/shared';
import { AppError } from './errors';
import type { AuthService, AuthenticatedSession } from '../modules/auth/auth.service';

/**
 * 只接受 `Authorization: Bearer <accessToken>`；
 * 不再信任 `x-user-id` 等客户端自报身份。
 */
export function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

/** 鉴权中间件：缺失 / 无效 / 过期令牌统一返回 401 UNAUTHORIZED。 */
export async function requireAuth(request: FastifyRequest, auth: AuthService): Promise<AuthenticatedSession> {
  const token = extractBearerToken(request);
  if (!token) {
    throw new AppError(ERROR_CODES.UNAUTHORIZED, '未登录或登录已过期', { statusCode: 401 });
  }
  return auth.authenticate(token);
}

export async function requireUserId(request: FastifyRequest, auth: AuthService): Promise<string> {
  const session = await requireAuth(request, auth);
  return session.userId;
}
