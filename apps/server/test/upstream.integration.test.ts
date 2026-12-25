import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { AuthSessionResponse, ChatStreamEvent } from '@yai/shared';
import { buildApp } from '../src/app';
import type { Repositories } from '../src/db/repositories';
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
    YAI_STORAGE_DIR: '',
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
  target = '13800000901',
): Promise<AuthSessionResponse> {
  const codeResponse = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/code',
    payload: { channel: 'phone', target },
  });
  expect(codeResponse.statusCode).toBe(200);
  const { devCode } = codeResponse.json() as { devCode: string };
  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    payload: { channel: 'phone', target, code: devCode },
  });
  expect(verified.statusCode).toBe(200);
  return verified.json() as AuthSessionResponse;
}

function writeSse(res: ServerResponse, payload: unknown): void {
  const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.write(`data: ${data}\n\n`);
}

function startSseHeaders(res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
  });
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

interface MockUpstreamCall {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingMessage['headers'];
  body: string;
}

async function startMockUpstream(
  handler: (req: IncomingMessage, res: ServerResponse, body: string, callIndex: number) => void | Promise<void>,
): Promise<{ baseUrl: string; calls: MockUpstreamCall[]; close: () => Promise<void> }> {
  const calls: MockUpstreamCall[] = [];
  const server = createServer(async (req, res) => {
    const body = await readRequestBody(req);
    const callIndex = calls.length;
    calls.push({ method: req.method, url: req.url, headers: req.headers, body });
    try {
      await handler(req, res, body, callIndex);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    calls,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function waitFor<T>(probe: () => Promise<T | undefined>, timeoutMs = 3_000): Promise<T> {
  const startedAt = Date.now();
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() - startedAt > timeoutMs) throw new Error('等待状态超时');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('UpstreamModelGateway end-to-end with local mock upstream', () => {
  it('streams builtin chat over real HTTP SSE, persists usage and charges tokens', async () => {
    const upstream = await startMockUpstream((_req, res) => {
      startSseHeaders(res);
      writeSse(res, { choices: [{ delta: { role: 'assistant', content: '' } }] });
      writeSse(res, { choices: [{ delta: { content: '第一段' } }] });
      writeSse(res, { choices: [{ delta: { content: '第二段' } }] });
      writeSse(res, {
        choices: [{ delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 600, completion_tokens: 400 },
      });
      writeSse(res, '[DONE]');
      res.end();
    });
    const repositories = createInMemoryRepositories();
    const app = await buildApp({
      env: testEnv({
        YAI_MODEL_MODE: 'upstream',
        YAI_CLOUD_BASE_URL: upstream.baseUrl,
        YAI_CLOUD_API_KEY: 'upstream-secret-key-1234',
        YAI_CLOUD_MODEL_FAST: 'fast-real',
        YAI_CLOUD_MODEL_DEEP: 'deep-real',
        YAI_UPSTREAM_RETRY_BASE_DELAY_MS: 5,
        YAI_UPSTREAM_RETRY_MAX_DELAY_MS: 20,
      }),
      logger: false,
      repositories,
    });
    try {
      const session = await login(app);
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/chat/stream',
        headers: bearer(session.token),
        payload: {
          agentId: 'general',
          modelId: 'builtin-deep',
          messages: [{ role: 'user', content: '你好' }],
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/event-stream');
      expect(response.body).not.toContain('upstream-secret-key-1234');
      expect(response.body).not.toContain('deep-real');

      const events = parseSse(response.body);
      expect(events[0]).toMatchObject({ type: 'message.started', modelId: 'builtin-deep' });
      expect(events.slice(-2).map((event) => event.type)).toEqual(['usage', 'done']);
      expect(events.some((event) => event.type === 'error')).toBe(false);
      const deltas = events
        .filter((event) => event.type === 'delta')
        .map((event) => (event.type === 'delta' ? event.text : ''))
        .join('');
      expect(deltas).toBe('第一段第二段');
      expect(events.find((event) => event.type === 'usage')).toMatchObject({
        type: 'usage',
        usage: {
          modelId: 'builtin-deep',
          modelName: 'YAI 深度',
          source: 'builtin',
          quotaCharged: 2,
          quotaRemaining: 98,
          inputTokens: 600,
          outputTokens: 400,
        },
      });
      expect(events.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });

      expect(upstream.calls).toHaveLength(1);
      expect(upstream.calls[0]!.method).toBe('POST');
      expect(upstream.calls[0]!.url).toBe('/v1/chat/completions');
      expect(upstream.calls[0]!.headers.authorization).toBe('Bearer upstream-secret-key-1234');
      expect(upstream.calls[0]!.headers.accept).toBe('text/event-stream');
      expect(JSON.parse(upstream.calls[0]!.body)).toMatchObject({
        model: 'deep-real',
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: 'system', content: expect.any(String) },
          { role: 'user', content: '你好' },
        ],
      });

      const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
      expect(quota.json()).toMatchObject({ used: 2, remaining: 98 });

      const sessions = await repositories.sessions.listByUser(session.user.id);
      expect(sessions).toHaveLength(1);
      const messages = await repositories.messages.listBySession(sessions[0]!.id);
      expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
      expect(messages[1]).toMatchObject({
        content: '第一段第二段',
        modelSource: 'builtin',
        modelLabel: 'YAI 深度',
        finishReason: 'stop',
        usage: { quotaCharged: 2, quotaRemaining: 98, inputTokens: 600, outputTokens: 400 },
      });
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  it('retries an upstream 503 then succeeds without leaking upstream bodies', async () => {
    const upstream = await startMockUpstream((_req, res, _body, callIndex) => {
      if (callIndex === 0) {
        res.writeHead(503, { 'content-type': 'text/plain', 'retry-after': '0' });
        res.end('upstream-secret-key-1234 leaked body');
        return;
      }
      startSseHeaders(res);
      writeSse(res, { choices: [{ delta: { content: '重试成功' } }] });
      writeSse(res, { usage: { input_tokens: 100, output_tokens: 100 } });
      writeSse(res, '[DONE]');
      res.end();
    });
    const app = await buildApp({
      env: testEnv({
        YAI_MODEL_MODE: 'upstream',
        YAI_CLOUD_BASE_URL: upstream.baseUrl,
        YAI_CLOUD_API_KEY: 'upstream-secret-key-1234',
        YAI_CLOUD_MODEL_FAST: 'fast-real',
        YAI_CLOUD_MODEL_DEEP: 'deep-real',
        YAI_UPSTREAM_MAX_RETRIES: 2,
        YAI_UPSTREAM_RETRY_BASE_DELAY_MS: 5,
        YAI_UPSTREAM_RETRY_MAX_DELAY_MS: 20,
      }),
      logger: false,
      repositories: createInMemoryRepositories(),
    });
    try {
      const session = await login(app, '13800000902');
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/chat/stream',
        headers: bearer(session.token),
        payload: {
          agentId: 'general',
          modelId: 'builtin-fast',
          messages: [{ role: 'user', content: 'hi' }],
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toContain('upstream-secret-key-1234');
      expect(response.body).not.toContain('leaked body');
      const events = parseSse(response.body);
      expect(events.some((event) => event.type === 'error')).toBe(false);
      expect(events.find((event) => event.type === 'usage')).toMatchObject({
        usage: { quotaCharged: 1, quotaRemaining: 99 },
      });
      expect(upstream.calls).toHaveLength(2);
      expect(JSON.parse(upstream.calls[0]!.body).model).toBe('fast-real');
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  it('maps exhausted upstream 5xx to SSE error with zero charge and retryable action', async () => {
    const upstream = await startMockUpstream((_req, res) => {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('upstream-secret-key-1234 leaked detail');
    });
    const repositories = createInMemoryRepositories();
    const app = await buildApp({
      env: testEnv({
        YAI_MODEL_MODE: 'upstream',
        YAI_CLOUD_BASE_URL: upstream.baseUrl,
        YAI_CLOUD_API_KEY: 'upstream-secret-key-1234',
        YAI_CLOUD_MODEL_FAST: 'fast-real',
        YAI_CLOUD_MODEL_DEEP: 'deep-real',
        YAI_UPSTREAM_MAX_RETRIES: 1,
        YAI_UPSTREAM_RETRY_BASE_DELAY_MS: 5,
        YAI_UPSTREAM_RETRY_MAX_DELAY_MS: 20,
      }),
      logger: false,
      repositories,
    });
    try {
      const session = await login(app, '13800000903');
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/chat/stream',
        headers: bearer(session.token),
        payload: {
          agentId: 'general',
          modelId: 'builtin-fast',
          messages: [{ role: 'user', content: 'hi' }],
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toContain('upstream-secret-key-1234');
      expect(response.body).not.toContain('leaked detail');
      const events = parseSse(response.body);
      const errorEvents = events.filter((event) => event.type === 'error');
      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0]).toMatchObject({
        type: 'error',
        code: 'UPSTREAM_ERROR',
        retryable: true,
        actions: ['retry', 'use_own_model'],
      });
      expect(events.find((event) => event.type === 'usage')).toMatchObject({
        usage: { quotaCharged: 0 },
      });
      expect(events.at(-1)).toMatchObject({ type: 'done', finishReason: 'error' });
      expect(upstream.calls).toHaveLength(2);

      const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
      expect(quota.json()).toMatchObject({ used: 0, remaining: 100 });
      const ledger = await repositories.quota.listLedger(session.user.id);
      expect(ledger.map((entry) => entry.reason)).toEqual(expect.arrayContaining(['estimate', 'failure']));
      expect(ledger.some((entry) => entry.reason === 'charge' || entry.reason === 'stop')).toBe(false);
    } finally {
      await app.close();
      await upstream.close();
    }
  });

  it('keeps partial content, charges 1 point and marks stopped when the client aborts mid-stream', async () => {
    const upstream = await startMockUpstream((_req, res) => {
      startSseHeaders(res);
      writeSse(res, { choices: [{ delta: { content: '部分内容' } }] });
      const interval = setInterval(() => {
        if (!res.writableEnded) res.write(': ping\n\n');
      }, 40);
      res.on('close', () => clearInterval(interval));
    });
    const repositories: Repositories = createInMemoryRepositories();
    const app = await buildApp({
      env: testEnv({
        YAI_MODEL_MODE: 'upstream',
        YAI_CLOUD_BASE_URL: upstream.baseUrl,
        YAI_CLOUD_API_KEY: 'upstream-secret-key-1234',
        YAI_CLOUD_MODEL_FAST: 'fast-real',
        YAI_CLOUD_MODEL_DEEP: 'deep-real',
        YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS: 500,
        YAI_UPSTREAM_RETRY_BASE_DELAY_MS: 5,
      }),
      logger: false,
      repositories,
    });
    try {
      await app.listen({ host: '127.0.0.1', port: 0 });
      const { port } = app.server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      const codeResponse = await fetch(`${base}/api/v1/auth/code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: 'phone', target: '13800000904' }),
      });
      const { devCode } = (await codeResponse.json()) as { devCode: string };
      const verified = await fetch(`${base}/api/v1/auth/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: 'phone', target: '13800000904', code: devCode }),
      });
      const session = (await verified.json()) as AuthSessionResponse;

      const controller = new AbortController();
      const chatResponse = await fetch(`${base}/api/v1/chat/stream`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bearer(session.token) },
        body: JSON.stringify({
          agentId: 'general',
          modelId: 'builtin-fast',
          messages: [{ role: 'user', content: '请给一个长回答' }],
        }),
        signal: controller.signal,
      });
      expect(chatResponse.status).toBe(200);
      const reader = chatResponse.body!.getReader();
      const decoder = new TextDecoder();
      let received = '';
      const startedAt = Date.now();
      while (!received.includes('"type":"delta"') && Date.now() - startedAt < 2_000) {
        const { done, value } = await reader.read();
        if (done) break;
        received += decoder.decode(value, { stream: true });
      }
      expect(received).toContain('部分内容');
      expect(received).toContain('message.started');

      controller.abort();
      await reader.cancel().catch(() => undefined);

      const assistant = await waitFor(async () => {
        const sessions = await repositories.sessions.listByUser(session.user.id);
        if (sessions.length === 0) return undefined;
        const messages = await repositories.messages.listBySession(sessions[0]!.id);
        const found = messages.find((message) => message.role === 'assistant');
        return found && found.finishReason ? found : undefined;
      });
      expect(assistant).toMatchObject({
        content: '部分内容',
        finishReason: 'stopped',
        modelSource: 'builtin',
        modelLabel: 'YAI 极速',
      });
      expect(assistant.usage).toMatchObject({ quotaCharged: 1, quotaRemaining: 99 });

      const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(session.token) });
      expect(quota.json()).toMatchObject({ used: 1, remaining: 99 });
    } finally {
      app.server.closeAllConnections?.();
      await app.close();
      await upstream.close();
    }
  });
});
