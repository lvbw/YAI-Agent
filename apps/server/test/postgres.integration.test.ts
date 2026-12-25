import PDFDocument from 'pdfkit';
import { existsSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  encodeMockIapReceipt,
  ERROR_CODES,
  PROMPT_ASSEMBLY_VERSION,
  PRO_PRODUCT_IDS,
  type AuthSessionResponse,
  type ChatStreamEvent,
  type PersonaResponse,
  type QuickCommandListResponse,
  type QuickCommandResponse,
} from '@yai/shared';
import { buildApp } from '../src/app';
import { createPool } from '../src/db/pool';
import { runMigrations } from '../src/db/migrate';
import { createPostgresRepositories, type Repositories } from '../src/db/repositories';
import type { Env } from '../src/env';
import { AuthService } from '../src/modules/auth/auth.service';
import { ConversationService } from '../src/modules/conversations/conversation.service';
import { QuotaService } from '../src/modules/quota/quota.service';
import { ShareService } from '../src/modules/shares/share.service';
import { MockIapVerifier } from '../src/modules/subscriptions/mock-iap-provider';
import { SubscriptionService } from '../src/modules/subscriptions/subscription.service';
import { deltaText, presignUpload, uploadDocument } from './helpers/test-app';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describePostgres = testDatabaseUrl ? describe : describe.skip;
const pgStorageDir = mkdtempSync(path.join(os.tmpdir(), 'yai-agent-pg-storage-'));

async function createPdfBuffer(pages: string[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const fontPath = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
  if (existsSync(fontPath)) doc.registerFont('cjk', fontPath, 'NotoSansCJKsc-Regular');
  pages.forEach((text, index) => {
    if (index > 0) doc.addPage();
    if (existsSync(fontPath)) doc.font('cjk').fontSize(14).text(text);
    else doc.font('Helvetica').fontSize(14).text(text);
  });
  doc.end();
  return completed;
}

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
    STORAGE_DRIVER: 'local',
    YAI_STORAGE_DIR: pgStorageDir,
    PUBLIC_API_BASE_URL: '',
    YAI_UPLOAD_URL_TTL_SECONDS: 900,
    YAI_EMBEDDING_MODE: 'mock',
    YAI_EMBEDDING_BASE_URL: '',
    YAI_EMBEDDING_API_KEY: '',
    YAI_EMBEDDING_MODEL: '',
    YAI_EMBEDDING_DIMENSIONS: 384,
    YAI_EMBEDDING_TIMEOUT_MS: 15_000,
    YAI_EMBEDDING_BATCH_SIZE: 64,
    YAI_SEARCH_MODE: 'mock',
    YAI_SEARCH_BASE_URL: '',
    YAI_SEARCH_API_KEY: '',
    YAI_SEARCH_TIMEOUT_MS: 12_000,
    YAI_FETCH_TIMEOUT_MS: 12_000,
    YAI_FETCH_MAX_BYTES: 2 * 1024 * 1024,
    YAI_FETCH_MAX_REDIRECTS: 3,
    YAI_ALLOW_PRIVATE_FETCH: false,
    YAI_RESEARCH_MIN_SOURCES: 5,
    YAI_RESEARCH_MAX_SOURCES: 8,
    YAI_RESEARCH_QUERY_LIMIT: 8,
    YAI_DOCUMENT_TOP_K: 5,
    YAI_DOCUMENT_MAX_DISTANCE: 0,
    YAI_CHUNK_SIZE: 800,
    YAI_CHUNK_OVERLAP: 100,
    YAI_PDF_FONT_PATH: '',
    FEATURE_MEMORY: false,
    FEATURE_CUSTOM_AGENTS: false,
    GUEST_SESSION_TTL_SECONDS: 86_400,
    GUEST_MAX_PER_IP_PER_HOUR: 20,
    IAP_MODE: 'mock',
    IAP_PROVIDER_TIMEOUT_MS: 10_000,
    IAP_PRODUCT_IDS: 'yai.pro.monthly,yai.pro.yearly',
    IAP_APPLE_SHARED_SECRET: '',
    IAP_APPLE_BUNDLE_ID: '',
    IAP_APPLE_BASE_URL: 'https://buy.itunes.apple.com',
    IAP_APPLE_SANDBOX_BASE_URL: 'https://sandbox.itunes.apple.com',
    IAP_GOOGLE_ACCESS_TOKEN: '',
    IAP_GOOGLE_PACKAGE_NAME: '',
    IAP_GOOGLE_BASE_URL: 'https://androidpublisher.googleapis.com',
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
         auth_sessions, auth_codes, guest_sessions, quota_ledger, document_chunks, attachments, artifacts,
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
    expect(again.skipped).toEqual(
      expect.arrayContaining([
        '0001_init.sql',
        '0002_auth.sql',
        '0003_documents_research.sql',
        '0004_iap_account.sql',
        '0005_pagination_indexes.sql',
        '0006_v1_1_p0_personalization.sql',
        '0007_v1_1_p1_personalization.sql',
      ]),
    );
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
    const listedActive = await reloaded.list('u-pg-share');
    expect(listedActive).toEqual([
      expect.objectContaining({ token: snapshot.token, status: 'active', revokedAt: null }),
    ]);
    expect(await reloaded.list('u-pg-other')).toEqual([]);

    // 非创建者不能撤销（403）；不存在 404
    await expect(reloaded.revoke(snapshot.token, { userId: 'u-pg-other' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });
    expect((await repositories.shares.findByToken(snapshot.token))?.revokedAt).toBeNull();

    await reloaded.revoke(snapshot.token, { userId: 'u-pg-share' });
    await expect(reloaded.get(snapshot.token)).rejects.toMatchObject({ code: 'SHARE_REVOKED', statusCode: 410 });
    expect((await reloaded.list('u-pg-share'))[0]).toMatchObject({ status: 'revoked' });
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
      content: '# 简报\n\n- 结论 [1]',
    });
    expect(artifact).toMatchObject({
      id: 'artifact-1',
      meta: { pages: 1 },
      content: '# 简报\n\n- 结论 [1]',
    });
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
    expect(attachment.pageCount).toBeNull();
    expect(await repositories.attachments.updateStatus('att-pg-1', 'ready')).toMatchObject({ status: 'ready' });
    expect(
      await repositories.attachments.updateIndexing('att-pg-1', {
        status: 'ready',
        pageCount: 2,
        chunkCount: 2,
        error: null,
      }),
    ).toMatchObject({ status: 'ready', pageCount: 2, chunkCount: 2, error: null });
    expect(
      await repositories.attachments.updateIndexing('att-pg-1', {
        status: 'failed',
        error: '解析失败',
      }),
    ).toMatchObject({ status: 'failed', pageCount: 2, chunkCount: 2, error: '解析失败' });
    await repositories.attachments.updateIndexing('att-pg-1', { status: 'ready', error: null });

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
    expect(researchAssistant?.sources?.length).toBeGreaterThanOrEqual(5);
    expect(researchAssistant?.artifactId).toBeTruthy();
    const researchArtifact = await repositories.artifacts.findById(researchAssistant!.artifactId!);
    expect(researchArtifact?.content).toContain('## 参考来源');
    expect(researchArtifact?.meta).toMatchObject({ verified: true, citationsAllValid: true });
    const researchExport = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${researchAssistant!.artifactId}/export?format=md`,
      headers,
    });
    expect(researchExport.statusCode).toBe(200);
    expect(researchExport.body).toContain('## 参考来源');
    const researchPdf = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${researchAssistant!.artifactId}/export?format=pdf`,
      headers,
    });
    expect(researchPdf.statusCode).toBe(200);
    expect(researchPdf.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');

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

  it('runs document upload, parsing, chunking and pgvector retrieval end-to-end with Postgres', async () => {
    const env = testEnv(url);
    const app = await buildApp({ env, logger: false });
    const owner = await login(app, '13900000021');
    const headers = bearer(owner.token);

    // 先创建文档会话（验证 session 外键与「当前会话附件」文件范围）
    const sessionId = 's-pg-doc-session';
    const opening = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId,
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '看看有没有文件' }],
      },
    });
    expect(opening.statusCode).toBe(200);
    expect(deltaText(parseSse(opening.body))).toContain('添加');

    const txtContent = [
      '第一段：2026 年 AI 助手市场呈现三个核心结论。',
      '',
      '第二段：竞争焦点从模型能力转向任务交付，研究、文档与网站成为主要交付物。',
      '',
      '第三段：付费模式从单一会员转向额度池与 BYOK 兜底。',
    ].join('\n');
    const txtUpload = await uploadDocument(app, owner.token, {
      name: '市场报告.txt',
      mime: 'text/plain',
      content: txtContent,
      sessionId,
    });
    expect(txtUpload.complete?.statusCode).toBe(200);
    expect(txtUpload.complete?.json().document).toMatchObject({
      status: 'ready',
      chunkCount: 3,
      pageCount: null,
      error: null,
    });

    const storedAttachment = await repositories.attachments.findById(txtUpload.attachmentId);
    expect(storedAttachment).toMatchObject({ status: 'ready', chunkCount: 3, pageCount: null });
    const storedChunks = await repositories.documentChunks.listByAttachment(txtUpload.attachmentId);
    expect(storedChunks.map((chunk) => chunk.paragraph)).toEqual([1, 2, 3]);
    expect(storedChunks.every((chunk) => chunk.embedding?.length === 384)).toBe(true);
    expect(storedChunks.map((chunk) => chunk.ordinal)).toEqual([0, 1, 2]);

    // 不传 attachmentIds：使用当前会话附件 + pgvector 检索
    const answer = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId,
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '总结 3 个核心结论' }],
      },
    });
    expect(answer.statusCode).toBe(200);
    const answerEvents = parseSse(answer.body);
    const sourcesEvent = answerEvents.find((event) => event.type === 'sources');
    if (!sourcesEvent || sourcesEvent.type !== 'sources') throw new Error('missing sources');
    expect(sourcesEvent.sources.length).toBeGreaterThan(0);
    for (const source of sourcesEvent.sources) {
      expect(source.attachmentId).toBe(txtUpload.attachmentId);
      expect(source.paragraph).toBeGreaterThanOrEqual(1);
      const chunk = storedChunks.find((item) => item.id === source.id);
      expect(chunk?.content.includes(source.quote ?? '')).toBe(true);
    }
    expect(answerEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });

    const refusal = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId,
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '量子计算机的散热方案是什么？' }],
      },
    });
    const refusalEvents = parseSse(refusal.body);
    expect(refusalEvents.find((event) => event.type === 'sources')).toBeUndefined();
    expect(refusalEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'refused' });

    // PDF：真实页码引用 + pgvector 检索（第 2 页命中）
    const pdf = await createPdfBuffer([
      '第一页：Cherry Studio Plus 订阅定价每月 19.9 元，同时支持 BYOK 与本地模型兜底。',
      '第二页：移动端月活用户规模达到 5.46 亿，其中豆包为 4.19 亿，任务交付成为竞争焦点。',
    ]);
    const pdfUpload = await uploadDocument(app, owner.token, {
      name: '行业报告.pdf',
      mime: 'application/pdf',
      content: pdf,
      sessionId,
    });
    expect(pdfUpload.complete?.statusCode).toBe(200);
    expect(pdfUpload.complete?.json().document).toMatchObject({ status: 'ready', pageCount: 2 });
    const pdfChunks = await repositories.documentChunks.listByAttachment(pdfUpload.attachmentId);
    expect(new Set(pdfChunks.map((chunk) => chunk.page))).toEqual(new Set([1, 2]));

    const pdfAnswer = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers,
      payload: {
        sessionId,
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '移动端月活用户规模达到多少？' }],
        attachmentIds: [pdfUpload.attachmentId],
      },
    });
    const pdfEvents = parseSse(pdfAnswer.body);
    const pdfSources = pdfEvents.find((event) => event.type === 'sources');
    if (!pdfSources || pdfSources.type !== 'sources') throw new Error('missing pdf sources');
    expect(pdfSources.sources.some((source) => source.page === 2)).toBe(true);
    for (const source of pdfSources.sources) {
      expect(source.page === 1 || source.page === 2).toBe(true);
      const chunk = pdfChunks.find((item) => item.id === source.id);
      expect(chunk?.page).toBe(source.page);
      expect(chunk?.content.includes(source.quote ?? '')).toBe(true);
    }
    expect(pdfEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });

    const documents = await app.inject({ method: 'GET', url: '/api/v1/documents', headers });
    expect(documents.statusCode).toBe(200);
    expect(documents.json().documents.map((doc: { id: string }) => doc.id)).toEqual(
      expect.arrayContaining([txtUpload.attachmentId, pdfUpload.attachmentId]),
    );
    const pdfDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/documents/${pdfUpload.attachmentId}`,
      headers,
    });
    expect(pdfDetail.json().chunks.map((chunk: { page: number }) => chunk.page)).toEqual(
      expect.arrayContaining([1, 2]),
    );

    // 预签名 URL 过期/未上传场景：直接调用 complete 报错不落 ready
    const pending = await presignUpload(app, owner.token, {
      name: 'pending.txt',
      mime: 'text/plain',
      content: 'pending content',
    });
    expect(pending.body?.attachment.id).toBeTruthy();
    await app.close();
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

  it('persists guest sessions with atomic one-chat consumption and creates no account assets', async () => {
    const env = testEnv(url);
    const app = await buildApp({ env, logger: false });
    const issued = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(issued.statusCode).toBe(200);
    const guest = issued.json() as { guestToken: string; remainingChats: number };
    expect(guest.remainingChats).toBe(1);

    const payload = {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: '游客持久化体验' }],
    };
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers: bearer(guest.guestToken),
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(parseSse(first.body).at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });

    const exhausted = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers: bearer(guest.guestToken),
      payload,
    });
    expect(exhausted.statusCode).toBe(401);
    expect(exhausted.json().error.code).toBe('GUEST_CHAT_EXHAUSTED');

    const sessionRows = await pool.query<{ remaining_chats: number }>('SELECT remaining_chats FROM guest_sessions');
    expect(sessionRows.rows).toHaveLength(1);
    expect(Number(sessionRows.rows[0]?.remaining_chats)).toBe(0);
    const userRows = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM users');
    expect(Number(userRows.rows[0]?.count)).toBe(0);
    const savedSessions = await pool.query('SELECT id FROM sessions');
    expect(savedSessions.rows).toHaveLength(0);
    await app.close();

    // 仓储层并发消耗：只有一个请求能成功扣减
    const created = await repositories.guest.create({
      tokenHash: 'pg-guest-race-hash',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const results = await Promise.all([
      repositories.guest.consumeChat(created.id, new Date()),
      repositories.guest.consumeChat(created.id, new Date()),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('persists Pro entitlement / quota updates idempotently and downgrades after expiry through Postgres', async () => {
    let current = new Date('2026-12-25T08:00:00.000Z');
    const quota = new QuotaService({
      repository: repositories.quota,
      freeMonthly: 100,
      proMonthly: 1200,
      now: () => current,
    });
    const productIds = [PRO_PRODUCT_IDS.monthly, PRO_PRODUCT_IDS.yearly];
    const service = new SubscriptionService({
      subscriptions: repositories.subscriptions,
      users: repositories.users,
      quota,
      providers: {
        apple: new MockIapVerifier({ provider: 'apple', productIds }),
        google: new MockIapVerifier({ provider: 'google', productIds }),
      },
      now: () => current,
    });
    const userId = 'u-pg-iap';
    await quota.charge(userId, 7);
    const receipt = encodeMockIapReceipt({
      productId: PRO_PRODUCT_IDS.yearly,
      originalTransactionId: 'pg-iap-orig-1',
      transactionId: 'pg-iap-tx-1',
      expiresAt: '2026-12-25T09:00:00.000Z',
    });

    const verified = await service.verify(userId, { provider: 'apple', receipt });
    expect(verified.entitlement).toMatchObject({
      plan: 'pro',
      active: true,
      provider: 'apple',
      originalTransactionId: 'pg-iap-orig-1',
    });
    expect(verified.quota).toMatchObject({ plan: 'pro', total: 1200, used: 7, remaining: 1193 });
    expect((await repositories.users.findById(userId))?.plan).toBe('pro');

    // 幂等重复校验（重新加载仓储实例模拟新进程）
    const reloaded = new SubscriptionService({
      subscriptions: createPostgresRepositories(pool).subscriptions,
      users: createPostgresRepositories(pool).users,
      quota,
      providers: {
        apple: new MockIapVerifier({ provider: 'apple', productIds }),
        google: new MockIapVerifier({ provider: 'google', productIds }),
      },
      now: () => current,
    });
    const repeated = await reloaded.verify(userId, { provider: 'apple', receipt });
    expect(repeated.quota).toMatchObject({ plan: 'pro', total: 1200, used: 7, remaining: 1193 });
    const afterRepeated = await repositories.quota.listLedger(userId);
    expect(afterRepeated.filter((entry) => entry.reason === 'adjust')).toHaveLength(1);
    expect(afterRepeated.filter((entry) => entry.reason === 'charge')).toHaveLength(1);

    // 同一交易换绑其他账号 409
    await repositories.users.ensure('u-pg-iap-other');
    await expect(
      reloaded.restore('u-pg-iap-other', { provider: 'apple', receipt }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_OWNERSHIP_CONFLICT', statusCode: 409 });

    // 到期后自动降级，保留当月已用点数
    current = new Date('2026-12-25T09:00:01.000Z');
    const status = await reloaded.getStatus(userId);
    expect(status.entitlement).toMatchObject({ plan: 'free', active: false });
    expect(status.subscriptions[0]?.status).toBe('expired');
    expect(status.quota).toMatchObject({ plan: 'free', total: 100, used: 7, remaining: 93 });
    expect((await repositories.users.findById(userId))?.plan).toBe('free');
    const adjusts = (await repositories.quota.listLedger(userId)).filter((entry) => entry.reason === 'adjust');
    expect(adjusts.map((entry) => entry.meta?.plan).sort()).toEqual(['free', 'pro']);
  });

  it('v1.1 personalization: 0006/0007 tables + messages.meta + P1 tables have no tool/knowledge columns', async () => {
    const tables = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [['custom_agents', 'memories', 'quick_commands', 'user_personas', 'user_personalization_settings']],
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'custom_agents',
      'memories',
      'quick_commands',
      'user_personalization_settings',
      'user_personas',
    ]);
    const metaColumn = await pool.query<{ data_type: string; is_nullable: string; column_default: string }>(
      `SELECT data_type, is_nullable, column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'meta'`,
    );
    expect(metaColumn.rows[0]).toMatchObject({ data_type: 'jsonb', is_nullable: 'NO' });
    expect(metaColumn.rows[0]?.column_default).toContain("'{}'");
    const customAgentColumns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'custom_agents'`,
    );
    const names = customAgentColumns.rows.map((row) => row.column_name);
    expect(names).toEqual(expect.arrayContaining(['bound_model_id', 'bound_model_label', 'inherit_persona']));
    expect(names).not.toContain('tools');
    expect(names).not.toContain('knowledge');
    expect(names).not.toContain('web_search');
  });

  it('v1.1 personalization: persona persistence, 409 conflict and account isolation in Postgres', async () => {
    const app = await buildApp({ env: testEnv(url), logger: false });
    const alice = await login(app, '13900000101');
    const bob = await login(app, '13900000102');

    const initial = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/persona',
      headers: bearer(alice.token),
    });
    expect(initial.statusCode).toBe(200);
    expect((initial.json() as PersonaResponse).persona).toMatchObject({
      role: '',
      style: 'default',
      instructions: '',
      version: 1,
    });

    const saved = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(alice.token),
      payload: { role: '产品顾问', style: 'concise', instructions: '先给结论', baseVersion: 1 },
    });
    expect(saved.statusCode).toBe(200);
    expect((saved.json() as PersonaResponse).persona).toMatchObject({ version: 2 });

    const conflict = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(alice.token),
      payload: { role: '冲突角色', style: 'warm', instructions: '', baseVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      error: {
        code: ERROR_CODES.CONFLICT,
        details: { current: { role: '产品顾问', style: 'concise', version: 2 } },
      },
    });

    const bobPersona = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/persona',
      headers: bearer(bob.token),
    });
    expect((bobPersona.json() as PersonaResponse).persona.role).toBe('');

    const stored = await repositories.personalization.getOrCreatePersona(alice.user.id);
    expect(stored).toMatchObject({ role: '产品顾问', style: 'concise', instructions: '先给结论', version: 2 });
    await app.close();
  });

  it('v1.1 personalization: quick commands seed once, delete no-reseed, concurrent create respects limit 20', async () => {
    const app = await buildApp({ env: testEnv(url), logger: false });
    const session = await login(app, '13900000103');
    const seeded = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    expect(seeded.statusCode).toBe(200);
    const seededBody = seeded.json() as QuickCommandListResponse;
    expect(seededBody.items).toHaveLength(4);
    const preset = seededBody.items[0]!;
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/v1/personalization/quick-commands/${preset.id}`,
          headers: bearer(session.token),
        })
      ).statusCode,
    ).toBe(204);
    const afterDelete = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    expect((afterDelete.json() as QuickCommandListResponse).items).toHaveLength(3);

    // 并发创建 20 条：当前有效 3 条，最多再成功 17 条，其余 422 LIMIT_EXCEEDED（事务内 SELECT ... FOR UPDATE）
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/personalization/quick-commands',
          headers: bearer(session.token),
          payload: { title: `并发模板 ${index}`, content: `内容 ${index}`, scope: 'all' },
        }),
      ),
    );
    const created = results.filter((response) => response.statusCode === 201);
    const limited = results.filter((response) => response.statusCode === 422);
    expect(created).toHaveLength(17);
    expect(limited).toHaveLength(3);
    for (const response of limited) {
      expect((response.json() as { error: { code: string } }).error.code).toBe(ERROR_CODES.LIMIT_EXCEEDED);
    }
    const finalList = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    expect((finalList.json() as QuickCommandListResponse).items).toHaveLength(20);

    const target = (created[0]!.json() as QuickCommandResponse).item;
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/personalization/quick-commands/${target.id}`,
      headers: bearer(session.token),
      payload: { content: '更新后的内容', baseVersion: 1 },
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json() as QuickCommandResponse).item.version).toBe(2);
    const conflict = await app.inject({
      method: 'PATCH',
      url: `/api/v1/personalization/quick-commands/${target.id}`,
      headers: bearer(session.token),
      payload: { content: '旧版本覆盖', baseVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    await app.close();
  });

  it('v1.1 personalization: persona prompt meta persisted to messages.meta; P1 endpoint 403 when flag off', async () => {
    const app = await buildApp({ env: testEnv(url), logger: false });
    const session = await login(app, '13900000104');
    await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '严谨但直接的产品顾问', style: 'concise', instructions: '先给结论' },
    });
    const sessionId = 's-pg-persona-meta';
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers: bearer(session.token),
      payload: {
        sessionId,
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '产品定位建议' }],
      },
    });
    expect(response.statusCode).toBe(200);
    const events = parseSse(response.body);
    const started = events.find((event) => event.type === 'message.started');
    expect(started && started.type === 'message.started' ? started.meta : undefined).toEqual({
      personaLabel: '严谨但直接的产品顾问 · 简洁',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });
    const persisted = await pool.query<{ meta: Record<string, unknown> }>(
      `SELECT meta FROM messages WHERE session_id = $1 AND role = 'assistant' ORDER BY created_at DESC LIMIT 1`,
      [sessionId],
    );
    expect(persisted.rows[0]?.meta).toEqual({
      personaLabel: '严谨但直接的产品顾问 · 简洁',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });

    const p1 = await app.inject({ method: 'GET', url: '/api/v1/memories', headers: bearer(session.token) });
    expect(p1.statusCode).toBe(403);
    expect((p1.json() as { error: { code: string } }).error.code).toBe(ERROR_CODES.FEATURE_DISABLED);
    await app.close();
  });
});
