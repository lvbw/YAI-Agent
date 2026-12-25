import { describe, expect, it } from 'vitest';
import { AuthService, type AuthServiceOptions } from '../src/modules/auth/auth.service';
import { createInMemoryRepositories } from './helpers/in-memory-repositories';

function setup(overrides: Partial<AuthServiceOptions> = {}) {
  let current = new Date('2026-12-25T08:00:00.000Z');
  const repositories = createInMemoryRepositories();
  const auth = new AuthService({
    users: repositories.users,
    auth: repositories.auth,
    codeSecret: 'test-auth-code-secret',
    now: () => current,
    echoCode: true,
    ...overrides,
  });
  return {
    repositories,
    auth,
    advanceSeconds: (seconds: number) => {
      current = new Date(current.getTime() + seconds * 1000);
    },
  };
}

describe('AuthService', () => {
  it('sends code through sender and hides devCode when echoCode is disabled', async () => {
    const sent: string[] = [];
    const { auth } = setup({
      echoCode: false,
      codeSender: {
        send: ({ code }) => {
          sent.push(code);
        },
      },
    });

    const response = await auth.requestCode({ channel: 'phone', target: '13800000001' });
    expect(response.devCode).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^\d{6}$/);

    const session = await auth.verify({ channel: 'phone', target: '13800000001', code: sent[0] ?? '' });
    expect(session.user).toMatchObject({ plan: 'free', phone: '13800000001', email: null });
    expect(session.tokenType).toBe('Bearer');
  });

  it('enforces resend cooldown and replaces the previous active code', async () => {
    const { auth, repositories, advanceSeconds } = setup({ codeResendCooldownSeconds: 60 });

    const first = await auth.requestCode({ channel: 'email', target: 'User@Example.com' });
    const firstActive = await repositories.auth.findActiveCode({
      channel: 'email',
      target: 'user@example.com',
      now: new Date('2026-12-25T08:00:00.000Z'),
    });

    await expect(auth.requestCode({ channel: 'email', target: 'user@example.com' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
    });

    advanceSeconds(61);
    const second = await auth.requestCode({ channel: 'email', target: 'USER@example.com' });
    const secondActive = await repositories.auth.findActiveCode({
      channel: 'email',
      target: 'user@example.com',
      now: new Date('2026-12-25T08:01:01.000Z'),
    });
    expect(secondActive?.id).not.toBe(firstActive?.id);

    // 旧验证码作废，新验证码可用
    if (first.devCode !== second.devCode) {
      await expect(
        auth.verify({ channel: 'email', target: 'user@example.com', code: first.devCode ?? '' }),
      ).rejects.toMatchObject({ code: 'AUTH_CODE_INVALID', statusCode: 400 });
    }
    const session = await auth.verify({ channel: 'email', target: 'user@example.com', code: second.devCode ?? '' });
    expect(session.user.email).toBe('user@example.com');
  });

  it('rejects expired verification codes', async () => {
    const { auth, advanceSeconds } = setup({ codeTtlSeconds: 300 });
    const { devCode } = await auth.requestCode({ channel: 'email', target: 'expire@example.com' });
    advanceSeconds(301);
    await expect(
      auth.verify({ channel: 'email', target: 'expire@example.com', code: devCode ?? '' }),
    ).rejects.toMatchObject({ code: 'AUTH_CODE_INVALID', statusCode: 400 });
  });

  it('rate limits code requests per target per hour and recovers after the window', async () => {
    const { auth, advanceSeconds } = setup({
      codeResendCooldownSeconds: 0,
      codeMaxPerHour: 2,
      codeMaxPerIpPerHour: 100,
    });
    await auth.requestCode({ channel: 'phone', target: '13800000002' });
    await auth.requestCode({ channel: 'phone', target: '13800000002' });
    await expect(auth.requestCode({ channel: 'phone', target: '13800000002' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
    });
    advanceSeconds(3601);
    await expect(auth.requestCode({ channel: 'phone', target: '13800000002' })).resolves.toMatchObject({
      ok: true,
    });
  });

  it('rate limits code requests and verifications per IP', async () => {
    const { auth } = setup({
      codeResendCooldownSeconds: 0,
      codeMaxPerHour: 100,
      codeMaxPerIpPerHour: 1,
      verifyMaxPerIp: 1,
    });
    await auth.requestCode({ channel: 'phone', target: '13800000003', ip: '10.0.0.9' });
    await expect(
      auth.requestCode({ channel: 'phone', target: '13800000004', ip: '10.0.0.9' }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', statusCode: 429 });

    const { devCode } = await auth.requestCode({ channel: 'phone', target: '13800000005', ip: '10.0.0.10' });
    await auth.verify({ channel: 'phone', target: '13800000005', code: devCode ?? '', ip: '10.0.0.10' });
    await expect(
      auth.verify({ channel: 'phone', target: '13800000005', code: devCode ?? '', ip: '10.0.0.10' }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', statusCode: 429 });
  });

  it('invalidates the code after too many wrong attempts', async () => {
    const { auth } = setup({ codeMaxAttempts: 3 });
    const { devCode } = await auth.requestCode({ channel: 'phone', target: '13800000006' });
    const wrong = devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i += 1) {
      await expect(
        auth.verify({ channel: 'phone', target: '13800000006', code: wrong }),
      ).rejects.toMatchObject({ code: 'AUTH_CODE_INVALID', statusCode: 400 });
    }
    await expect(
      auth.verify({ channel: 'phone', target: '13800000006', code: devCode ?? '' }),
    ).rejects.toMatchObject({ code: 'AUTH_CODE_INVALID', statusCode: 400 });
  });

  it('reuses the same user for repeated logins and expires access / refresh tokens', async () => {
    const { auth, advanceSeconds } = setup({
      codeResendCooldownSeconds: 0,
      accessTokenTtlSeconds: 100,
      refreshTokenTtlSeconds: 1000,
    });

    const firstCode = await auth.requestCode({ channel: 'email', target: 'repeat@example.com' });
    const first = await auth.verify({ channel: 'email', target: 'repeat@example.com', code: firstCode.devCode ?? '' });

    const secondCode = await auth.requestCode({ channel: 'email', target: 'repeat@example.com' });
    const second = await auth.verify({ channel: 'email', target: 'repeat@example.com', code: secondCode.devCode ?? '' });
    expect(second.user.id).toBe(first.user.id);

    advanceSeconds(101);
    await expect(auth.authenticate(first.token)).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 });
    const refreshed = await auth.refresh(first.refreshToken);
    expect(refreshed.user.id).toBe(first.user.id);
    expect(refreshed.token).not.toBe(first.token);

    advanceSeconds(1001);
    await expect(auth.refresh(refreshed.refreshToken)).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 });
  });

  it('revokes only the logged-out session', async () => {
    const { auth } = setup({ codeResendCooldownSeconds: 0 });
    const firstCode = await auth.requestCode({ channel: 'phone', target: '13800000007' });
    const first = await auth.verify({ channel: 'phone', target: '13800000007', code: firstCode.devCode ?? '' });
    const secondCode = await auth.requestCode({ channel: 'phone', target: '13800000007' });
    const second = await auth.verify({ channel: 'phone', target: '13800000007', code: secondCode.devCode ?? '' });

    const authenticated = await auth.authenticate(first.token);
    await auth.logout(authenticated.sessionId);

    await expect(auth.authenticate(first.token)).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 });
    await expect(auth.refresh(first.refreshToken)).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 });
    expect((await auth.authenticate(second.token)).userId).toBe(second.user.id);
  });
});
