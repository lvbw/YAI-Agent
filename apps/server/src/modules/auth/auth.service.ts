import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  ERROR_CODES,
  type AuthChannel,
  type AuthCodeResponse,
  type AuthSessionResponse,
  type AuthUser,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import { InMemoryRateLimiter } from '../../lib/rate-limiter';
import type { AuthRepository, UserRecord, UserRepository } from '../../db/repositories';

const TOKEN_BYTES = 32;
const VERIFY_IP_WINDOW_SECONDS = 15 * 60;

/**
 * 验证码发送通道扩展点。当前未接入短信 / 邮件供应商，默认 noop；
 * 非生产环境由响应中的 devCode 支持本地联调，生产环境不返回验证码。
 */
export interface VerificationCodeSender {
  send(input: { channel: AuthChannel; target: string; code: string; expiresAt: Date }): Promise<void> | void;
}

export interface AuthServiceOptions {
  users: UserRepository;
  auth: AuthRepository;
  /** 验证码 HMAC 摘要密钥（环境变量 AUTH_CODE_SECRET，生产必填）。 */
  codeSecret: string;
  codeTtlSeconds?: number;
  codeResendCooldownSeconds?: number;
  codeMaxPerHour?: number;
  codeMaxPerIpPerHour?: number;
  /** 单条验证码最多允许的错误尝试次数（含成功后作废）。 */
  codeMaxAttempts?: number;
  /** 单 IP 在 15 分钟窗口内的验证码校验次数上限。 */
  verifyMaxPerIp?: number;
  accessTokenTtlSeconds?: number;
  refreshTokenTtlSeconds?: number;
  now?: () => Date;
  codeSender?: VerificationCodeSender;
  /** 是否在响应中返回 devCode；仅应设为非生产环境。 */
  echoCode?: boolean;
}

export interface AuthenticatedSession {
  userId: string;
  sessionId: string;
  user: AuthUser;
}

/** 身份标识归一化：手机号去首尾空白，邮箱统一小写。 */
export function normalizeAuthTarget(channel: AuthChannel, target: string): string {
  const trimmed = target.trim();
  return channel === 'email' ? trimmed.toLowerCase() : trimmed;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeEqualHex(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

function toAuthUser(user: UserRecord): AuthUser {
  return { id: user.id, plan: user.plan, phone: user.phone, email: user.email };
}

const noopCodeSender: VerificationCodeSender = { send() {} };

/**
 * 验证码登录与会话服务。
 * - 验证码：6 位数字，默认 5 分钟有效，只存 HMAC 摘要；同一身份只保留最新一条有效验证码。
 * - 会话：access token（默认 2 小时）+ refresh token（默认 30 天），只存 SHA-256 摘要。
 * - refresh 轮换两枚令牌并作废旧令牌；logout 撤销整个会话（access 与 refresh 同时失效）。
 * - 防刷：验证码发送冷却 / 每身份每小时 / 每 IP 每小时；校验按单码尝试次数与每 IP 窗口限流。
 */
export class AuthService {
  private readonly users: UserRepository;
  private readonly auth: AuthRepository;
  private readonly codeSecret: string;
  private readonly codeTtlSeconds: number;
  private readonly codeResendCooldownSeconds: number;
  private readonly codeMaxPerHour: number;
  private readonly codeMaxPerIpPerHour: number;
  private readonly codeMaxAttempts: number;
  private readonly verifyMaxPerIp: number;
  private readonly accessTokenTtlSeconds: number;
  private readonly refreshTokenTtlSeconds: number;
  private readonly now: () => Date;
  private readonly limiter: InMemoryRateLimiter;
  private readonly codeSender: VerificationCodeSender;
  private readonly echoCode: boolean;

  constructor(options: AuthServiceOptions) {
    this.users = options.users;
    this.auth = options.auth;
    this.codeSecret = options.codeSecret;
    this.codeTtlSeconds = options.codeTtlSeconds ?? 300;
    this.codeResendCooldownSeconds = options.codeResendCooldownSeconds ?? 60;
    this.codeMaxPerHour = options.codeMaxPerHour ?? 5;
    this.codeMaxPerIpPerHour = options.codeMaxPerIpPerHour ?? 20;
    this.codeMaxAttempts = options.codeMaxAttempts ?? 5;
    this.verifyMaxPerIp = options.verifyMaxPerIp ?? 20;
    this.accessTokenTtlSeconds = options.accessTokenTtlSeconds ?? 7200;
    this.refreshTokenTtlSeconds = options.refreshTokenTtlSeconds ?? 2_592_000;
    this.now = options.now ?? (() => new Date());
    this.limiter = new InMemoryRateLimiter(() => this.now().getTime());
    this.codeSender = options.codeSender ?? noopCodeSender;
    this.echoCode = options.echoCode ?? false;
  }

  private hashCode(channel: AuthChannel, target: string, code: string): string {
    return createHmac('sha256', this.codeSecret).update(`${channel}:${target}:${code}`).digest('hex');
  }

  private generateToken(): string {
    return randomBytes(TOKEN_BYTES).toString('base64url');
  }

  private rateLimitError(retryAfterSeconds: number, message: string): AppError {
    return new AppError(ERROR_CODES.RATE_LIMITED, message, {
      statusCode: 429,
      details: { retryAfterSeconds },
    });
  }

  private invalidCodeError(): AppError {
    return new AppError(ERROR_CODES.AUTH_CODE_INVALID, '验证码不正确或已失效，请重新获取', { statusCode: 400 });
  }

  private unauthorizedError(message = '未登录或登录已过期'): AppError {
    return new AppError(ERROR_CODES.UNAUTHORIZED, message, { statusCode: 401 });
  }

  async requestCode(input: { channel: AuthChannel; target: string; ip?: string | null }): Promise<AuthCodeResponse> {
    const target = normalizeAuthTarget(input.channel, input.target);

    if (this.codeResendCooldownSeconds > 0) {
      const cooldown = this.limiter.consume(`code:cooldown:${input.channel}:${target}`, {
        limit: 1,
        windowMs: this.codeResendCooldownSeconds * 1000,
      });
      if (!cooldown.allowed) {
        throw this.rateLimitError(
          cooldown.retryAfterSeconds,
          `验证码发送过于频繁，请 ${cooldown.retryAfterSeconds} 秒后重试`,
        );
      }
    }

    const hourly = this.limiter.consume(`code:hour:${input.channel}:${target}`, {
      limit: this.codeMaxPerHour,
      windowMs: 60 * 60 * 1000,
    });
    if (!hourly.allowed) {
      throw this.rateLimitError(hourly.retryAfterSeconds, '该账号验证码请求次数过多，请稍后重试');
    }

    if (input.ip) {
      const ipLimit = this.limiter.consume(`code:hour:ip:${input.ip}`, {
        limit: this.codeMaxPerIpPerHour,
        windowMs: 60 * 60 * 1000,
      });
      if (!ipLimit.allowed) {
        throw this.rateLimitError(ipLimit.retryAfterSeconds, '请求过于频繁，请稍后重试');
      }
    }

    const now = this.now();
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const expiresAt = new Date(now.getTime() + this.codeTtlSeconds * 1000);
    await this.auth.createCode({
      channel: input.channel,
      target,
      codeHash: this.hashCode(input.channel, target, code),
      expiresAt,
    });
    await this.codeSender.send({ channel: input.channel, target, code, expiresAt });

    return {
      ok: true,
      expiresInSeconds: this.codeTtlSeconds,
      resendAfterSeconds: this.codeResendCooldownSeconds,
      ...(this.echoCode ? { devCode: code } : {}),
    };
  }

  async verify(input: {
    channel: AuthChannel;
    target: string;
    code: string;
    ip?: string | null;
  }): Promise<AuthSessionResponse> {
    const target = normalizeAuthTarget(input.channel, input.target);

    if (input.ip) {
      const ipLimit = this.limiter.consume(`verify:window:ip:${input.ip}`, {
        limit: this.verifyMaxPerIp,
        windowMs: VERIFY_IP_WINDOW_SECONDS * 1000,
      });
      if (!ipLimit.allowed) {
        throw this.rateLimitError(ipLimit.retryAfterSeconds, '验证尝试过于频繁，请稍后重试');
      }
    }

    const now = this.now();
    const record = await this.auth.findActiveCode({ channel: input.channel, target, now });
    if (!record) throw this.invalidCodeError();

    const attempted = await this.auth.incrementCodeAttempts(record.id);
    const attempts = attempted?.attempts ?? record.attempts + 1;
    const expectedHash = attempted?.codeHash ?? record.codeHash;
    const matches = safeEqualHex(expectedHash, this.hashCode(input.channel, target, input.code));
    if (!matches || attempts > this.codeMaxAttempts) {
      if (attempts >= this.codeMaxAttempts) await this.auth.consumeCode(record.id, now);
      throw this.invalidCodeError();
    }

    const consumed = await this.auth.consumeCode(record.id, now);
    if (!consumed) throw this.invalidCodeError();

    const user = await this.users.getOrCreateByIdentity({
      id: `usr_${randomUUID()}`,
      channel: input.channel,
      target,
    });
    return this.createSessionResponse(user, now);
  }

  async refresh(refreshToken: string): Promise<AuthSessionResponse> {
    const now = this.now();
    const session = await this.auth.findByRefreshTokenHash(sha256Hex(refreshToken));
    if (!session || session.revokedAt || session.refreshExpiresAt.getTime() <= now.getTime()) {
      throw this.unauthorizedError('登录已过期，请重新登录');
    }
    const user = await this.users.findById(session.userId);
    if (!user) throw this.unauthorizedError('登录已过期，请重新登录');

    const accessToken = this.generateToken();
    const nextRefreshToken = this.generateToken();
    const expiresAt = new Date(now.getTime() + this.accessTokenTtlSeconds * 1000);
    const refreshExpiresAt = new Date(now.getTime() + this.refreshTokenTtlSeconds * 1000);
    const rotated = await this.auth.rotateSession(
      session.id,
      {
        tokenHash: sha256Hex(accessToken),
        refreshTokenHash: sha256Hex(nextRefreshToken),
        expiresAt,
        refreshExpiresAt,
      },
      now,
    );
    if (!rotated) throw this.unauthorizedError('登录已过期，请重新登录');

    return {
      token: accessToken,
      tokenType: 'Bearer',
      expiresAt: expiresAt.toISOString(),
      refreshToken: nextRefreshToken,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      user: toAuthUser(user),
    };
  }

  async authenticate(accessToken: string): Promise<AuthenticatedSession> {
    const now = this.now();
    const session = await this.auth.findByTokenHash(sha256Hex(accessToken));
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
      throw this.unauthorizedError();
    }
    const user = await this.users.findById(session.userId);
    if (!user) throw this.unauthorizedError();
    return { userId: user.id, sessionId: session.id, user: toAuthUser(user) };
  }

  /** 撤销当前会话；access 与 refresh 令牌同时失效。 */
  async logout(sessionId: string): Promise<void> {
    await this.auth.revokeSession(sessionId, this.now());
  }

  private async createSessionResponse(user: UserRecord, now: Date): Promise<AuthSessionResponse> {
    const accessToken = this.generateToken();
    const refreshToken = this.generateToken();
    const expiresAt = new Date(now.getTime() + this.accessTokenTtlSeconds * 1000);
    const refreshExpiresAt = new Date(now.getTime() + this.refreshTokenTtlSeconds * 1000);
    await this.auth.createSession({
      userId: user.id,
      tokenHash: sha256Hex(accessToken),
      refreshTokenHash: sha256Hex(refreshToken),
      expiresAt,
      refreshExpiresAt,
    });
    return {
      token: accessToken,
      tokenType: 'Bearer',
      expiresAt: expiresAt.toISOString(),
      refreshToken,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      user: toAuthUser(user),
    };
  }
}
