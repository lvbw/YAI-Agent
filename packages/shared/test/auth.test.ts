import { describe, expect, it } from 'vitest';
import {
  AuthCodeRequestSchema,
  AuthRefreshRequestSchema,
  AuthVerifyRequestSchema,
} from '../src/auth';

describe('auth contracts', () => {
  it('validates phone / email targets and trims input', () => {
    const phone = AuthCodeRequestSchema.safeParse({ channel: 'phone', target: ' 13800000001 ' });
    expect(phone.success).toBe(true);
    if (phone.success) expect(phone.data.target).toBe('13800000001');

    expect(AuthCodeRequestSchema.safeParse({ channel: 'phone', target: 'abc' }).success).toBe(false);
    expect(AuthCodeRequestSchema.safeParse({ channel: 'email', target: 'not-an-email' }).success).toBe(false);
    expect(AuthCodeRequestSchema.safeParse({ channel: 'email', target: 'a@example.com' }).success).toBe(true);
  });

  it('rejects extra fields such as apiKey on all strict auth schemas', () => {
    expect(
      AuthCodeRequestSchema.safeParse({ channel: 'email', target: 'a@example.com', apiKey: 'sk-x' }).success,
    ).toBe(false);
    expect(
      AuthVerifyRequestSchema.safeParse({
        channel: 'email',
        target: 'a@example.com',
        code: '123456',
        apiKey: 'sk-x',
      }).success,
    ).toBe(false);
    expect(
      AuthRefreshRequestSchema.safeParse({ refreshToken: 'x'.repeat(32), extra: true }).success,
    ).toBe(false);
  });

  it('requires a 6-digit verification code and a plausible refresh token', () => {
    expect(
      AuthVerifyRequestSchema.safeParse({ channel: 'phone', target: '13800000001', code: '123456' }).success,
    ).toBe(true);
    expect(
      AuthVerifyRequestSchema.safeParse({ channel: 'phone', target: '13800000001', code: '12345' }).success,
    ).toBe(false);
    expect(
      AuthVerifyRequestSchema.safeParse({ channel: 'phone', target: '13800000001', code: 'abcdef' }).success,
    ).toBe(false);
    expect(AuthRefreshRequestSchema.safeParse({ refreshToken: 'short' }).success).toBe(false);
  });
});
