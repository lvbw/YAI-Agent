import { describe, expect, it } from 'vitest';
import type { ChatStreamEvent } from '@yai/shared';
import { buildApp } from '../src/app';
import type { Env } from '../src/env';
import { createInMemoryRepositories } from './helpers/in-memory-repositories';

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
    YAI_POINTS_PER_1K_FAST: 0.5,
    YAI_POINTS_PER_1K_DEEP: 2,
    QUOTA_FREE_MONTHLY: 100,
    QUOTA_PRO_MONTHLY: 1200,
    SHARE_WEB_BASE_URL: 'http://localhost:3000',
    MOCK_DELAY_MS: 0,
    DATABASE_URL: '',
    DATABASE_SSL: 'disable',
    DATABASE_POOL_MAX: 10,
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

async function chat(app: Awaited<ReturnType<typeof buildApp>>, payload: Record<string, unknown>, userId = 'u-test') {
  return app.inject({
    method: 'POST',
    url: '/api/v1/chat/stream',
    headers: { 'x-user-id': userId },
    payload,
  });
}

describe('catalog & health', () => {
  it('exposes health, two builtin models, agents and quota', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });

    const health = await app.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, modelMode: 'mock' });

    const models = await app.inject({ method: 'GET', url: '/api/v1/models/builtin' });
    expect(models.json().models.map((model: { id: string }) => model.id)).toEqual(['builtin-fast', 'builtin-deep']);

    const agents = await app.inject({ method: 'GET', url: '/api/v1/agents' });
    expect(agents.json().agents.map((agent: { id: string }) => agent.id)).toEqual(['general', 'research', 'document']);

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: { 'x-user-id': 'u-catalog' } });
    expect(quota.json()).toMatchObject({ plan: 'free', total: 100, used: 0, remaining: 100, state: 'ok' });

    await app.close();
  });
});

describe('builtin chat SSE', () => {
  it('streams general chat, deducts quota and emits usage before done', async () => {
    const repositories = createInMemoryRepositories();
    const app = await buildApp({ env: testEnv(), logger: false, repositories });

    const response = await chat(app, {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: '帮我把这段话改得更简洁' }],
    });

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

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: { 'x-user-id': 'u-test' } });
    expect(quota.json()).toMatchObject({ used: 2, remaining: 98 });

    const started = events.find((event) => event.type === 'message.started');
    expect(started).toMatchObject({ type: 'message.started', agentId: 'general', modelId: 'builtin-fast' });
    const sessions = await repositories.sessions.listByUser('u-test');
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
    const ledger = await repositories.quota.listLedger('u-test');
    expect(ledger.map((entry) => entry.reason)).toEqual(expect.arrayContaining(['estimate', 'charge']));

    await app.close();
  });

  it('rejects any request that tries to send an apiKey to the server', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });
    const response = await chat(app, {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: 'hi' }],
      apiKey: 'sk-should-never-reach-server',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('INVALID_REQUEST');
    await app.close();
  });

  it('blocks before streaming when quota is exhausted', async () => {
    const app = await buildApp({ env: testEnv({ QUOTA_FREE_MONTHLY: 5 }), logger: false, repositories: createInMemoryRepositories() });
    const response = await chat(app, {
      agentId: 'general',
      modelId: 'builtin-deep',
      messages: [{ role: 'user', content: '写一份长报告' }],
    });
    expect(response.statusCode).toBe(402);
    const body = response.json();
    expect(body.error.code).toBe('QUOTA_EXHAUSTED');
    expect(body.error.actions).toEqual(['use_own_model', 'upgrade_pro']);
    expect(body.error.details).toMatchObject({ remaining: 5, estimate: { min: 6, max: 12 } });

    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: { 'x-user-id': 'u-test' } });
    expect(quota.json().remaining).toBe(5);
    await app.close();
  });

  it('requires explicit confirmation when remaining is below the estimate ceiling', async () => {
    const app = await buildApp({ env: testEnv({ QUOTA_FREE_MONTHLY: 1 }), logger: false, repositories: createInMemoryRepositories() });
    const payload = {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: 'hi' }],
    };

    const first = await chat(app, payload);
    expect(first.statusCode).toBe(402);
    expect(first.json().error.code).toBe('QUOTA_CONFIRM_REQUIRED');

    const second = await chat(app, { ...payload, confirmEstimate: true });
    expect(second.statusCode).toBe(200);
    const events = parseSse(second.body);
    const usage = events.find((event) => event.type === 'usage');
    // 实扣封顶为剩余 1 点，不出现负数
    expect(usage).toMatchObject({ usage: { quotaCharged: 1, quotaRemaining: 0 } });
    await app.close();
  });

  it('runs research mock with steps, >=5 sources, artifact and report', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });
    const response = await chat(app, {
      agentId: 'research',
      modelId: 'builtin-deep',
      messages: [{ role: 'user', content: '调研 2026 年 AI 智能体 App 的竞争格局' }],
    });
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

  it('guides users to add files and refuses when the document has no evidence', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });

    const noFiles = await chat(app, {
      agentId: 'document',
      modelId: 'builtin-deep',
      messages: [{ role: 'user', content: '总结 3 个核心结论' }],
    });
    const noFilesEvents = parseSse(noFiles.body);
    const noFilesText = noFilesEvents
      .filter((event) => event.type === 'delta')
      .map((event) => (event.type === 'delta' ? event.text : ''))
      .join('');
    expect(noFilesText).toContain('添加');
    expect(noFilesEvents.find((event) => event.type === 'usage')).toMatchObject({ usage: { quotaCharged: 0 } });

    const refusal = await chat(app, {
      agentId: 'document',
      modelId: 'builtin-deep',
      messages: [{ role: 'user', content: '报告里有没有营收数据？' }],
      attachmentIds: ['file-1'],
    });
    const refusalEvents = parseSse(refusal.body);
    expect(refusalEvents.find((event) => event.type === 'sources')).toBeUndefined();
    expect(refusalEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'refused' });

    const answer = await chat(app, {
      agentId: 'document',
      modelId: 'builtin-deep',
      messages: [{ role: 'user', content: '总结 3 个核心结论' }],
      attachmentIds: ['file-1'],
    });
    const answerEvents = parseSse(answer.body);
    const sources = answerEvents.find((event) => event.type === 'sources');
    expect(sources && sources.type === 'sources' ? sources.sources.every((source) => source.page) : false).toBe(true);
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

  it('creates, reads, revokes and rejects non-whitelisted fields', async () => {
    const app = await buildApp({ env: testEnv(), logger: false, repositories: createInMemoryRepositories() });

    const created = await app.inject({ method: 'POST', url: '/api/v1/shares', payload });
    expect(created.statusCode).toBe(201);
    const { token, url } = created.json();
    expect(token.length).toBeGreaterThan(30);
    expect(url).toBe(`http://localhost:3000/s/${token}`);

    const fetched = await app.inject({ method: 'GET', url: `/api/v1/shares/${token}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ title: payload.title, messages: payload.messages });
    expect(fetched.json()).not.toHaveProperty('revokedAt');

    const revoked = await app.inject({ method: 'DELETE', url: `/api/v1/shares/${token}` });
    expect(revoked.statusCode).toBe(204);

    const afterRevoke = await app.inject({ method: 'GET', url: `/api/v1/shares/${token}` });
    expect(afterRevoke.statusCode).toBe(410);
    expect(afterRevoke.json().error.code).toBe('SHARE_REVOKED');

    const missing = await app.inject({ method: 'GET', url: '/api/v1/shares/not-a-real-token' });
    expect(missing.statusCode).toBe(404);

    const withSecret = await app.inject({
      method: 'POST',
      url: '/api/v1/shares',
      payload: { ...payload, apiKey: 'sk-must-not-be-shared' },
    });
    expect(withSecret.statusCode).toBe(400);

    await app.close();
  });
});
