import { createHash, randomBytes } from 'node:crypto';
import { ERROR_CODES, type GuestSessionResponse } from '@yai/shared';
import { AppError } from '../../lib/errors';
import { InMemoryRateLimiter } from '../../lib/rate-limiter';
import type { GuestRepository, GuestSessionRecord } from '../../db/repositories';

export const GUEST_TOKEN_PREFIX = 'gst_';

export interface GuestServiceOptions {
  repository: GuestRepository;
  sessionTtlSeconds?: number;
  maxPerIpPerHour?: number;
  now?: () => Date;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * 游客体验会话（PRD Q3 默认：游客 1 次内置通用对话）。
 * - 不创建 users 行、不写会话 / 消息 / 额度账本（游客不建账号资产）；
 * - 令牌 256-bit 随机值，只存 SHA-256 摘要；剩余次数通过仓储原子扣减；
 * - 发放按 IP 限流（进程内滑窗，多实例需换 Redis）。
 */
export class GuestService {
  private readonly repository: GuestRepository;
  private readonly sessionTtlSeconds: number;
  private readonly maxPerIpPerHour: number;
  private readonly now: () => Date;
  private readonly limiter: InMemoryRateLimiter;

  constructor(options: GuestServiceOptions) {
    this.repository = options.repository;
    this.sessionTtlSeconds = options.sessionTtlSeconds ?? 86_400;
    this.maxPerIpPerHour = options.maxPerIpPerHour ?? 20;
    this.now = options.now ?? (() => new Date());
    this.limiter = new InMemoryRateLimiter(() => this.now().getTime());
  }

  async issue(options: { ip?: string | null } = {}): Promise<GuestSessionResponse> {
    if (options.ip) {
      const result = this.limiter.consume(`guest:issue:ip:${options.ip}`, {
        limit: this.maxPerIpPerHour,
        windowMs: 60 * 60 * 1000,
      });
      if (!result.allowed) {
        throw new AppError(ERROR_CODES.RATE_LIMITED, '请求过于频繁，请稍后重试', {
          statusCode: 429,
          details: { retryAfterSeconds: result.retryAfterSeconds },
        });
      }
    }
    const now = this.now();
    const token = `${GUEST_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
    const expiresAt = new Date(now.getTime() + this.sessionTtlSeconds * 1000);
    const record = await this.repository.create({
      tokenHash: sha256Hex(token),
      expiresAt,
      remainingChats: 1,
    });
    return {
      guestToken: token,
      tokenType: 'Guest',
      expiresAt: record.expiresAt.toISOString(),
      remainingChats: record.remainingChats,
    };
  }

  private async findByToken(token: string): Promise<GuestSessionRecord | null> {
    if (!token.startsWith(GUEST_TOKEN_PREFIX)) return null;
    const record = await this.repository.findByTokenHash(sha256Hex(token));
    if (!record) return null;
    if (record.expiresAt.getTime() <= this.now().getTime()) return null;
    return record;
  }

  async authenticate(token: string): Promise<GuestSessionRecord | null> {
    return this.findByToken(token);
  }

  /** 原子消耗 1 次游客对话；已用完返回 GUEST_CHAT_EXHAUSTED（401，客户端据此引导登录）。 */
  async consumeChat(token: string): Promise<GuestSessionRecord> {
    const record = await this.findByToken(token);
    if (!record) {
      throw new AppError(ERROR_CODES.UNAUTHORIZED, '游客会话不存在或已过期，请重新获取', { statusCode: 401 });
    }
    if (record.remainingChats <= 0) {
      throw new AppError(ERROR_CODES.GUEST_CHAT_EXHAUSTED, '游客体验已用完，登录后继续使用内置模型', {
        statusCode: 401,
        details: { remainingChats: 0 },
      });
    }
    const consumed = await this.repository.consumeChat(record.id, this.now());
    if (!consumed) {
      const latest = await this.repository.findByTokenHash(record.tokenHash);
      if (!latest || latest.expiresAt.getTime() <= this.now().getTime()) {
        throw new AppError(ERROR_CODES.UNAUTHORIZED, '游客会话不存在或已过期，请重新获取', { statusCode: 401 });
      }
      throw new AppError(ERROR_CODES.GUEST_CHAT_EXHAUSTED, '游客体验已用完，登录后继续使用内置模型', {
        statusCode: 401,
        details: { remainingChats: latest.remainingChats },
      });
    }
    return consumed;
  }
}
