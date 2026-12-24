import { describe, expect, it } from 'vitest';
import type { FetchLike } from '@yai/shared';
import { UpstreamModelGateway } from '../src/modules/models/upstream-gateway';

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

describe('UpstreamModelGateway', () => {
  it('maps builtin tier to upstream model and converts tokens to quota points', async () => {
    let requestedModel = '';
    const fetchImpl: FetchLike = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      requestedModel = body.model;
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"！"}}],"usage":{"prompt_tokens":800,"completion_tokens":200}}\n\n',
        'data: [DONE]\n\n',
      ]);
    };

    const gateway = new UpstreamModelGateway({
      baseUrl: 'https://cloud.example.com/v1/',
      apiKey: 'upstream-secret',
      modelFast: 'fast-upstream',
      modelDeep: 'deep-upstream',
      pointsPer1kFast: 0.5,
      pointsPer1kDeep: 2,
      fetchImpl,
    });

    const deltas: string[] = [];
    const output = await gateway.streamChat({
      modelId: 'builtin-deep',
      messages: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
      onDelta: (text) => deltas.push(text),
    });

    expect(requestedModel).toBe('deep-upstream');
    expect(deltas).toEqual(['你好', '！']);
    expect(output.text).toBe('你好！');
    expect(output.usage).toEqual({ inputTokens: 800, outputTokens: 200 });
    expect(output.quotaCharged).toBe(2);
  });

  it('turns upstream errors into a 502 AppError without leaking response bodies', async () => {
    const fetchImpl: FetchLike = async () => new Response('upstream-secret leaked', { status: 500 });
    const gateway = new UpstreamModelGateway({
      baseUrl: 'https://cloud.example.com/v1',
      apiKey: 'upstream-secret',
      modelFast: 'fast-upstream',
      modelDeep: 'deep-upstream',
      pointsPer1kFast: 0.5,
      pointsPer1kDeep: 2,
      fetchImpl,
    });

    const error = await gateway
      .streamChat({
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: 'hi' }],
        signal: new AbortController().signal,
        onDelta: () => undefined,
      })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ name: 'AppError', code: 'UPSTREAM_ERROR', statusCode: 502 });
    expect(String((error as Error).message)).not.toContain('upstream-secret');
  });
});
