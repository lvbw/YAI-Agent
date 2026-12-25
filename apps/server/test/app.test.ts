import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AuthSessionResponse, ChatStreamEvent } from '@yai/shared';
import { buildApp } from '../src/app';
import type { Env } from '../src/env';
import { createInMemoryRepositories } from './helpers/in-memory-repositories';

const testStorageDir = path.join(os.tmpdir(), 'yai-agent-app-test-storage');

function testEnv(overrides: Partial<Env> = {}): Env {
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
    DATABASE_URL: '',
    DATABASE_SSL: 'disable',
    DATABASE_POOL_MAX: 10,
    DATABASE_IDLE_TIMEOUT_MS: 30_000,
    DATABASE_CONNECTION_TIMEOUT_MS: 10_000,
    STORAGE_DRIVER: 'local',
    YAI_STORAGE_DIR: testStorageDir,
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

async function requestCode(
  app: Awaited<ReturnType<typeof buildApp>>,
  target: string,
  channel: 'phone' | 'email' = 'phone',
) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/code',
    payload: { channel, target },
  });
  return { response, body: response.json() as { devCode?: string } };
}

async function login(
  app: Awaited<ReturnType<typeof buildApp>>,
  target = '13800000001',
  channel: 'phone' | 'email' = 'phone',
): Promise<AuthSessionResponse> {
  const { response, body } = await requestCode(app, target, channel);
  expect(response.statusCode).toBe(200);
  expect(body.devCode).toMatch(/^\d{6}$/);
  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    payload: { channel, target, code: body.devCode },
  });
  expect(verified.statusCode).toBe(200);
  return verified.json() as AuthSessionResponse;
}

async function chat(
  app: Awaited<ReturnType<typeof buildApp>>,
  payload: Record<string, unknown>,
  token: string,
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/chat/stream',
    headers: bearer(token),
    payload,
  });
}

async function uploadDocument(
  app: Awaited<ReturnType<typeof buildApp>>,
  token: string,
  input: { name: string; mime: string; content: string | Buffer; sessionId?: string },
) {
  const buffer = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content, 'utf8');
  const presign = await app.inject({
    method: 'POST',
    url: '/api/v1/uploads/presign',
    headers: bearer(token),
    payload: {
      name: input.name,
      mime: input.mime,
      sizeBytes: buffer.length,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    },
  });
  expect(presign.statusCode).toBe(200);
  const presignBody = presign.json() as {
    attachment: { id: string };
    upload: { url: string; headers: Record<string, string> };
  };
  const put = await app.inject({
    method: 'PUT',
    url: presignBody.upload.url,
    headers: presignBody.upload.headers,
    payload: buffer,
  });
  expect(put.statusCode).toBe(200);
  const complete = await app.inject({
    method: 'POST',
    url: `/api/v1/uploads/${presignBody.attachment.id}/complete`,
    headers: bearer(token),
  });
  return { attachmentId: presignBody.attachment.id, complete };
}

describe('catalog & health', () => {
  it('exposes health, models, agents publicly and requires login for quota', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });

    const health = await app.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, modelMode: 'mock' });

    const models = await app.inject({ method: 'GET', url: '/api/v1/models/builtin' });
    expect(models.json().models.map((model: { id: string }) => model.id)).toEqual(['builtin-fast', 'builtin-deep']);

    const agents = await app.inject({ method: 'GET', url: '/api/v1/agents' });
    expect(agents.json().agents.map((agent: { id: string }) => agent.id)).toEqual(['general', 'research', 'document']);

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/quota' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json().error.code).toBe('UNAUTHORIZED');

    // 客户端自报 x-user-id 不再被信任
    const spoofed = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: { 'x-user-id': 'u-catalog' } });
    expect(spoofed.statusCode).toBe(401);

    const session = await login(app);
    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
    expect(quota.statusCode).toBe(200);
    expect(quota.json()).toMatchObject({
      userId: session.user.id,
      plan: 'free',
      total: 100,
      used: 0,
      remaining: 100,
      state: 'ok',
    });

    await app.close();
  });
});

describe('verification-code auth', () => {
  it('issues code, verifies with email normalization, rejects invalid or reused code', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });

    const invalidPhone = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/code',
      payload: { channel: 'phone', target: 'not-a-phone' },
    });
    expect(invalidPhone.statusCode).toBe(400);
    expect(invalidPhone.json().error.code).toBe('INVALID_REQUEST');

    const extraField = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/code',
      payload: { channel: 'email', target: 'a@example.com', apiKey: 'sk-should-be-rejected' },
    });
    expect(extraField.statusCode).toBe(400);

    const { response, body } = await requestCode(app, 'Test@Example.com', 'email');
    expect(response.statusCode).toBe(200);
    expect(body).toMatchObject({ ok: true, expiresInSeconds: 300, resendAfterSeconds: 60 });
    const code = body.devCode ?? '';

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify',
      payload: { channel: 'email', target: 'test@example.com', code: '000000' === code ? '111111' : '000000' },
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe('AUTH_CODE_INVALID');

    const verified = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify',
      payload: { channel: 'email', target: 'TEST@example.com', code },
    });
    expect(verified.statusCode).toBe(200);
    const session = verified.json() as AuthSessionResponse;
    expect(session).toMatchObject({
      tokenType: 'Bearer',
      user: { plan: 'free', phone: null, email: 'test@example.com' },
    });
    expect(session.token.length).toBeGreaterThan(30);
    expect(session.refreshToken.length).toBeGreaterThan(30);
    expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify',
      payload: { channel: 'email', target: 'test@example.com', code },
    });
    expect(reused.statusCode).toBe(400);
    expect(reused.json().error.code).toBe('AUTH_CODE_INVALID');

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
    expect(quota.statusCode).toBe(200);
    expect(quota.json().userId).toBe(session.user.id);

    // 非生产环境返回 devCode；生产环境由 echoCode=false 控制（见 AuthService 单测）
    await app.close();
  });

  it('rate limits code requests by cooldown and per-IP quota with 429 + Retry-After', async () => {
    const cooldownApp = await buildApp({
      env: testEnv(),
      logger: false,
      repositories: createInMemoryRepositories(),
    });
    const first = await requestCode(cooldownApp, '13800000011');
    expect(first.response.statusCode).toBe(200);
    const second = await requestCode(cooldownApp, '13800000011');
    expect(second.response.statusCode).toBe(429);
    expect(second.response.json().error.code).toBe('RATE_LIMITED');
    expect(Number(second.response.headers['retry-after'])).toBeGreaterThan(0);
    expect(second.response.json().error.details.retryAfterSeconds).toBeGreaterThan(0);
    await cooldownApp.close();

    const ipApp = await buildApp({
      env: testEnv({ AUTH_CODE_RESEND_COOLDOWN_SECONDS: 0, AUTH_CODE_MAX_PER_IP_PER_HOUR: 2 }),
      logger: false,
      repositories: createInMemoryRepositories(),
    });
    expect((await requestCode(ipApp, '13800000012')).response.statusCode).toBe(200);
    expect((await requestCode(ipApp, '13800000013')).response.statusCode).toBe(200);
    const blocked = await requestCode(ipApp, '13800000014');
    expect(blocked.response.statusCode).toBe(429);
    expect(blocked.response.json().error.code).toBe('RATE_LIMITED');
    await ipApp.close();
  });

  it('blocks code after too many wrong attempts and rate limits verification per IP', async () => {
    const app = await buildApp({
      env: testEnv({ AUTH_CODE_MAX_ATTEMPTS: 3, AUTH_VERIFY_MAX_PER_IP: 4 }),
      logger: false,
      repositories: createInMemoryRepositories(),
    });
    const { body } = await requestCode(app, '13800000021');
    const code = body.devCode ?? '';
    const wrongCode = code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 3; i += 1) {
      const attempt = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify',
        payload: { channel: 'phone', target: '13800000021', code: wrongCode },
      });
      expect(attempt.statusCode).toBe(400);
      expect(attempt.json().error.code).toBe('AUTH_CODE_INVALID');
    }

    // 尝试次数用尽后，即使验证码正确也已失效
    const afterLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify',
      payload: { channel: 'phone', target: '13800000021', code },
    });
    expect(afterLimit.statusCode).toBe(400);

    // 第 5 次触发每 IP 校验窗口限流
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify',
      payload: { channel: 'phone', target: '13800000021', code },
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('RATE_LIMITED');

    await app.close();
  });

  it('rotates tokens on refresh and revokes access + refresh on logout', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });
    const session = await login(app, '13800000031');

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const next = refreshed.json() as AuthSessionResponse;
    expect(next.token).not.toBe(session.token);
    expect(next.refreshToken).not.toBe(session.refreshToken);
    expect(next.user.id).toBe(session.user.id);

    // 旧令牌在轮换后立即失效
    const oldAccess = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
    expect(oldAccess.statusCode).toBe(401);
    const oldRefresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    expect(oldRefresh.statusCode).toBe(401);
    expect(oldRefresh.json().error.code).toBe('UNAUTHORIZED');

    const newAccess = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(next.token) });
    expect(newAccess.statusCode).toBe(200);

    const logout = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: bearer(next.token) });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(next.token) });
    expect(afterLogout.statusCode).toBe(401);
    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: next.refreshToken },
    });
    expect(refreshAfterLogout.statusCode).toBe(401);
    const logoutAgain = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: bearer(next.token) });
    expect(logoutAgain.statusCode).toBe(401);

    await app.close();
  });

  it('rejects malformed or unknown bearer tokens with 401 UNAUTHORIZED', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });

    for (const authorization of ['Basic abc', 'Bearer', 'Bearer not-a-real-token']) {
      const response = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: { authorization } });
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('UNAUTHORIZED');
    }

    await app.close();
  });
});

describe('builtin chat SSE', () => {
  it('streams general chat, deducts quota and emits usage before done', async () => {
    const repositories = createInMemoryRepositories();
    const app = await buildApp({ env: testEnv(), logger: false, repositories });
    const session = await login(app, '13800000101');

    const response = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '帮我把这段话改得更简洁' }],
      },
      session.token,
    );

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');

    const events = parseSse(response.body);
    const types = events.map((event) => event.type);
    expect(types[0]).toBe('message.started');
    expect(types.at(-2)).toBe('usage');
    expect(types.at(-1)).toBe('done');
    expect(types.filter((type) => type === 'delta').length).toBeGreaterThan(0);

    const usage = events.find((event) => event.type === 'usage');
    expect(usage).toMatchObject({
      type: 'usage',
      usage: { modelId: 'builtin-fast', modelName: 'YAI 极速', quotaCharged: 2, quotaRemaining: 98 },
    });

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
    expect(quota.json()).toMatchObject({ used: 2, remaining: 98 });

    const started = events.find((event) => event.type === 'message.started');
    expect(started).toMatchObject({ type: 'message.started', agentId: 'general', modelId: 'builtin-fast' });
    const sessions = await repositories.sessions.listByUser(session.user.id);
    expect(sessions).toHaveLength(1);
    const sessionId = sessions[0]!.id;
    expect(started && started.type === 'message.started' ? started.sessionId : '').toBe(sessionId);
    const persistedMessages = await repositories.messages.listBySession(sessionId);
    expect(persistedMessages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(persistedMessages[1]).toMatchObject({
      modelSource: 'builtin',
      modelLabel: 'YAI 极速',
      finishReason: 'stop',
      usage: { quotaCharged: 2, quotaRemaining: 98 },
    });
    const ledger = await repositories.quota.listLedger(session.user.id);
    expect(ledger.map((entry) => entry.reason)).toEqual(expect.arrayContaining(['estimate', 'charge']));

    await app.close();
  });

  it('requires login before streaming', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });
    const payload = {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: 'hi' }],
    };

    const anonymous = await app.inject({ method: 'POST', url: '/api/v1/chat/stream', payload });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json().error.code).toBe('UNAUTHORIZED');

    const spoofed = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/stream',
      headers: { 'x-user-id': 'u-test' },
      payload,
    });
    expect(spoofed.statusCode).toBe(401);

    await app.close();
  });

  it('rejects any request that tries to send an apiKey to the server', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });
    const session = await login(app, '13800000102');
    const response = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: 'hi' }],
        apiKey: 'sk-should-never-reach-server',
      },
      session.token,
    );
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('INVALID_REQUEST');
    await app.close();
  });

  it('blocks before streaming when quota is exhausted', async () => {
    const app = await buildApp({ env: testEnv({ QUOTA_FREE_MONTHLY: 5 }), logger: false, repositories: createInMemoryRepositories() });
    const session = await login(app, '13800000103');
    const response = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '写一份长报告' }],
      },
      session.token,
    );
    expect(response.statusCode).toBe(402);
    const body = response.json();
    expect(body.error.code).toBe('QUOTA_EXHAUSTED');
    expect(body.error.actions).toEqual(['use_own_model', 'upgrade_pro']);
    expect(body.error.details).toMatchObject({ remaining: 5, estimate: { min: 6, max: 12 } });

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
    expect(quota.json().remaining).toBe(5);
    await app.close();
  });

  it('requires explicit confirmation when remaining is below the estimate ceiling', async () => {
    const app = await buildApp({ env: testEnv({ QUOTA_FREE_MONTHLY: 1 }), logger: false, repositories: createInMemoryRepositories() });
    const session = await login(app, '13800000104');
    const payload = {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: 'hi' }],
    };

    const first = await chat(app, payload, session.token);
    expect(first.statusCode).toBe(402);
    expect(first.json().error.code).toBe('QUOTA_CONFIRM_REQUIRED');

    const second = await chat(app, { ...payload, confirmEstimate: true }, session.token);
    expect(second.statusCode).toBe(200);
    const events = parseSse(second.body);
    const usage = events.find((event) => event.type === 'usage');
    // 实扣封顶为剩余 1 点，不出现负数
    expect(usage).toMatchObject({ usage: { quotaCharged: 1, quotaRemaining: 0 } });
    await app.close();
  });

  it('runs research mock with steps, >=5 sources, artifact and report', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });
    const session = await login(app, '13800000105');
    const response = await chat(
      app,
      {
        agentId: 'research',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '调研 2026 年 AI 智能体 App 的竞争格局' }],
      },
      session.token,
    );
    expect(response.statusCode).toBe(200);
    const events = parseSse(response.body);
    const steps = events.filter((event) => event.type === 'step');
    expect(steps.length).toBeGreaterThanOrEqual(4);
    const sources = events.find((event) => event.type === 'sources');
    expect(sources && sources.type === 'sources' ? sources.sources.length : 0).toBeGreaterThanOrEqual(5);
    const artifact = events.find((event) => event.type === 'artifact');
    expect(artifact).toMatchObject({ type: 'artifact', artifact: { format: 'md' } });
    expect(events.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });
    expect(events.find((event) => event.type === 'usage')).toMatchObject({ usage: { quotaCharged: 8 } });
    await app.close();
  });

  it('guides users to add files, indexes uploads and refuses when the document has no evidence', async () => {
    const repositories = createInMemoryRepositories();
    const app = await buildApp({ env: testEnv(), logger: false, repositories });
    const session = await login(app, '13800000106');

    const noFiles = await chat(
      app,
      {
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '总结 3 个核心结论' }],
      },
      session.token,
    );
    const noFilesEvents = parseSse(noFiles.body);
    const noFilesText = noFilesEvents
      .filter((event) => event.type === 'delta')
      .map((event) => (event.type === 'delta' ? event.text : ''))
      .join('');
    expect(noFilesText).toContain('添加');
    expect(noFilesEvents.find((event) => event.type === 'usage')).toMatchObject({ usage: { quotaCharged: 0 } });

    const uploaded = await uploadDocument(app, session.token, {
      name: '市场报告.txt',
      mime: 'text/plain',
      content: [
        '2026 年 AI 助手市场呈现三个核心结论。',
        '',
        '第一，竞争焦点正从模型能力转向任务交付，报告把研究、文档、PPT、网站列为主要交付物。',
        '',
        '第二，移动端流量继续集中，2026 年 9 月中国 AI 原生 App 月活 5.46 亿，豆包 4.19 亿。',
        '',
        '第三，付费模式从单一会员转向额度池加 BYOK 兜底，Kimi、Chatbox、Cherry 都在用额度与点数承接 Agent 成本。',
      ].join('\n'),
    });
    expect(uploaded.complete.statusCode).toBe(200);
    expect(uploaded.complete.json()).toMatchObject({
      document: { id: uploaded.attachmentId, status: 'ready', chunkCount: 4 },
    });

    const refusal = await chat(
      app,
      {
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '火星殖民地的营收数据是多少？' }],
        attachmentIds: [uploaded.attachmentId],
      },
      session.token,
    );
    const refusalEvents = parseSse(refusal.body);
    expect(refusalEvents.find((event) => event.type === 'sources')).toBeUndefined();
    expect(refusalEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'refused' });
    expect(refusalEvents.find((event) => event.type === 'usage')).toMatchObject({ usage: { quotaCharged: 4 } });

    const answer = await chat(
      app,
      {
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '总结 3 个核心结论' }],
        attachmentIds: [uploaded.attachmentId],
      },
      session.token,
    );
    const answerEvents = parseSse(answer.body);
    const sources = answerEvents.find((event) => event.type === 'sources');
    expect(sources && sources.type === 'sources' ? sources.sources.length : 0).toBeGreaterThan(0);
    if (sources && sources.type === 'sources') {
      expect(sources.sources.every((source) => source.paragraph && source.quote)).toBe(true);
      expect(sources.sources.every((source) => source.attachmentId === uploaded.attachmentId)).toBe(true);
    }
    expect(answerEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });
    expect(answerEvents.find((event) => event.type === 'usage')).toMatchObject({ usage: { quotaCharged: 6 } });
    await app.close();
  });
});

describe('read-only shares', () => {
  const payload = {
    title: 'AI 智能体市场简报',
    messages: [
      { role: 'user', text: '调研 AI 智能体市场' },
      { role: 'assistant', text: '结论：任务交付成为竞争焦点。', modelName: 'YAI 深度' },
    ],
    sources: [{ id: 's1', title: 'QuestMobile 报告', domain: 'questmobile.com.cn', url: 'https://example.com/report' }],
  };

  it('requires login to create and revoke, checks ownership, keeps public read', async () => {
    const repositories = createInMemoryRepositories();
    const app = await buildApp({ env: testEnv(), logger: false, repositories });

    const anonymousCreate = await app.inject({ method: 'POST', url: '/api/v1/shares', payload });
    expect(anonymousCreate.statusCode).toBe(401);
    expect(anonymousCreate.json().error.code).toBe('UNAUTHORIZED');

    const spoofedCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/shares',
      headers: { 'x-user-id': 'u-owner' },
      payload,
    });
    expect(spoofedCreate.statusCode).toBe(401);

    const owner = await login(app, '13800000201');
    const created = await app.inject({ method: 'POST', url: '/api/v1/shares', headers: bearer(owner.token), payload });
    expect(created.statusCode).toBe(201);
    const { token, url } = created.json();
    expect(token.length).toBeGreaterThan(30);
    expect(url).toBe(`http://localhost:3000/s/${token}`);
    expect((await repositories.shares.findByToken(token))?.userId).toBe(owner.user.id);

    const fetched = await app.inject({ method: 'GET', url: `/api/v1/shares/${token}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ title: payload.title, messages: payload.messages });
    expect(fetched.json()).not.toHaveProperty('revokedAt');

    const anonymousRevoke = await app.inject({ method: 'DELETE', url: `/api/v1/shares/${token}` });
    expect(anonymousRevoke.statusCode).toBe(401);

    const other = await login(app, '13800000202');
    const forbidden = await app.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${token}`,
      headers: bearer(other.token),
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error.code).toBe('FORBIDDEN');
    expect((await app.inject({ method: 'GET', url: `/api/v1/shares/${token}` })).statusCode).toBe(200);

    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${token}`,
      headers: bearer(owner.token),
    });
    expect(revoked.statusCode).toBe(204);

    const afterRevoke = await app.inject({ method: 'GET', url: `/api/v1/shares/${token}` });
    expect(afterRevoke.statusCode).toBe(410);
    expect(afterRevoke.json().error.code).toBe('SHARE_REVOKED');

    // 重复撤销幂等
    const again = await app.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${token}`,
      headers: bearer(owner.token),
    });
    expect(again.statusCode).toBe(204);

    const missing = await app.inject({ method: 'GET', url: '/api/v1/shares/not-a-real-token' });
    expect(missing.statusCode).toBe(404);

    const missingRevoke = await app.inject({
      method: 'DELETE',
      url: '/api/v1/shares/not-a-real-token',
      headers: bearer(owner.token),
    });
    expect(missingRevoke.statusCode).toBe(404);

    // 历史无主分享（user_id 为空）不能被任意登录用户撤销
    await repositories.shares.create({
      token: 'legacy-ownerless-token',
      title: '无主分享',
      snapshot: {
        token: 'legacy-ownerless-token',
        title: '无主分享',
        createdAt: new Date().toISOString(),
        messages: [{ role: 'user', text: 'hi' }],
      },
    });
    const legacyRevoke = await app.inject({
      method: 'DELETE',
      url: '/api/v1/shares/legacy-ownerless-token',
      headers: bearer(owner.token),
    });
    expect(legacyRevoke.statusCode).toBe(403);

    const withSecret = await app.inject({
      method: 'POST',
      url: '/api/v1/shares',
      headers: bearer(owner.token),
      payload: { ...payload, apiKey: 'sk-must-not-be-shared' },
    });
    expect(withSecret.statusCode).toBe(400);

    await app.close();
  });
});
