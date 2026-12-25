import { describe, expect, it } from 'vitest';
import type {
  AuthSessionResponse,
  BuiltinChatRequest,
  ChatStreamEvent,
  FetchLike,
  UploadPresignResponse,
} from '@yai/shared';
import { ApiError } from '../src/api/errors';
import { ServerClient, type AuthStore } from '../src/api/serverClient';

class MemoryAuthStore implements AuthStore {
  session: AuthSessionResponse | null;
  writes: Array<AuthSessionResponse | null> = [];

  constructor(initial: AuthSessionResponse | null = null) {
    this.session = initial;
  }

  getSession(): AuthSessionResponse | null {
    return this.session;
  }

  setSession(session: AuthSessionResponse | null): void {
    this.session = session;
    this.writes.push(session);
  }
}

function makeSession(token = 'access-old-token', refreshToken = 'refresh-old-token'): AuthSessionResponse {
  return {
    token,
    tokenType: 'Bearer',
    expiresAt: '2026-12-25T12:00:00.000Z',
    refreshToken,
    refreshExpiresAt: '2027-01-24T10:00:00.000Z',
    user: { id: 'usr_1', plan: 'free', phone: '+8613800000000', email: null },
  };
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function sseResponse(frames: Array<ChatStreamEvent | string>): Response {
  const text = frames
    .map((frame) => (typeof frame === 'string' ? frame : `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`))
    .join('');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

interface RecordedRequest {
  url: string;
  init: RequestInit | undefined;
}

function fakeFetch(handler: (request: RecordedRequest) => Response | Promise<Response>) {
  const requests: RecordedRequest[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const request = { url: input, init };
    requests.push(request);
    return handler(request);
  };
  return { fetchImpl, requests };
}

function headerValue(init: RequestInit | undefined, name: string): string | undefined {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  return headers[name] ?? headers[name.toLowerCase()];
}

const base = 'http://192.168.1.5:8787';

describe('ServerClient auth', () => {
  it('requests verification code and stores session after verify', async () => {
    const auth = new MemoryAuthStore();
    const session = makeSession('access-new-token', 'refresh-new-token');
    const { fetchImpl, requests } = fakeFetch(({ url }) => {
      if (url.endsWith('/api/v1/auth/code')) {
        return jsonResponse(200, { ok: true, expiresInSeconds: 300, resendAfterSeconds: 60, devCode: '123456' });
      }
      if (url.endsWith('/api/v1/auth/verify')) return jsonResponse(200, session);
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'missing' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const code = await client.requestCode({ channel: 'phone', target: '+8613800000000' });
    expect(code.devCode).toBe('123456');
    expect(JSON.parse(String(requests[0]!.init?.body))).toEqual({ channel: 'phone', target: '+8613800000000' });

    const verified = await client.verify({ channel: 'phone', target: '+8613800000000', code: '123456' });
    expect(verified.token).toBe('access-new-token');
    expect(auth.session?.token).toBe('access-new-token');
    expect(auth.writes).toHaveLength(1);
  });

  it('validates auth input strictly before calling the server', async () => {
    const auth = new MemoryAuthStore();
    const { fetchImpl, requests } = fakeFetch(() => jsonResponse(200, {}));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(client.requestCode({ channel: 'email', target: 'not-an-email' })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INVALID_REQUEST',
    });
    await expect(
      client.verify({ channel: 'phone', target: '+8613800000000', code: '12' }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(0);
  });

  it('maps rate limit envelope with retry-after', async () => {
    const auth = new MemoryAuthStore();
    const { fetchImpl } = fakeFetch(() =>
      jsonResponse(
        429,
        { error: { code: 'RATE_LIMITED', message: '验证码发送过于频繁，请 45 秒后重试', details: { retryAfterSeconds: 45 } } },
        { 'retry-after': '45' },
      ),
    );
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const error = await client.requestCode({ channel: 'phone', target: '+8613800000000' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'RATE_LIMITED', status: 429, retryAfterSeconds: 45 });
  });

  it('attaches bearer token and refreshes once on 401 before retrying', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const rotated = makeSession('access-rotated-token', 'refresh-rotated-token');
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      if (url.endsWith('/api/v1/quota')) {
        if (headerValue(init, 'authorization') === 'Bearer access-old-token') {
          return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: '登录已过期' } });
        }
        return jsonResponse(200, {
          userId: 'usr_1',
          plan: 'free',
          total: 100,
          used: 10,
          remaining: 90,
          state: 'ok',
          periodStart: '2026-12-01T00:00:00.000Z',
          periodEnd: '2027-01-01T00:00:00.000Z',
        });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: 'refresh-old-token' });
        return jsonResponse(200, rotated);
      }
      return jsonResponse(404, {});
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const quota = await client.getQuota();
    expect(quota.remaining).toBe(90);
    expect(requests.map((r) => r.url.replace(base, ''))).toEqual([
      '/api/v1/quota',
      '/api/v1/auth/refresh',
      '/api/v1/quota',
    ]);
    expect(auth.session?.token).toBe('access-rotated-token');
    expect(headerValue(requests[2]!.init, 'authorization')).toBe('Bearer access-rotated-token');
  });

  it('clears session and notifies when refresh fails', async () => {
    const auth = new MemoryAuthStore(makeSession());
    let cleared = 0;
    const { fetchImpl } = fakeFetch(({ url }) => {
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: '登录已过期，请重新登录' } });
      }
      return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: '登录已过期' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth, onAuthCleared: () => (cleared += 1) });
    await expect(client.getQuota()).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
    expect(auth.session).toBeNull();
    expect(cleared).toBe(1);
  });

  it('requires login before authorized requests', async () => {
    const auth = new MemoryAuthStore(null);
    const { fetchImpl, requests } = fakeFetch(() => jsonResponse(200, {}));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(client.getQuota()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(requests).toHaveLength(0);
  });

  it('logs out on server and clears local session even if server fails', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl, requests } = fakeFetch(() => jsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'boom' } }));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await client.logout();
    expect(requests[0]!.url).toBe(`${base}/api/v1/auth/logout`);
    expect(requests[0]!.init?.method).toBe('POST');
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');
    expect(auth.session).toBeNull();
  });

  it('clears session on logout with an expired token without opening the login-expired flow', async () => {
    const auth = new MemoryAuthStore(makeSession());
    let cleared = 0;
    const { fetchImpl, requests } = fakeFetch(() => jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: '登录已过期' } }));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth, onAuthCleared: () => (cleared += 1) });
    await client.logout();
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(`${base}/api/v1/auth/logout`);
    expect(auth.session).toBeNull();
    expect(cleared).toBe(0);
  });
});

describe('ServerClient chat streaming', () => {
  const request: BuiltinChatRequest = {
    sessionId: 'srv-session-1',
    agentId: 'general',
    modelId: 'builtin-fast',
    messages: [{ role: 'user', content: '你好' }],
  };

  it('streams ordered SSE events and validates the shared contract', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const frames: ChatStreamEvent[] = [
      {
        type: 'message.started',
        messageId: 'msg-1',
        sessionId: 'srv-session-1',
        agentId: 'general',
        modelId: 'builtin-fast',
        createdAt: '2026-12-25T10:00:00.000Z',
      },
      { type: 'delta', text: '你好' },
      { type: 'usage', usage: { modelId: 'builtin-fast', modelName: 'YAI 极速', source: 'builtin', quotaCharged: 1, quotaRemaining: 99 } },
      { type: 'done', messageId: 'msg-1', finishReason: 'stop' },
    ];
    const { fetchImpl, requests } = fakeFetch(() => sseResponse(frames));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const received: ChatStreamEvent[] = [];
    const result = await client.streamChat(request, { onEvent: (event) => received.push(event) });
    expect(result.aborted).toBe(false);
    expect(received).toEqual(frames);
    const body = JSON.parse(String(requests[0]!.init?.body));
    expect(body).toEqual(request);
    expect(body).not.toHaveProperty('apiKey');
    expect(headerValue(requests[0]!.init, 'accept')).toBe('text/event-stream');
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');
  });

  it('throws ApiError for pre-stream 402 quota confirm / exhausted envelopes', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl } = fakeFetch(() =>
      jsonResponse(402, {
        error: {
          code: 'QUOTA_CONFIRM_REQUIRED',
          message: '本次任务预计消耗 6–12 额度，当前剩余 8，请确认后继续',
          actions: ['confirm_estimate', 'use_own_model', 'upgrade_pro'],
          details: { plan: 'free', remaining: 8, estimate: { min: 6, max: 12 } },
        },
      }),
    );
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const error = await client.streamChat(request, { onEvent: () => undefined }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: 'QUOTA_CONFIRM_REQUIRED',
      status: 402,
      actions: ['confirm_estimate', 'use_own_model', 'upgrade_pro'],
      details: { plan: 'free', remaining: 8, estimate: { min: 6, max: 12 } },
    });
  });

  it('returns aborted when the caller stops the request', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const controller = new AbortController();
    const fetchImpl: FetchLike = (_input, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    };
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const promise = client.streamChat(request, { onEvent: () => undefined, signal: controller.signal });
    controller.abort();
    await expect(promise).resolves.toEqual({ aborted: true });
  });

  it('refreshes session on 401 before streaming', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const rotated = makeSession('access-rotated', 'refresh-rotated');
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      if (url.endsWith('/api/v1/auth/refresh')) return jsonResponse(200, rotated);
      if (headerValue(init, 'authorization') === 'Bearer access-old-token') {
        return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: '过期' } });
      }
      return sseResponse([{ type: 'done', messageId: 'm1', finishReason: 'stop' }]);
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const events: ChatStreamEvent[] = [];
    const result = await client.streamChat(request, { onEvent: (event) => events.push(event) });
    expect(result.aborted).toBe(false);
    expect(events).toHaveLength(1);
    expect(requests).toHaveLength(3);
    expect(auth.session?.token).toBe('access-rotated');
  });

  it('rejects malformed stream frames', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl } = fakeFetch(() => sseResponse(['event: delta\ndata: not-json\n\n']));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(client.streamChat(request, { onEvent: () => undefined })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });
  });
});

describe('ServerClient uploads / documents / artifacts', () => {
  it('presigns strictly, uploads bytes without bearer token, and completes indexing', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const presign: UploadPresignResponse = {
      attachment: {
        id: 'att-1',
        name: 'notes.txt',
        mime: 'text/plain',
        sizeBytes: 5,
        status: 'indexing',
        sessionId: null,
        pageCount: null,
        chunkCount: null,
        error: null,
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:00.000Z',
      },
      upload: {
        url: 'http://localhost:8787/api/v1/uploads/att-1/content?expires=1&signature=sig',
        method: 'PUT',
        headers: { 'content-type': 'text/plain' },
        expiresAt: '2026-12-25T10:10:00.000Z',
      },
    };
    const { fetchImpl, requests } = fakeFetch(({ url }) => {
      if (url.endsWith('/api/v1/uploads/presign')) return jsonResponse(200, presign);
      if (url.includes('/api/v1/uploads/att-1/content')) return jsonResponse(200, { ok: true, attachmentId: 'att-1', sizeBytes: 5 });
      if (url.endsWith('/api/v1/uploads/att-1/complete')) {
        return jsonResponse(200, { document: { ...presign.attachment, status: 'ready', chunkCount: 1 } });
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'missing' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const presigned = await client.presignUpload({ name: 'notes.txt', mime: 'text/plain', sizeBytes: 5 });
    expect(presigned.attachment.id).toBe('att-1');
    expect(JSON.parse(String(requests[0]!.init?.body))).toEqual({ name: 'notes.txt', mime: 'text/plain', sizeBytes: 5 });
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');

    const bytes = new Uint8Array([104, 101, 108, 108, 111]);
    await client.uploadContent(presigned, bytes);
    const uploadRequest = requests[1]!;
    // localhost 预签名地址改写为当前 API host，且不携带登录令牌
    expect(uploadRequest.url).toBe('http://192.168.1.5:8787/api/v1/uploads/att-1/content?expires=1&signature=sig');
    expect(uploadRequest.init?.method).toBe('PUT');
    expect(headerValue(uploadRequest.init, 'authorization')).toBeUndefined();
    expect(headerValue(uploadRequest.init, 'content-type')).toBe('text/plain');
    expect(uploadRequest.init?.body).toBe(bytes);
    expect(uploadRequest.init?.redirect).toBe('error');

    const completed = await client.completeUpload('att-1');
    expect(completed.document.status).toBe('ready');
    expect(requests[2]!.init?.method).toBe('POST');
    expect(headerValue(requests[2]!.init, 'authorization')).toBe('Bearer access-old-token');
  });

  it('rejects presign payload with extra fields such as apiKey', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl, requests } = fakeFetch(() => jsonResponse(200, {}));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(
      client.presignUpload({ name: 'a.txt', mime: 'text/plain', sizeBytes: 1, apiKey: 'sk-should-not-send' } as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(0);
  });

  it('lists / gets documents with bearer auth', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl, requests } = fakeFetch(({ url }) => {
      if (url.includes('/api/v1/documents?')) return jsonResponse(200, { documents: [] });
      if (url.endsWith('/api/v1/documents/att-1')) {
        return jsonResponse(200, {
          document: {
            id: 'att-1',
            name: 'a.pdf',
            mime: 'application/pdf',
            sizeBytes: 10,
            status: 'ready',
            sessionId: null,
            pageCount: 2,
            chunkCount: 3,
            error: null,
            createdAt: '2026-12-25T10:00:00.000Z',
            updatedAt: '2026-12-25T10:00:00.000Z',
          },
          chunks: [{ id: 'chunk-1', page: 1, paragraph: null, content: '原文' }],
        });
      }
      return jsonResponse(404, {});
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(client.listDocuments('session 1')).resolves.toEqual({ documents: [] });
    expect(requests[0]!.url).toBe(`${base}/api/v1/documents?sessionId=session%201`);
    const detail = await client.getDocument('att-1');
    expect(detail.chunks[0]!.content).toBe('原文');
    expect(headerValue(requests[1]!.init, 'authorization')).toBe('Bearer access-old-token');
  });

  it('exports artifacts and parses UTF-8 file names', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const bytes = new Uint8Array([37, 80, 68, 70, 45]);
    const { fetchImpl, requests } = fakeFetch(({ url }) => {
      if (url.includes('/api/v1/artifacts/art-1/export?format=pdf')) {
        return new Response(bytes, {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': `attachment; filename="__.pdf"; filename*=UTF-8''%E6%8A%A5%E5%91%8A.pdf`,
          },
        });
      }
      return jsonResponse(404, { error: { code: 'ARTIFACT_NOT_FOUND', message: '产物不存在' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const result = await client.exportArtifact('art-1', 'pdf');
    expect(result.fileName).toBe('报告.pdf');
    expect(result.contentType).toBe('application/pdf');
    expect(Array.from(result.bytes)).toEqual([37, 80, 68, 70, 45]);
    expect(requests[0]!.init?.method).toBe('POST');
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');

    await expect(client.exportArtifact('missing', 'md')).rejects.toMatchObject({ code: 'ARTIFACT_NOT_FOUND' });
  });
});

describe('ServerClient guest trial & IAP', () => {
  const guestSession = {
    guestToken: 'gst_guest-token',
    tokenType: 'Guest' as const,
    expiresAt: '2026-12-26T10:00:00.000Z',
    remainingChats: 1,
  };
  const chatRequest: BuiltinChatRequest = {
    sessionId: 'guest-session-1',
    agentId: 'general',
    modelId: 'builtin-fast',
    messages: [{ role: 'user', content: '游客体验' }],
  };
  const quota = {
    userId: 'usr_1',
    plan: 'pro' as const,
    total: 1200,
    used: 0,
    remaining: 1200,
    state: 'ok' as const,
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2027-01-01T00:00:00.000Z',
  };
  const entitlement = {
    plan: 'pro' as const,
    active: true,
    provider: 'apple' as const,
    originalTransactionId: 'orig-1',
    status: 'active' as const,
    expiresAt: '2027-01-24T10:00:00.000Z',
  };
  const subscription = {
    provider: 'apple' as const,
    originalTransactionId: 'orig-1',
    plan: 'pro' as const,
    status: 'active' as const,
    expiresAt: '2027-01-24T10:00:00.000Z',
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  };

  it('requests a guest session without login and streams one guest chat with the guest token', async () => {
    const auth = new MemoryAuthStore(null);
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      if (url.endsWith('/api/v1/auth/guest')) {
        expect(headerValue(init, 'authorization')).toBeUndefined();
        return jsonResponse(200, guestSession);
      }
      if (url.endsWith('/api/v1/chat/stream')) {
        expect(headerValue(init, 'authorization')).toBe('Bearer gst_guest-token');
        return sseResponse([
          {
            type: 'message.started',
            messageId: 'm1',
            sessionId: 'guest-session-1',
            agentId: 'general',
            modelId: 'builtin-fast',
            createdAt: '2026-12-25T10:00:00.000Z',
          },
          { type: 'delta', text: '你好' },
          {
            type: 'usage',
            usage: { modelId: 'builtin-fast', modelName: 'YAI 极速', source: 'builtin', quotaCharged: 0 },
          },
          { type: 'done', messageId: 'm1', finishReason: 'stop' },
        ]);
      }
      return jsonResponse(404, {});
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const issued = await client.requestGuestSession();
    expect(issued).toEqual(guestSession);
    const events: ChatStreamEvent[] = [];
    const result = await client.streamGuestChat(chatRequest, issued.guestToken, {
      onEvent: (event) => events.push(event),
    });
    expect(result.aborted).toBe(false);
    expect(events.map((event) => event.type)).toEqual(['message.started', 'delta', 'usage', 'done']);
    expect(requests.map((item) => item.url.replace(base, ''))).toEqual([
      '/api/v1/auth/guest',
      '/api/v1/chat/stream',
    ]);
    // 游客请求不写登录会话
    expect(auth.session).toBeNull();
    expect(auth.writes).toHaveLength(0);
  });

  it('preserves GUEST_CHAT_EXHAUSTED error code on 401 guest chat', async () => {
    const auth = new MemoryAuthStore(null);
    const { fetchImpl } = fakeFetch(() =>
      jsonResponse(401, {
        error: {
          code: 'GUEST_CHAT_EXHAUSTED',
          message: '游客体验已用完，登录后继续使用内置模型',
          details: { remainingChats: 0 },
        },
      }),
    );
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(
      client.streamGuestChat(chatRequest, 'gst_guest-token', { onEvent: () => undefined }),
    ).rejects.toMatchObject({ code: 'GUEST_CHAT_EXHAUSTED', status: 401 });
  });

  it('verifies receipts, restores purchases and reads subscription / ledger with bearer auth', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      if (url.endsWith('/api/v1/subscriptions/verify')) {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ provider: 'apple', receipt: 'mock_iap%7B%7D', productId: 'yai.pro.monthly' });
        return jsonResponse(200, { ok: true, subscription, entitlement, quota });
      }
      if (url.endsWith('/api/v1/subscriptions/restore')) {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ provider: 'google', purchaseTokens: ['token-1'] });
        return jsonResponse(200, {
          ok: true,
          restored: 1,
          subscriptions: [subscription],
          entitlement,
          quota,
        });
      }
      if (url.endsWith('/api/v1/subscriptions')) {
        return jsonResponse(200, { ok: true, entitlement, subscriptions: [subscription], quota });
      }
      if (url.includes('/api/v1/quota/ledger')) {
        return jsonResponse(200, {
          entries: [
            {
              id: 'l1',
              delta: 0,
              reason: 'adjust',
              refId: null,
              meta: { plan: 'pro', total: 1200 },
              periodStart: '2026-12-01T00:00:00.000Z',
              createdAt: '2026-12-25T10:00:00.000Z',
            },
          ],
        });
      }
      return jsonResponse(404, {});
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const verified = await client.verifySubscription({
      provider: 'apple',
      receipt: 'mock_iap%7B%7D',
      productId: 'yai.pro.monthly',
    });
    expect(verified).toMatchObject({ ok: true, entitlement: { plan: 'pro', active: true }, quota: { total: 1200 } });
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');

    const restored = await client.restoreSubscription({ provider: 'google', purchaseTokens: ['token-1'] });
    expect(restored).toMatchObject({ ok: true, restored: 1, entitlement: { active: true } });

    const status = await client.getSubscription();
    expect(status.entitlement.originalTransactionId).toBe('orig-1');

    const ledger = await client.getQuotaLedger(20);
    expect(ledger.entries[0]).toMatchObject({ reason: 'adjust' });
    expect(requests[3]!.url).toBe(`${base}/api/v1/quota/ledger?limit=20`);

    // strict 校验：额外字段（如 apiKey）在客户端即被拦截
    await expect(
      client.verifySubscription({
        provider: 'apple',
        receipt: 'r',
        apiKey: 'sk-should-not-be-sent',
      } as unknown as Parameters<ServerClient['verifySubscription']>[0]),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(4);
  });

  it('maps subscription errors (invalid receipt / conflict / provider unavailable) to ApiError', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const errors = [
      { status: 400, body: { error: { code: 'SUBSCRIPTION_RECEIPT_INVALID', message: '收据无效', details: { provider: 'apple', reason: 'malformed' } } } },
      { status: 409, body: { error: { code: 'SUBSCRIPTION_OWNERSHIP_CONFLICT', message: '已绑定其他账号' } } },
      { status: 502, body: { error: { code: 'SUBSCRIPTION_PROVIDER_UNAVAILABLE', message: '商店不可用', actions: ['retry'] } } },
    ];
    let index = 0;
    const { fetchImpl } = fakeFetch(() => jsonResponse(errors[index]!.status, errors[index]!.body));
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    await expect(client.verifySubscription({ provider: 'apple', receipt: 'bad' })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_RECEIPT_INVALID',
      status: 400,
      details: { provider: 'apple', reason: 'malformed' },
    });
    index = 1;
    await expect(client.restoreSubscription({ provider: 'apple', receipt: 'dup' })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_OWNERSHIP_CONFLICT',
      status: 409,
    });
    index = 2;
    await expect(client.verifySubscription({ provider: 'apple', receipt: 'slow' })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_PROVIDER_UNAVAILABLE',
      status: 502,
      actions: ['retry'],
      retryable: true,
    });
  });
});

describe('ServerClient cross-device sessions / ledger / shares', () => {
  const summary = {
    id: 'srv-1',
    agentId: 'general' as const,
    title: '云端会话',
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:05.000Z',
  };
  const message = {
    id: 'm1',
    sessionId: 'srv-1',
    role: 'user' as const,
    content: '你好',
    modelSource: null,
    modelLabel: null,
    steps: null,
    sources: null,
    artifactId: null,
    usage: null,
    finishReason: null,
    createdAt: '2026-12-25T10:00:00.000Z',
  };

  it('lists sessions, pulls messages and mutates sessions with strict query validation', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      const method = init?.method ?? 'GET';
      if (url === `${base}/api/v1/sessions?agentId=general&limit=10` && method === 'GET') {
        return jsonResponse(200, { sessions: [summary] });
      }
      if (url === `${base}/api/v1/sessions/srv-1/messages?limit=200` && method === 'GET') {
        return jsonResponse(200, { session: summary, messages: [message] });
      }
      if (url === `${base}/api/v1/sessions` && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({ id: 'srv-new-1', agentId: 'general', title: '标题' });
        return jsonResponse(201, { session: { ...summary, id: 'srv-new-1', title: '标题' } });
      }
      if (url === `${base}/api/v1/sessions/srv-1` && method === 'PATCH') {
        expect(JSON.parse(String(init?.body))).toEqual({ title: '新标题' });
        return jsonResponse(200, { session: { ...summary, title: '新标题' } });
      }
      if (url === `${base}/api/v1/sessions/srv-1` && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'missing' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const listed = await client.listSessions({ agentId: 'general', limit: 10 });
    expect(listed.sessions[0]).toMatchObject({ id: 'srv-1', agentId: 'general', title: '云端会话' });
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');

    const detail = await client.getSessionMessages('srv-1', { limit: 200 });
    expect(detail.session.id).toBe('srv-1');
    expect(detail.messages[0]).toMatchObject({ id: 'm1', role: 'user', content: '你好' });

    const created = await client.createSession({ id: 'srv-new-1', agentId: 'general', title: '标题' });
    expect(created.session.id).toBe('srv-new-1');
    const updated = await client.updateSession('srv-1', { title: '新标题' });
    expect(updated.session.title).toBe('新标题');
    await expect(client.deleteSession('srv-1')).resolves.toBeUndefined();
    expect(requests.map((item) => item.url.replace(base, ''))).toEqual([
      '/api/v1/sessions?agentId=general&limit=10',
      '/api/v1/sessions/srv-1/messages?limit=200',
      '/api/v1/sessions',
      '/api/v1/sessions/srv-1',
      '/api/v1/sessions/srv-1',
    ]);

    // strict 契约校验：未知 query / 非法 limit / 额外字段在客户端即被拦截
    await expect(client.listSessions({ agentId: 'general', apiKey: 'x' } as never)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(client.listSessions({ limit: 0 })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(client.getSessionMessages('srv-1', { limit: 201 })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(client.createSession({ agentId: 'general', apiKey: 'x' } as never)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      client.updateSession('srv-1', { title: 'ok', extra: true } as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(client.getQuotaLedger(0)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(client.getQuotaLedger(101)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(5);
  });

  it('passes cursor pagination params for sessions, messages and quota ledger and returns nextCursor', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const ledgerEntry = {
      id: 'l1',
      delta: 2,
      reason: 'charge' as const,
      refId: 'm1',
      meta: { modelId: 'builtin-fast' },
      periodStart: '2026-12-01T00:00:00.000Z',
      createdAt: '2026-12-25T10:00:00.000Z',
    };
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      const method = init?.method ?? 'GET';
      if (url === `${base}/api/v1/sessions?limit=100&cursor=cur-s1` && method === 'GET') {
        return jsonResponse(200, { sessions: [summary], nextCursor: 'cur-s2' });
      }
      if (url === `${base}/api/v1/sessions/srv-1/messages?limit=200&cursor=cur-m1` && method === 'GET') {
        return jsonResponse(200, { session: summary, messages: [message], nextCursor: 'cur-m2' });
      }
      if (url === `${base}/api/v1/quota/ledger?limit=20&cursor=cur-l1` && method === 'GET') {
        return jsonResponse(200, { entries: [ledgerEntry], nextCursor: 'cur-l2' });
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'missing' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const listed = await client.listSessions({ limit: 100, cursor: 'cur-s1' });
    expect(listed.nextCursor).toBe('cur-s2');
    const detail = await client.getSessionMessages('srv-1', { limit: 200, cursor: 'cur-m1' });
    expect(detail.nextCursor).toBe('cur-m2');
    const ledger = await client.getQuotaLedger({ limit: 20, cursor: 'cur-l1' });
    expect(ledger.nextCursor).toBe('cur-l2');
    expect(requests.map((item) => item.url.replace(base, ''))).toEqual([
      '/api/v1/sessions?limit=100&cursor=cur-s1',
      '/api/v1/sessions/srv-1/messages?limit=200&cursor=cur-m1',
      '/api/v1/quota/ledger?limit=20&cursor=cur-l1',
    ]);

    // 游标严格校验：空游标 / 额外字段在客户端即被拦截且不发请求
    await expect(client.listSessions({ cursor: '' })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(
      client.getQuotaLedger({ limit: 20, apiKey: 'sk-should-not-send' } as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(3);
  });

  it('lists, creates and revokes shares with strict whitelist payloads and maps auth/ownership errors', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const shares = {
      shares: [
        {
          token: 'tok-1',
          url: 'https://share.example/s/tok-1',
          title: '对话分享',
          status: 'active',
          createdAt: '2026-12-25T10:00:00.000Z',
          revokedAt: null,
          expiresAt: null,
        },
      ],
    };
    let revokeAttempts = 0;
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      const method = init?.method ?? 'GET';
      if (url === `${base}/api/v1/shares` && method === 'GET') return jsonResponse(200, shares);
      if (url === `${base}/api/v1/shares` && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({
          title: '对话分享',
          messages: [{ role: 'user', text: '你好' }],
        });
        return jsonResponse(201, {
          token: 'tok-new',
          url: 'https://share.example/s/tok-new',
          createdAt: '2026-12-25T10:10:00.000Z',
        });
      }
      if (url === `${base}/api/v1/shares/tok-1` && method === 'DELETE') {
        revokeAttempts += 1;
        if (revokeAttempts === 1) {
          return jsonResponse(403, { error: { code: 'FORBIDDEN', message: '无权撤销该分享' } });
        }
        return new Response(null, { status: 204 });
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'missing' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const listed = await client.listShares();
    expect(listed.shares[0]).toMatchObject({ token: 'tok-1', status: 'active' });
    const created = await client.createShare({ title: '对话分享', messages: [{ role: 'user', text: '你好' }] });
    expect(created).toMatchObject({ token: 'tok-new', url: 'https://share.example/s/tok-new' });

    await expect(client.revokeShare('tok-1')).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    await expect(client.revokeShare('tok-1')).resolves.toBeUndefined();
    expect(requests.map((item) => item.url.replace(base, ''))).toEqual([
      '/api/v1/shares',
      '/api/v1/shares',
      '/api/v1/shares/tok-1',
      '/api/v1/shares/tok-1',
    ]);

    // strict 白名单：空消息、额外 apiKey 字段、空 token 均被拦截且不发请求
    await expect(client.createShare({ title: '空', messages: [] })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(
      client.createShare({
        title: '含密钥',
        messages: [{ role: 'user', text: 'hi' }],
        apiKey: 'sk-should-not-be-sent',
      } as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(client.revokeShare('   ')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(4);
  });
});

describe('ServerClient v1.1 personalization', () => {
  it('GET /api/v1/config 公开读取（不带登录态），解析 flags / limits / promptVersion', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const { fetchImpl, requests } = fakeFetch(({ url }) => {
      if (url === `${base}/api/v1/config`) {
        return jsonResponse(200, {
          flags: { memory: false, customAgents: true },
          limits: { quickCommands: 20, memories: 100, customAgents: 10 },
          promptVersion: '2026.12-v1.1.0',
        });
      }
      return jsonResponse(404, {});
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });
    const config = await client.getConfig();
    expect(config.flags).toEqual({ memory: false, customAgents: true });
    expect(config.limits.quickCommands).toBe(20);
    expect(config.promptVersion).toBe('2026.12-v1.1.0');
    expect(headerValue(requests[0]!.init, 'authorization')).toBeUndefined();
  });

  it('人设读取 / 保存携带 baseVersion，strict 校验并映射 409 CONFLICT 当前值', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const cloudPersona = {
      role: '云端角色',
      style: 'professional',
      instructions: '云端指令',
      version: 3,
      updatedAt: '2026-12-25T10:00:00.000Z',
    };
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      const method = init?.method ?? 'GET';
      if (url === `${base}/api/v1/personalization/persona` && method === 'GET') {
        return jsonResponse(200, {
          persona: { role: '', style: 'default', instructions: '', version: 1, updatedAt: '2026-12-25T09:00:00.000Z' },
        });
      }
      if (url === `${base}/api/v1/personalization/persona` && method === 'PUT') {
        return jsonResponse(409, {
          error: { code: 'CONFLICT', message: '人设已被其他设备更新', details: { current: cloudPersona } },
        });
      }
      return jsonResponse(404, {});
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const initial = await client.getPersona();
    expect(initial.persona).toMatchObject({ role: '', style: 'default', version: 1 });
    expect(headerValue(requests[0]!.init, 'authorization')).toBe('Bearer access-old-token');

    const conflict = await client
      .updatePersona({ role: '新角色', style: 'concise', instructions: '先给结论', baseVersion: 1 })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(ApiError);
    expect(conflict).toMatchObject({ code: 'CONFLICT', status: 409 });
    expect((conflict as ApiError).details).toEqual({ current: cloudPersona });
    expect(JSON.parse(String(requests[1]!.init?.body))).toEqual({
      role: '新角色',
      style: 'concise',
      instructions: '先给结论',
      baseVersion: 1,
    });

    // strict 校验：超长 / 未知字段 / 非法风格在客户端拦截，不发请求
    await expect(
      client.updatePersona({ role: '角'.repeat(41), style: 'default', instructions: '' }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(
      client.updatePersona({ role: '角色', style: 'default', instructions: '', apiKey: 'sk-x' } as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(2);
  });

  it('快捷指令列表 / 新建 / 编辑 / 删除，携带 baseVersion 并映射 422 LIMIT_EXCEEDED', async () => {
    const auth = new MemoryAuthStore(makeSession());
    const item = {
      id: 'qc-1',
      title: '总结成 3 条',
      content: '把上面的内容总结成 3 条要点。',
      scope: 'all',
      source: 'preset',
      sortOrder: 1,
      version: 1,
      updatedAt: '2026-12-25T10:00:00.000Z',
    };
    const { fetchImpl, requests } = fakeFetch(({ url, init }) => {
      const method = init?.method ?? 'GET';
      if (url === `${base}/api/v1/personalization/quick-commands` && method === 'GET') {
        return jsonResponse(200, { items: [item], limit: 20 });
      }
      if (url === `${base}/api/v1/personalization/quick-commands` && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { title: string; scope: string; content: string };
        if (body.title === '超限') {
          return jsonResponse(422, { error: { code: 'LIMIT_EXCEEDED', message: '快捷指令最多 20 条' } });
        }
        return jsonResponse(201, {
          item: { ...item, id: 'qc-2', title: body.title, content: body.content, scope: body.scope, source: 'user', version: 1 },
        });
      }
      if (url === `${base}/api/v1/personalization/quick-commands/qc-1` && method === 'PATCH') {
        return jsonResponse(200, { item: { ...item, title: '改过的标题', version: 2 } });
      }
      if (url === `${base}/api/v1/personalization/quick-commands/qc-1` && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'missing' } });
    });
    const client = new ServerClient({ baseUrl: base, fetchImpl, auth });

    const listed = await client.listQuickCommands();
    expect(listed.items).toHaveLength(1);
    expect(listed.limit).toBe(20);

    const created = await client.createQuickCommand({ title: '新模板', content: '内容', scope: 'research' });
    expect(created.item).toMatchObject({ id: 'qc-2', title: '新模板', scope: 'research' });

    const updated = await client.updateQuickCommand('qc-1', {
      title: '改过的标题',
      content: '内容',
      scope: 'all',
      baseVersion: 1,
    });
    expect(updated.item).toMatchObject({ title: '改过的标题', version: 2 });
    expect(JSON.parse(String(requests[2]!.init?.body))).toEqual({
      title: '改过的标题',
      content: '内容',
      scope: 'all',
      baseVersion: 1,
    });

    await expect(client.deleteQuickCommand('qc-1')).resolves.toBeUndefined();

    const limitError = await client
      .createQuickCommand({ title: '超限', content: '内容', scope: 'all' })
      .catch((error: unknown) => error);
    expect(limitError).toMatchObject({ code: 'LIMIT_EXCEEDED', status: 422 });

    // strict 校验：空标题 / 空内容 / 额外字段 / 空 id 均不发请求
    const beforeInvalid = requests.length;
    await expect(client.createQuickCommand({ title: '', content: '内容', scope: 'all' })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(client.createQuickCommand({ title: '标题', content: '', scope: 'all' })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      client.createQuickCommand({ title: '标题', content: '内容', scope: 'all', apiKey: 'sk-x' } as never),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(client.deleteQuickCommand('   ')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(requests).toHaveLength(beforeInvalid);
  });
});
