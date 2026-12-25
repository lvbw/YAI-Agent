import type { AuthSessionResponse, AuthUser } from '@yai/shared';

function sanitizeUser(input: unknown): AuthUser | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) return null;
  if (record.plan !== 'free' && record.plan !== 'pro') return null;
  return {
    id: record.id,
    plan: record.plan,
    phone: typeof record.phone === 'string' ? record.phone : null,
    email: typeof record.email === 'string' ? record.email : null,
  };
}

/** 严格解析本机会话令牌存档；字段缺失或过期结构直接判无效。 */
export function parseAuthSession(raw: string | null | undefined): AuthSessionResponse | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.token !== 'string' || record.token.length < 10) return null;
  if (record.tokenType !== 'Bearer') return null;
  if (typeof record.expiresAt !== 'string' || !record.expiresAt) return null;
  if (typeof record.refreshToken !== 'string' || record.refreshToken.length < 10) return null;
  if (typeof record.refreshExpiresAt !== 'string' || !record.refreshExpiresAt) return null;
  const user = sanitizeUser(record.user);
  if (!user) return null;
  // 重新逐字段构造，丢弃未知字段。
  return {
    token: record.token,
    tokenType: 'Bearer',
    expiresAt: record.expiresAt,
    refreshToken: record.refreshToken,
    refreshExpiresAt: record.refreshExpiresAt,
    user,
  };
}

export function serializeAuthSession(session: AuthSessionResponse): string {
  return JSON.stringify({
    token: session.token,
    tokenType: 'Bearer',
    expiresAt: session.expiresAt,
    refreshToken: session.refreshToken,
    refreshExpiresAt: session.refreshExpiresAt,
    user: {
      id: session.user.id,
      plan: session.user.plan,
      phone: session.user.phone,
      email: session.user.email,
    },
  });
}

export function isSessionExpiredLocally(session: AuthSessionResponse, now: number = Date.now()): boolean {
  return new Date(session.refreshExpiresAt).getTime() <= now;
}
