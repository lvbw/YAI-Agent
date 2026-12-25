import type { GuestSessionResponse } from '@yai/shared';

/** 严格解析游客体验会话（存 Keychain / Keystore，不写 AsyncStorage）。 */
export function parseGuestSession(raw: string | null | undefined): GuestSessionResponse | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.guestToken !== 'string' || !record.guestToken.startsWith('gst_')) return null;
  if (record.tokenType !== 'Guest') return null;
  if (typeof record.expiresAt !== 'string' || !record.expiresAt) return null;
  if (typeof record.remainingChats !== 'number' || !Number.isFinite(record.remainingChats)) return null;
  return {
    guestToken: record.guestToken,
    tokenType: 'Guest',
    expiresAt: record.expiresAt,
    remainingChats: Math.max(0, Math.trunc(record.remainingChats)),
  };
}

export function serializeGuestSession(session: GuestSessionResponse): string {
  return JSON.stringify({
    guestToken: session.guestToken,
    tokenType: 'Guest',
    expiresAt: session.expiresAt,
    remainingChats: Math.max(0, Math.trunc(session.remainingChats)),
  });
}

/** 本地判断游客是否还能体验 1 次内置对话（未过期且剩余次数 > 0）。 */
export function guestSessionAvailable(
  session: GuestSessionResponse | null,
  now: number = Date.now(),
): boolean {
  if (!session) return false;
  if (session.remainingChats <= 0) return false;
  return new Date(session.expiresAt).getTime() > now;
}
