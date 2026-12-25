import { describe, expect, it } from 'vitest';
import type { FetchLike } from '@yai/shared';
import { UpstreamModelGateway, type UpstreamGatewayOptions } from '../src/modules/models/upstream-gateway';

const SECRET = 'upstream-secret-key-0001';

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function failingStreamResponse(
  chunksBeforeError: string[],
  init?: RequestInit,
): Response {
  const encoder = new TextEncoder();
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunksBeforeError.length) {
        controller.enqueue(encoder.encode(chunksBeforeError[index]!));
        index += 1;
        return;
      }
      controller.error(new TypeError('socket reset'));
    },
    start(controller) {
      const signal = init?.signal;
      if (!signal) return;
      const abort = () => {
        try {
          controller.error(new DOMException('Aborted', 'AbortError'));
        } catch {
          // 流已关闭
        }
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function stalledSseResponse(firstChunk: string, init?: RequestInit): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(firstChunk));
      const signal = init?.signal;
      if (!signal) return;
      const abort = () => {
        try {
          controller.error(new DOMException('Aborted', 'AbortError'));
        } catch {
          // 流已关闭
        }
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function createGateway(
  fetchImpl: FetchLike,
  overrides: Partial<UpstreamGatewayOptions> = {},
): UpstreamModelGateway {
  return new UpstreamModelGateway({
    baseUrl: 'https://cloud.example.com/v1/',
    apiKey: SECRET,
    modelFast: 'fast-upstream',
    modelDeep: 'deep-upstream',
    pointsPer1kFast: 0.5,
    pointsPer1kDeep: 2,
    fetchImpl,
    sleepImpl: async () => undefined,
    ...overrides,
  });
}

function streamInput(overrides: Partial<Parameters<UpstreamModelGateway['streamChat']>[0]> = {}) {
  return {
    modelId: 'builtin-deep' as const,
    messages: [{ role: 'user' as const, content: 'hi' }],
    signal: new AbortController().signal,
    onDelta: () => undefined,
    ...overrides,
  };
}

describe('UpstreamModelGateway protocol', () => {
  it('maps builtin tier to upstream model, sends OpenAI-compatible SSE request and converts tokens to quota', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"！"}}],"usage":{"prompt_tokens":800,"completion_tokens":200}}\n\n',
        'data: [DONE]\n\n',
      ]);
    };

    const gateway = createGateway(fetchImpl);
    const deltas: string[] = [];
    const output = await gateway.streamChat(streamInput({ onDelta: (text) => deltas.push(text) }));

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://cloud.example.com/v1/chat/completions');
    expect(calls[0]!.init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(calls[0]!.init?.headers).toMatchObject({
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    });
    expect(JSON.parse(String(calls[0]!.init?.body))).toMatchObject({
      model: 'deep-upstream',
      stream: true,
      stream_options: { include_usage: true },
      messages: [{ role: 'user', content: 'hi' }],
    });

    expect(deltas).toEqual(['你好', '！']);
    expect(output.text).toBe('你好！');
    expect(output.usage).toEqual({ inputTokens: 800, outputTokens: 200 });
    expect(output.quotaCharged).toBe(2);
  });

  it('supports array content parts, input/output token aliases and charges 1 point when usage is absent', async () => {
    const contentGateway = createGateway(async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":[{"type":"text","text":"A"},{"text":"B"}]}}]}\r\n\r\n',
        'data: {"choices":[{"delta":{"content":"C"}}],"usage":{"input_tokens":3000,"output_tokens":1000}}\r\n\r\n',
        'data: [DONE]\r\n\r\n',
      ]),
    );
    const deltas: string[] = [];
    const contentOutput = await contentGateway.streamChat(
      streamInput({ modelId: 'builtin-fast', onDelta: (text) => deltas.push(text) }),
    );
    expect(deltas).toEqual(['AB', 'C']);
    expect(contentOutput.text).toBe('ABC');
    expect(contentOutput.usage).toEqual({ inputTokens: 3000, outputTokens: 1000 });
    // 4000 tokens * 0.5 / 1000 = 2
    expect(contentOutput.quotaCharged).toBe(2);

    const noUsageGateway = createGateway(async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"无 usage"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    const noUsageOutput = await noUsageGateway.streamChat(streamInput());
    expect(noUsageOutput.text).toBe('无 usage');
    expect(noUsageOutput.usage).toEqual({});
    // 文档约定：上游无 usage 时按 1 点结算
    expect(noUsageOutput.quotaCharged).toBe(1);
  });

  it('retries 5xx with exponential backoff and never retries 4xx auth errors', async () => {
    const delays: number[] = [];
    let attempts = 0;
    const failingGateway = createGateway(
      async () => {
        attempts += 1;
        return new Response('upstream-secret leaked', { status: 500 });
      },
      {
        maxRetries: 2,
        retryBaseDelayMs: 100,
        retryMaxDelayMs: 1000,
        sleepImpl: async (ms) => {
          delays.push(ms);
        },
      },
    );

    const error = await failingGateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(attempts).toBe(3);
    expect(delays).toEqual([100, 200]);
    expect(error).toMatchObject({
      name: 'AppError',
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
      retryable: true,
    });
    expect(String((error as Error).message)).toContain('500');
    expect(String((error as Error).message)).not.toContain(SECRET);
    expect(String((error as Error).message)).not.toContain('leaked');

    let authAttempts = 0;
    const authGateway = createGateway(
      async () => {
        authAttempts += 1;
        return new Response(`invalid key ${SECRET}`, { status: 401 });
      },
      { maxRetries: 2 },
    );
    const authError = await authGateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(authAttempts).toBe(1);
    expect(authError).toMatchObject({
      name: 'AppError',
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
      retryable: false,
    });
    expect(String((authError as Error).message)).not.toContain(SECRET);
  });

  it('honors Retry-After on 429 and caps the delay', async () => {
    const delays: number[] = [];
    let attempts = 0;
    const gateway = createGateway(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response('rate limited', { status: 429, headers: { 'retry-after': '2' } });
        }
        return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n']);
      },
      {
        retryBaseDelayMs: 100,
        retryMaxDelayMs: 1500,
        sleepImpl: async (ms) => {
          delays.push(ms);
        },
      },
    );

    const output = await gateway.streamChat(streamInput());
    expect(attempts).toBe(2);
    expect(delays).toEqual([1500]);
    expect(output.text).toBe('ok');
  });

  it('retries network failures then maps to 502 after exhausting retries', async () => {
    let attempts = 0;
    const gateway = createGateway(
      async () => {
        attempts += 1;
        throw new TypeError('fetch failed');
      },
      { maxRetries: 1, retryBaseDelayMs: 0 },
    );
    const error = await gateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(attempts).toBe(2);
    expect(error).toMatchObject({ name: 'AppError', code: 'UPSTREAM_ERROR', statusCode: 502, retryable: true });
  });

  it('retries response timeouts before headers and maps final timeout to retryable 502', async () => {
    let attempts = 0;
    const fetchImpl: FetchLike = (_url, init) => {
      attempts += 1;
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        const rejectAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (signal?.aborted) rejectAbort();
        else signal?.addEventListener('abort', rejectAbort, { once: true });
      });
    };
    const gateway = createGateway(fetchImpl, {
      timeoutMs: 15,
      maxRetries: 1,
      retryBaseDelayMs: 0,
    });

    const error = await gateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(attempts).toBe(2);
    expect(error).toMatchObject({ name: 'AppError', code: 'UPSTREAM_ERROR', statusCode: 502, retryable: true });
    expect(String((error as Error).message)).toContain('超时');
  });

  it('retries a stream failure before any delta, but never after a delta has been emitted', async () => {
    let beforeAttempts = 0;
    const beforeGateway = createGateway(
      async () => {
        beforeAttempts += 1;
        if (beforeAttempts === 1) return failingStreamResponse([]);
        return sseResponse(['data: {"choices":[{"delta":{"content":"恢复"}}]}\n\n', 'data: [DONE]\n\n']);
      },
      { maxRetries: 2 },
    );
    const deltas: string[] = [];
    const output = await beforeGateway.streamChat(streamInput({ onDelta: (text) => deltas.push(text) }));
    expect(beforeAttempts).toBe(2);
    expect(deltas).toEqual(['恢复']);
    expect(output.text).toBe('恢复');

    let afterAttempts = 0;
    const afterGateway = createGateway(
      async () => {
        afterAttempts += 1;
        return failingStreamResponse(['data: {"choices":[{"delta":{"content":"已输出"}}]}\n\n']);
      },
      { maxRetries: 2 },
    );
    const afterDeltas: string[] = [];
    const afterError = await afterGateway
      .streamChat(streamInput({ onDelta: (text) => afterDeltas.push(text) }))
      .catch((caught: unknown) => caught);
    expect(afterAttempts).toBe(1);
    expect(afterDeltas).toEqual(['已输出']);
    expect(afterError).toMatchObject({
      name: 'AppError',
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
      retryable: true,
    });
  });

  it('aborts the stream on idle timeout without retrying after partial output', async () => {
    let attempts = 0;
    const gateway = createGateway(
      async (_url, init) => {
        attempts += 1;
        return stalledSseResponse('data: {"choices":[{"delta":{"content":"部分"}}]}\n\n', init);
      },
      { streamIdleTimeoutMs: 20, maxRetries: 2, retryBaseDelayMs: 0 },
    );
    const deltas: string[] = [];
    const error = await gateway
      .streamChat(streamInput({ onDelta: (text) => deltas.push(text) }))
      .catch((caught: unknown) => caught);
    expect(attempts).toBe(1);
    expect(deltas).toEqual(['部分']);
    expect(error).toMatchObject({ name: 'AppError', code: 'UPSTREAM_ERROR', statusCode: 502, retryable: true });
    expect(String((error as Error).message)).toContain('超时');
  });

  it('propagates external abort immediately without retrying', async () => {
    const controller = new AbortController();
    let attempts = 0;
    const fetchImpl: FetchLike = (_url, init) => {
      attempts += 1;
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        const rejectAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (signal?.aborted) rejectAbort();
        else signal?.addEventListener('abort', rejectAbort, { once: true });
      });
    };
    const gateway = createGateway(fetchImpl, { maxRetries: 3 });
    const pending = gateway.streamChat(streamInput({ signal: controller.signal }));
    setTimeout(() => controller.abort(), 5);

    const error = await pending.catch((caught: unknown) => caught);
    expect(attempts).toBe(1);
    expect(error).toMatchObject({ name: 'AbortError' });
  });

  it('carries token-settled quota on abort if usage was already received', async () => {
    const controller = new AbortController();
    const gateway = createGateway(
      async (_url, init) =>
        stalledSseResponse(
          'data: {"choices":[{"delta":{"content":"partial"}}],"usage":{"prompt_tokens":800,"completion_tokens":200}}\n\n',
          init,
        ),
      { maxRetries: 2 },
    );
    const error = await gateway
      .streamChat(
        streamInput({
          signal: controller.signal,
          onDelta: () => controller.abort(),
        }),
      )
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ name: 'AbortError', quotaCharged: 2 });
  });

  it('maps in-stream error chunks, non-SSE responses and malformed streams to 502 without leaking bodies', async () => {
    const errorChunkGateway = createGateway(async () =>
      sseResponse(['data: {"error":{"message":"upstream-secret failure detail"}}\n\n']),
    );
    const errorChunk = await errorChunkGateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(errorChunk).toMatchObject({ name: 'AppError', code: 'UPSTREAM_ERROR', statusCode: 502, retryable: false });
    expect(String((errorChunk as Error).message)).not.toContain('upstream-secret');

    let jsonAttempts = 0;
    const jsonGateway = createGateway(async () => {
      jsonAttempts += 1;
      return new Response(JSON.stringify({ error: 'upstream-secret' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const jsonError = await jsonGateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(jsonAttempts).toBe(1);
    expect(jsonError).toMatchObject({ name: 'AppError', code: 'UPSTREAM_ERROR', statusCode: 502, retryable: false });

    let malformedAttempts = 0;
    const malformedGateway = createGateway(async () => {
      malformedAttempts += 1;
      return sseResponse(['data: not-json\n\n']);
    });
    const malformedError = await malformedGateway.streamChat(streamInput()).catch((caught: unknown) => caught);
    expect(malformedAttempts).toBe(1);
    expect(malformedError).toMatchObject({
      name: 'AppError',
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
      retryable: false,
    });
  });

  it('validates upstream options at construction time', () => {
    const base = {
      apiKey: SECRET,
      modelFast: 'fast-upstream',
      modelDeep: 'deep-upstream',
      pointsPer1kFast: 0.5,
      pointsPer1kDeep: 2,
    };
    expect(() => new UpstreamModelGateway({ ...base, baseUrl: 'http://cloud.example.com/v1' })).toThrow(/https/);
    expect(() => new UpstreamModelGateway({ ...base, baseUrl: 'https://user:pass@cloud.example.com/v1' })).toThrow(
      /用户名或密码/,
    );
    expect(() => new UpstreamModelGateway({ ...base, baseUrl: 'not-a-url' })).toThrow(/URL/);
    expect(
      () => new UpstreamModelGateway({ ...base, baseUrl: 'http://127.0.0.1:1234/v1' }),
    ).not.toThrow();
    expect(() =>
      new UpstreamModelGateway({ ...base, baseUrl: 'https://cloud.example.com/v1', modelDeep: ' ' }),
    ).toThrow(/YAI_CLOUD_MODEL/);
  });
});
