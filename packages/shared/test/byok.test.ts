import { describe, expect, it } from 'vitest';
import {
  ByokError,
  consumeSseStream,
  streamByokChat,
  testByokConnection,
  validateModelConfig,
  type FetchLike,
} from '../src';

const SECRET = 'sk-test-secret-12345678';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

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

const openaiConfig = {
  providerId: 'openai' as const,
  name: '我的 OpenAI',
  baseUrl: 'https://api.openai.com/v1/',
  apiKey: SECRET,
  model: 'gpt-5-mini',
};

describe('validateModelConfig', () => {
  it('rejects non-http base url, missing cloud key and empty model', () => {
    const errors = validateModelConfig({
      providerId: 'openai',
      name: '',
      baseUrl: 'api.openai.com/v1',
      apiKey: '',
      model: '',
    });
    expect(errors.map((error) => error.field).sort()).toEqual(['apiKey', 'baseUrl', 'model', 'name']);
  });

  it('rejects http for non-local endpoints but allows localhost for Ollama', () => {
    const remote = validateModelConfig({
      providerId: 'custom',
      name: '远程兼容端点',
      baseUrl: 'http://api.example.com/v1',
      apiKey: SECRET,
      model: 'my-model',
    });
    expect(remote.some((error) => error.field === 'baseUrl' && error.code === 'HTTPS_REQUIRED')).toBe(true);

    const ollama = validateModelConfig({
      providerId: 'ollama',
      name: '本地 Ollama',
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'qwen3:8b',
    });
    expect(ollama).toEqual([]);
  });

  it('rejects a too-short key', () => {
    const errors = validateModelConfig({ ...openaiConfig, apiKey: 'sk-1' });
    expect(errors).toEqual([
      expect.objectContaining({ field: 'apiKey', code: 'TOO_SHORT' }),
    ]);
  });
});

describe('testByokConnection', () => {
  it('sends the key only to the provider and verifies model availability', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ data: [{ id: 'gpt-5-mini' }, { id: 'gpt-5' }] });
    };

    const result = await testByokConnection(openaiConfig, { fetchImpl });

    expect(result.ok).toBe(true);
    expect(result.modelAvailable).toBe(true);
    expect(result.message).not.toContain(SECRET);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.openai.com/v1/models');
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${SECRET}`);
  });

  it('uses Anthropic native headers and endpoint', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ data: [{ id: 'claude-sonnet-4-5-20250929' }] });
    };

    const result = await testByokConnection(
      {
        providerId: 'anthropic',
        name: '我的 Claude',
        baseUrl: 'https://api.anthropic.com/v1',
        apiKey: SECRET,
        model: 'claude-sonnet-4-5',
      },
      { fetchImpl },
    );

    expect(result.ok).toBe(true);
    expect(result.modelAvailable).toBe(true);
    expect(calls[0]?.url).toBe('https://api.anthropic.com/v1/models');
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe(SECRET);
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(headers.Authorization).toBeUndefined();
  });

  it('reports MODEL_NOT_FOUND when the model is missing from the list', async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ data: [{ id: 'other-model' }] });
    const result = await testByokConnection(openaiConfig, { fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('MODEL_NOT_FOUND');
  });

  it('falls back to a minimal chat request when /models is not implemented', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/models')) return new Response('not found', { status: 404 });
      return jsonResponse({ id: 'cmpl-1', choices: [{ message: { content: 'pong' } }] });
    };

    const result = await testByokConnection(
      { providerId: 'custom', name: '兼容端点', baseUrl: 'https://llm.example.com/v1', apiKey: SECRET, model: 'my-model' },
      { fetchImpl },
    );

    expect(result.ok).toBe(true);
    expect(calls.map((call) => call.url)).toEqual([
      'https://llm.example.com/v1/models',
      'https://llm.example.com/v1/chat/completions',
    ]);
    expect(calls[1]?.init?.method).toBe('POST');
  });

  it('maps 401 to AUTH without leaking the key', async () => {
    const fetchImpl: FetchLike = async () => new Response(`invalid key ${SECRET}`, { status: 401 });
    const result = await testByokConnection(openaiConfig, { fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('AUTH');
    expect(result.message).not.toContain(SECRET);
  });

  it('maps timeout and network errors to actionable codes', async () => {
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    const timeout = await testByokConnection(openaiConfig, { fetchImpl: hanging, timeoutMs: 10 });
    expect(timeout.code).toBe('TIMEOUT');

    const offline: FetchLike = async () => {
      throw new TypeError('fetch failed');
    };
    const network = await testByokConnection(openaiConfig, { fetchImpl: offline });
    expect(network.code).toBe('NETWORK');
  });

  it('validates Ollama without a key', async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ data: [{ id: 'qwen3:8b' }] });
    const result = await testByokConnection(
      {
        providerId: 'ollama',
        name: '本地 Ollama',
        baseUrl: 'http://localhost:11434/v1',
        apiKey: '',
        model: 'qwen3:8b',
      },
      { fetchImpl },
    );
    expect(result.ok).toBe(true);
  });
});

describe('streamByokChat', () => {
  it('streams OpenAI-compatible deltas and usage', async () => {
    const fetchImpl: FetchLike = async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\n',
        'data: [DONE]\n\n',
      ]);

    const deltas: string[] = [];
    const result = await streamByokChat(openaiConfig, [{ role: 'user', content: 'hi' }], {
      fetchImpl,
      onDelta: (text) => deltas.push(text),
    });

    expect(deltas).toEqual(['你', '好']);
    expect(result.text).toBe('你好');
    expect(result.finishReason).toBe('stop');
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 2 });
  });

  it('streams Anthropic content_block_delta events', async () => {
    const fetchImpl: FetchLike = async () =>
      sseResponse([
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"output_tokens":0}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":" YAI"}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n',
      ]);

    const deltas: string[] = [];
    const result = await streamByokChat(
      {
        providerId: 'anthropic',
        name: '我的 Claude',
        baseUrl: 'https://api.anthropic.com/v1',
        apiKey: SECRET,
        model: 'claude-sonnet-4-5',
      },
      [
        { role: 'system', content: '简洁回答' },
        { role: 'user', content: 'hi' },
      ],
      { fetchImpl, onDelta: (text) => deltas.push(text) },
    );

    expect(deltas).toEqual(['Hello', ' YAI']);
    expect(result.text).toBe('Hello YAI');
    expect(result.finishReason).toBe('end_turn');
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 3 });
  });

  it('throws a sanitized ByokError on 401', async () => {
    const fetchImpl: FetchLike = async () => new Response(`bad key ${SECRET}`, { status: 401 });
    const error = await streamByokChat(openaiConfig, [{ role: 'user', content: 'hi' }], {
      fetchImpl,
      onDelta: () => undefined,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ByokError);
    expect((error as ByokError).code).toBe('AUTH');
    expect((error as ByokError).message).not.toContain(SECRET);
  });

  it('keeps partial deltas and reports ABORTED when stopped', async () => {
    const encoder = new TextEncoder();
    const controller = new AbortController();
    const fetchImpl: FetchLike = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(streamController) {
            streamController.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"部分"}}]}\n\n'));
          },
          pull(streamController) {
            return new Promise((_resolve, reject) => {
              setTimeout(() => {
                if (controller.signal.aborted) reject(new DOMException('Aborted', 'AbortError'));
                else streamController.enqueue(encoder.encode('data: [DONE]\n\n'));
              }, 5);
            });
          },
        }),
        { status: 200 },
      );

    const deltas: string[] = [];
    const promise = streamByokChat(openaiConfig, [{ role: 'user', content: 'hi' }], {
      fetchImpl,
      signal: controller.signal,
      onDelta: (text) => {
        deltas.push(text);
        controller.abort();
      },
    });

    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
    expect(deltas).toEqual(['部分']);
  });
});

describe('consumeSseStream', () => {
  it('reports activity for each network chunk including comment heartbeats', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(': ping\n\n'));
        controller.enqueue(encoder.encode('data: first\n\ndata: second\n\n'));
        controller.close();
      },
    });
    const data: string[] = [];
    let activity = 0;
    await consumeSseStream(
      stream,
      (chunk) => data.push(chunk),
      () => {
        activity += 1;
      },
    );
    expect(activity).toBe(2);
    expect(data).toEqual(['first', 'second']);
  });
});
