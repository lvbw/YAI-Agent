import { z } from 'zod';

/**
 * 账号与登录契约：手机号 / 邮箱验证码 → 会话令牌（access + refresh）。
 * 验证码与会话明文只在签发时返回一次；服务端只保存摘要。
 * 所有请求 schema 使用 strictObject，额外字段直接 400。
 */

export const AuthChannelSchema = z.enum(['phone', 'email']);
export type AuthChannel = z.infer<typeof AuthChannelSchema>;

const PHONE_PATTERN = /^\+?[0-9]{6,20}$/;
const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}$/;

/** 校验手机号 / 邮箱格式，错误定位到 target 字段。 */
function refineTarget(
  value: { channel: AuthChannel; target: string },
  ctx: z.RefinementCtx,
): void {
  if (value.channel === 'phone' && !PHONE_PATTERN.test(value.target)) {
    ctx.addIssue({ code: 'custom', path: ['target'], message: '手机号格式不正确' });
  }
  if (value.channel === 'email' && !EMAIL_PATTERN.test(value.target)) {
    ctx.addIssue({ code: 'custom', path: ['target'], message: '邮箱格式不正确' });
  }
}

export const AuthCodeRequestSchema = z
  .strictObject({
    channel: AuthChannelSchema,
    target: z.string().trim().min(3).max(254),
  })
  .superRefine(refineTarget);
export type AuthCodeRequest = z.infer<typeof AuthCodeRequestSchema>;

export const AuthVerifyRequestSchema = z
  .strictObject({
    channel: AuthChannelSchema,
    target: z.string().trim().min(3).max(254),
    code: z.string().regex(/^\d{6}$/, '验证码为 6 位数字'),
  })
  .superRefine(refineTarget);
export type AuthVerifyRequest = z.infer<typeof AuthVerifyRequestSchema>;

export const AuthRefreshRequestSchema = z.strictObject({
  refreshToken: z.string().min(20).max(256),
});
export type AuthRefreshRequest = z.infer<typeof AuthRefreshRequestSchema>;

export interface AuthUser {
  id: string;
  plan: 'free' | 'pro';
  phone: string | null;
  email: string | null;
}

export interface AuthCodeResponse {
  ok: true;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** 仅非生产环境返回，便于本地联调；生产环境不返回验证码。 */
  devCode?: string;
}

export interface AuthSessionResponse {
  token: string;
  tokenType: 'Bearer';
  /** access token 过期时间（ISO 8601）。 */
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  user: AuthUser;
}
