import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import type { AuthSessionResponse, ChatStreamEvent } from '@yai/shared';
import { buildApp } from '../src/app';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { createPostgresRepositories, type Repositories } from '../src/db/repositories';
import type { Env } from '../src/env';
import { AuthService } from '../src/modules/auth/auth.service';
import { ConversationService } from '../src/modules/conversations/conversation.service';
import { QuotaService } from '../src/modules/quota/quota.service';
import { ShareService } from '../src/modules/shares/share.service';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describePostgres = testDatabaseUrl ? describe : describe.skip;

function testEnv(databaseUrl: string, overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: 8787,
    LOG_LEVEL: 'silent',
    CORS_ORIGINS: '*',
    YAI_MODEL_MODE: 'mock',
    YAI_CLOUD_BASE_URL: '',
    YAI_CLOUD_API_KEY: '',
    YAI_CLOUD_MODEL_FAST: '',
    YAI_CLOUD_MODEL_DEEP: '',
    YAI_UPSTREAM_TIMEOUT_MS: 15_000,
    YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS: 60_000,
    YAI_UPSTREAM_MAX_RETRIES: 2,
    YAI_UPSTREAM_RETRY_BASE_DELAY_MS: 300,
    YAI_UPSTREAM_RETRY_MAX_DELAY_MS: 5_000,
    YAI_POINTS_PER_1K_FAST: 0.5,
    YAI_POINTS_PER_1K_DEEP: 2,
    QUOTA_FREE_MONTHLY: 100,
    QUOTA_PRO_MONTHLY: 1200,
    SHARE_WEB_BASE_URL: 'http://localhost:3000',
    MOCK_DELAY_MS: 0,
    AUTH_CODE_SECRET: 'test-auth-code-secret',
    AUTH_CODE_TTL_SECONDS: 300,
    AUTH_CODE_RESEND_COOLDOWN_SECONDS: 60,
    AUTH_CODE_MAX_PER_HOUR: 5,
    AUTH_CODE_MAX_PER_IP_PER_HOUR: 20,
    AUTH_CODE_MAX_ATTEMPTS: 5,
    AUTH_VERIFY_MAX_PER_IP: 20,
    AUTH_ACCESS_TTL_SECONDS: 7200,
    AUTH_REFRESH_TTL_SECONDS: 2_592_000,
    DATABASE_URL: databaseUrl,
    DATABASE_SSL: 'disable',
    DATABASE_POOL_MAX: 5,
    DATABASE_IDLE_TIMEOUT_MS: 30_000,
    DATABASE_CONNECTION_TIMEOUT_MS: 10_000,
    ...overrides,
  };
}

function parseSse(body: string): ChatStreamEvent[] {
  return body
    .split('\n\n')
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
      if (!dataLine) throw new Error(`Missing data line in block: ${block}`);
      return JSON.parse(dataLine.slice(6)) as ChatStreamEvent;
    });
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function login(
  app: Awaited<ReturnType<typeof buildApp>>,
  target: string,
  channel: 'phone' | 'email' = 'phone',
): Promise<AuthSessionResponse> {
  const codeResponse = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/code',
    payload: { channel, target },
  });
  expect(codeResponse.statusCode).toBe(200);
  const { devCode } = codeResponse.json() as { devCode: string };
  const verifyResponse = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    payload: { channel, target, code: devCode },
  });
  expect(verifyResponse.statusCode).toBe(200);
  return verifyResponse.json() as AuthSessionResponse;
}

describePostgres('postgres repositories (integration)', () => {
  const url = testDatabaseUrl ?? '';
  let pool: Pool;
  let repositories: Repositories;

  beforeAll(async () => {
    pool = createPool({ connectionString: url, max: 5 });
    await runMigrations(pool);
    repositories = createPostgresRepositories(pool);
  });

  beforeEach(async () => {
    await pool.query(
      `TRUNCATE TABLE
         auth_sessions, auth_codes, quota_ledger, document_chunks, attachments, artifacts,
         messages, shares, quota_accounts, subscriptions, sessions, users
       CASCADE`,
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('applies migrations idempotently', async () => {
    const again = await runMigrations(pool);
    expect(again.applied).toEqual([]);
    expect(again.skipped).toEqual(expect.arrayContaining(['0001_init.sql', '0002_auth.sql']));
  });

  it('persists quota account, ledger, confirmation, cap and period rollover', async () => {
    let current = new Date('2026-12-25T08:00:00.000Z');
    const quota = new QuotaService({
      repository: repositories.quota,
      freeMonthly: 10,
      proMonthly: 1200,
      now: () => current,
    });
    const userId = 'u-pg-quota';

    const initial = await quota.getSummary(userId);
    expect(initial).toMatchObject({ plan: 'free', total: 10, used: 0, remaining: 10, state: 'ok' });
    expect(initial.periodStart).toBe('2026-12-01T00:00:00.000Z');

    await expect(quota.assertCanSpend(userId, 'builtin-deep', false, { refId: 'm-1' })).rejects.toMatchObject({
      code: 'QUOTA_CONFIRM_REQUIRED',
      statusCode: 402,
    });
    await expect(quota.assertCanSpend(userId, 'builtin-deep', true, { refId: 'm-1' })).resolves.toBeUndefined();

    const charged = await quota.charge(userId, 12, { refId: 'm-1', reason: 'charge' });
    expect(charged.charged).toBe(10);
    expect(charged.summary).toMatchObject({ used: 10, remaining: 0, state: 'exhausted' });

    const capped = await quota.charge(userId, 5, { refId: 'm-2', reason: 'charge' });
    expect(capped.charged).toBe(0);
    expect(capped.summary.used).toBe(10);

    const exhausted = await quota.assertCanSpend(userId, 'builtin-fast', true, { refId: 'm-3' }).catch((error: unknown) => error);
    expect(exhausted).toMatchObject({ code: 'QUOTA_EXHAUSTED', statusCode: 402 });

    await quota.recordFailure(userId, { refId: 'm-4', meta: { errorCode: 'UPSTREAM_ERROR' } });

    // 新实例读取同一数据库，验证未停留在内存
    const reloaded = new QuotaService({ repository: repositories.quota, freeMonthly: 10, proMonthly: 1200, now: () => current });
    expect((await reloaded.getSummary(userId)).used).toBe(10);

    const ledger = await reloaded.listLedger(userId);
    expect(ledger.map((entry) => entry.reason)).toEqual(
      expect.arrayContaining(['estimate', 'charge', 'failure']),
    );
    const chargeEntries = ledger.filter((entry) => entry.reason === 'charge');
    expect(chargeEntries.map((entry) => entry.delta).sort((a, b) => a - b)).toEqual([0, 10]);
    expect(ledger.find((entry) => entry.reason === 'failure')).toMatchObject({
      delta: 0,
      refId: 'm-4',
      meta: { errorCode: 'UPSTREAM_ERROR' },
    });

    const pro = await reloaded.setPlan(userId, 'pro');
    expect(pro).toMatchObject({ plan: 'pro', total: 1200, used: 10, remaining: 1190 });
    expect((await repositories.users.findById(userId))?.plan).toBe('pro');

    current = new Date('2027-01-02T00:00:00.000Z');
    const rolled = await reloaded.getSummary(userId);
    expect(rolled).toMatchObject({ plan: 'pro', total: 1200, used: 0, remaining: 1200 });
    expect(rolled.periodStart).toBe('2027-01-01T00:00:00.000Z');
  });

  it('persists shares with owner, revoke and expiry semantics', async () => {
    let current = new Date('2026-12-25T00:00:00.000Z');
    const service = new ShareService({ repository: repositories.shares, now: () => current });
    const snapshot = await service.create(
      {
        title: '持久化分享',
        messages: [{ role: 'user', text: '你好' }, { role: 'assistant', text: '你好！', modelName: 'YAI 极速' }],
        sources: [{ id: 's1', title: '来源', domain: 'example.com' }],
      },
      { userId: 'u-pg-share' },
    );

    const reloaded = new ShareService({ repository: repositories.shares, now: () => current });
    expect(await reloaded.get(snapshot.token)).toMatchObject({ title: '持久化分享', token: snapshot.token });
    const record = await repositories.shares.findByToken(snapshot.token);
    expect(record?.userId).toBe('u-pg-share');
    expect(record?.revokedAt).toBeNull();

    // 非创建者不能撤销（403）；不存在 404
    await expect(reloaded.revoke(snapshot.token, { userId: 'u-pg-other' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });
    expect((await repositories.shares.findByToken(snapshot.token))?.revokedAt).toBeNull();

    await reloaded.revoke(snapshot.token, { userId: 'u-pg-share' });
    await expect(reloaded.get(snapshot.token)).rejects.toMatchObject({ code: 'SHARE_REVOKED', statusCode: 410 });
    await expect(reloaded.revoke('missing-token', { userId: 'u-pg-share' })).rejects.toMatchObject({
      code: 'SHARE_NOT_FOUND',
      statusCode: 404,
    });

    const expired = await repositories.shares.create({
      token: 'expired-token',
      title: '过期分享',
      snapshot: {
        token: 'expired-token',
        title: '过期分享',
        createdAt: current.toISOString(),
        messages: [{ role: 'user', text: 'hi' }],
      },
      expiresAt: new Date('2026-12-25T00:00:00.000Z'),
    });
    current = new Date('2026-12-26T00:00:00.000Z');
    await expect(reloaded.get(expired.token)).rejects.toMatchObject({ code: 'SHARE_REVOKED', statusCode: 410 });
  });

  it('persists sessions, messages, attachments, chunks, artifacts and subscriptions', async () => {
    const session = await repositories.sessions.getOrCreate({
      id: 's-pg-1',
      userId: 'u-pg-store',
      agentId: 'general',
      title: '初始标题',
    });
    expect(session.title).toBe('初始标题');
    expect(await repositories.sessions.getOrCreate({ id: 's-pg-1', userId: 'u-pg-store', agentId: 'general' })).toMatchObject({
      id: 's-pg-1',
      title: '初始标题',
    });

    const touched = await repositories.sessions.touch('s-pg-1', { title: '新标题' });
    expect(touched?.title).toBe('新标题');
    expect(await repositories.sessions.listByUser('u-pg-store', { agentId: 'general' })).toHaveLength(1);

    const userMessage = await repositories.messages.create({
      sessionId: 's-pg-1',
      role: 'user',
      content: '你好',
    });
    const assistantMessage = await repositories.messages.create({
      id: '11111111-1111-4111-8111-111111111111',
      sessionId: 's-pg-1',
      role: 'assistant',
      content: '你好，我是 YAI',
      modelSource: 'builtin',
      modelLabel: 'YAI 极速',
      steps: [{ id: 'step-1', title: '生成', status: 'done' }],
      sources: [{ id: 's1', title: '来源', page: 3 }],
      artifactId: 'artifact-1',
      usage: {
        modelId: 'builtin-fast',
        modelName: 'YAI 极速',
        source: 'builtin',
        quotaCharged: 2,
        quotaRemaining: 98,
      },
      finishReason: 'stop',
    });
    expect(assistantMessage).toMatchObject({
      modelSource: 'builtin',
      modelLabel: 'YAI 极速',
      artifactId: 'artifact-1',
      finishReason: 'stop',
      steps: [{ id: 'step-1', title: '生成', status: 'done' }],
      sources: [{ id: 's1', title: '来源', page: 3 }],
    });
    expect(await repositories.messages.listBySession('s-pg-1')).toHaveLength(2);
    expect(await repositories.messages.listBySession('s-pg-1', { limit: 1 })).toMatchObject([
      { id: assistantMessage.id, role: 'assistant' },
    ]);

    const artifact = await repositories.artifacts.create({
      id: 'artifact-1',
      sessionId: 's-pg-1',
      messageId: assistantMessage.id,
      title: '简报',
      format: 'md',
      meta: { pages: 1 },
    });
    expect(artifact).toMatchObject({ id: 'artifact-1', meta: { pages: 1 } });
    expect(await repositories.artifacts.listBySession('s-pg-1')).toHaveLength(1);

    const attachment = await repositories.attachments.create({
      id: 'att-pg-1',
      userId: 'u-pg-store',
      sessionId: 's-pg-1',
      name: 'report.pdf',
      mime: 'application/pdf',
      sizeBytes: 1024,
      storageKey: 'attachments/u-pg-store/att-pg-1.pdf',
    });
    expect(attachment.status).toBe('indexing');
    expect(await repositories.attachments.updateStatus('att-pg-1', 'ready')).toMatchObject({ status: 'ready' });

    const chunks = await repositories.documentChunks.createMany([
      { attachmentId: 'att-pg-1', page: 1, paragraph: 1, content: '第一段', embedding: [1, 0, 0] },
      { attachmentId: 'att-pg-1', page: 2, paragraph: 1, content: '第二段', embedding: [0, 1, 0] },
    ]);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.embedding).toEqual([1, 0, 0]);
    const search = await repositories.documentChunks.searchByEmbedding({
      attachmentIds: ['att-pg-1'],
      embedding: [0.9, 0.1, 0],
      limit: 1,
    });
    expect(search).toHaveLength(1);
    expect(search[0]?.chunk).toMatchObject({ content: '第一段', page: 1 });
    expect(search[0]?.distance).toBeLessThan(0.1);

    const subscription = await repositories.subscriptions.upsert({
      userId: 'u-pg-store',
      plan: 'pro',
      provider: 'apple',
      originalTransactionId: 'tx-1',
    });
    expect(subscription).toMatchObject({ plan: 'pro', status: 'active' });
    const updated = await repositories.subscriptions.updateStatus('apple', 'tx-1', 'expired', {
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    expect(updated).toMatchObject({ status: 'expired', expiresAt: new Date('2027-01-01T00:00:00.000Z') });

    expect(await repositories.attachments.delete('att-pg-1')).toBe(true);
    expect(await repositories.documentChunks.listByAttachment('att-pg-1')).toHaveLength(0);

    expect(await repositories.sessions.delete('s-pg-1')).toBe(true);
    expect(await repositories.messages.findById(userMessage.id)).toBeNull();
  });

  it('persists verification codes, sessions, refresh rotation and logout', async () => {
    let current = new Date('2026-12-25T08:00:00.000Z');
    const createAuth = () =>
      new AuthService({
        users: repositories.users,
        auth: repositories.auth,
        codeSecret: 'test-auth-code-secret',
        now: () => current,
        echoCode: true,
        codeResendCooldownSeconds: 60,
      });

    const auth = createAuth();
    const codeResponse = await auth.requestCode({ channel: 'email', target: 'PG@Example.com', ip: '10.0.0.1' });
    expect(codeResponse.devCode).toMatch(/^\d{6}$/);

    const activeCode = await repositories.auth.findActiveCode({
      channel: 'email',
      target: 'pg@example.com',
      now: current,
    });
    // 只存 HMAC 摘要，不落明文验证码
    expect(activeCode?.codeHash).not.toBe(codeResponse.devCode);
    expect(activeCode?.codeHash).toHaveLength(64);

    const session = await auth.verify({
      channel: 'email',
      target: 'pg@example.com',
      code: codeResponse.devCode ?? '',
      ip: '10.0.0.1',
    });
    expect(session.user).toMatchObject({ plan: 'free', phone: null, email: 'pg@example.com' });
    expect(await repositories.users.findByEmail('pg@example.com')).toMatchObject({ id: session.user.id });

    // 新实例 / 新进程可校验同一会话
    const reloadedAuth = createAuth();
    expect((await reloadedAuth.authenticate(session.token)).userId).toBe(session.user.id);

    // refresh 轮换后旧令牌失效，会话仍归属同一用户
    const refreshed = await reloadedAuth.refresh(session.refreshToken);
    expect(refreshed.user.id).toBe(session.user.id);
    await expect(reloadedAuth.authenticate(session.token)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      statusCode: 401,
    });
    await expect(reloadedAuth.refresh(session.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      statusCode: 401,
    });
    expect((await reloadedAuth.authenticate(refreshed.token)).userId).toBe(session.user.id);

    // logout 撤销会话：access 与 refresh 同时失效
    const currentSession = await reloadedAuth.authenticate(refreshed.token);
    await reloadedAuth.logout(currentSession.sessionId);
    await expect(reloadedAuth.authenticate(refreshed.token)).rejects.toMatchObject({ statusCode: 401 });
    await expect(reloadedAuth.refresh(refreshed.refreshToken)).rejects.toMatchObject({ statusCode: 401 });

    // 验证码过期后不可用
    current = new Date('2026-12-25T08:10:00.000Z');
    const expiredCode = await createAuth().requestCode({ channel: 'phone', target: '13900000001' });
    current = new Date('2026-12-25T08:20:00.000Z');
    await expect(
      createAuth().verify({ channel: 'phone', target: '13900000001', code: expiredCode.devCode ?? '' }),
    ).rejects.toMatchObject({ code: 'AUTH_CODE_INVALID', statusCode: 400 });
  });

  it('serves chat and shares end-to-end through Postgres repositories with bearer auth', async () => {
    const env = testEnv(url);
    const app = await buildApp({ env, logger: false });
    const owner = await login(app, '13900000011');
    const headers = bearer(owner.token);

    const chatResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId: 's-pg-e2e',
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '帮我把这句话改简洁' }],
      },
    });
    expect(chatResponse.statusCode).toBe(200);
    const events = parseSse(chatResponse.body);
    expect(events.at(-2)).toMatchObject({ type: 'usage', usage: { quotaCharged: 2, quotaRemaining: 98 } });
    expect(events.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });

    const persistedSession = await repositories.sessions.findById('s-pg-e2e');
    expect(persistedSession).toMatchObject({
      userId: owner.user.id,
      agentId: 'general',
      title: '帮我把这句话改简洁',
    });
    const firstMessages = await repositories.messages.listBySession('s-pg-e2e');
    expect(firstMessages).toHaveLength(2);
    expect(firstMessages[0]).toMatchObject({ role: 'user', content: '帮我把这句话改简洁' });
    expect(firstMessages[1]).toMatchObject({
      role: 'assistant',
      modelSource: 'builtin',
      modelLabel: 'YAI 极速',
      finishReason: 'stop',
      usage: { quotaCharged: 2, quotaRemaining: 98 },
    });
    expect(firstMessages[1]?.content.length).toBeGreaterThan(0);
    const ledger = await repositories.quota.listLedger(owner.user.id);
    expect(ledger.map((entry) => entry.reason)).toEqual(expect.arrayContaining(['estimate', 'charge']));
    expect((await app.inject({ method: 'GET', url: '/api/v1/quota', headers })).json()).toMatchObject({
      used: 2,
      remaining: 98,
    });

    // 重新生成不重复插入用户消息
    const regenerate = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId: 's-pg-e2e',
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '帮我把这句话改简洁' }],
        regenerateOf: firstMessages[1]?.id,
      },
    });
    expect(regenerate.statusCode).toBe(200);
    expect(await repositories.messages.listBySession('s-pg-e2e')).toHaveLength(3);

    // 研究任务保存步骤 / 来源 / 产物引用
    const research = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId: 's-pg-research',
        agentId: 'research',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '调研 AI 智能体市场' }],
      },
    });
    expect(research.statusCode).toBe(200);
    const researchMessages = await repositories.messages.listBySession('s-pg-research');
    const researchAssistant = researchMessages.find((message) => message.role === 'assistant');
    expect(researchAssistant?.steps?.length).toBeGreaterThanOrEqual(4);
    expect(researchAssistant?.sources?.length).toBeGreaterThanOrEqual(6);
    expect(researchAssistant?.artifactId).toBe('artifact-research-mock');

    // 分享跨进程重启仍在；创建者会话在重启后仍有效
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/shares',
      headers,
      payload: {
        title: '端到端分享',
        messages: [{ role: 'user', text: 'hi' }],
      },
    });
    expect(created.statusCode).toBe(201);
    const { token } = created.json() as { token: string };
    await app.close();

    const secondApp = await buildApp({ env, logger: false });
    const anonymousCreate = await secondApp.inject({
      method: 'POST',
      url: '/api/v1/shares',
      payload: { title: '未登录分享', messages: [{ role: 'user', text: 'hi' }] },
    });
    expect(anonymousCreate.statusCode).toBe(401);

    const fetched = await secondApp.inject({ method: 'GET', url: `/api/v1/shares/${token}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ title: '端到端分享' });
    const storedShare = await repositories.shares.findByToken(token);
    expect(storedShare?.userId).toBe(owner.user.id);

    const other = await login(secondApp, '13900000012');
    const forbidden = await secondApp.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${token}`,
      headers: bearer(other.token),
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error.code).toBe('FORBIDDEN');
    expect((await secondApp.inject({ method: 'GET', url: `/api/v1/shares/${token}` })).statusCode).toBe(200);

    const revoked = await secondApp.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${token}`,
      headers,
    });
    expect(revoked.statusCode).toBe(204);
    expect((await secondApp.inject({ method: 'GET', url: `/api/v1/shares/${token}` })).statusCode).toBe(410);
    await secondApp.close();
  });

  it('rejects a session owned by another user and records assistant conversation service', async () => {
    const conversations = new ConversationService({
      sessions: repositories.sessions,
      messages: repositories.messages,
    });
    await conversations.beginTurn({
      sessionId: 's-pg-conv',
      userId: 'u-pg-conv-1',
      agentId: 'general',
      userContent: '第一问',
    });
    await expect(
      conversations.beginTurn({
        sessionId: 's-pg-conv',
        userId: 'u-pg-conv-2',
        agentId: 'general',
        userContent: '第二问',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
    await expect(
      conversations.beginTurn({
        sessionId: 's-pg-conv',
        userId: 'u-pg-conv-1',
        agentId: 'research',
        userContent: '换智能体',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST', statusCode: 400 });

    await conversations.recordAssistantMessage({
      id: '22222222-2222-4222-8222-222222222222',
      sessionId: 's-pg-conv',
      content: '回答',
      modelLabel: 'YAI 极速',
      finishReason: 'stop',
    });
    const messages = await repositories.messages.listBySession('s-pg-conv');
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
  });
});
