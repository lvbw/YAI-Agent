import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { extractText, getDocumentProxy } from 'unpdf';
import { AppError } from '../src/lib/errors';
import { renderMarkdownToPdf } from '../src/modules/artifacts/pdf';
import {
  createEmbeddingProvider,
  MockEmbeddingProvider,
  OpenAICompatibleEmbeddingProvider,
} from '../src/modules/documents/embedding';
import { makeTestEnv } from './helpers/test-app';
import { SearxngSearchProvider, TavilySearchProvider } from '../src/modules/research/search-provider';

const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>,
): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      void Promise.resolve(handler(req, res, Buffer.concat(chunks).toString('utf8'))).catch((error) => {
        res.writeHead(500);
        res.end(String(error));
      });
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe('embedding providers', () => {
  it('mock embedding is deterministic and ranks related text closer than unrelated text', async () => {
    const provider = new MockEmbeddingProvider({ dimensions: 128 });
    const [a, b] = await Promise.all([
      provider.embed(['任务交付与文档引用']),
      provider.embed(['任务交付与文档引用']),
    ]);
    expect(a?.[0]).toEqual(b?.[0]);
    expect(a?.[0]).toHaveLength(128);
    const [query, related, unrelated] = await provider.embed([
      '任务交付和文档引用有什么变化？',
      '竞争者从模型能力转向任务交付，文档引用成为核心交付物。',
      '火星殖民地的房价与土壤成分分析。',
    ]);
    const cosine = (x: number[], y: number[]) => x.reduce((sum, value, index) => sum + value * (y[index] ?? 0), 0);
    expect(cosine(query!, related!)).toBeGreaterThan(cosine(query!, unrelated!));
  });

  it('speaks OpenAI-compatible /embeddings protocol with auth, batching, ordering and error mapping', async () => {
    const requests: Array<{ method: string; path: string; auth: string | undefined; body: Record<string, unknown> }> = [];
    let failStatus = 0;
    let dimensions = 8;
    const baseUrl = await startServer(async (req, res, body) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      requests.push({
        method: req.method ?? '',
        path: url.pathname,
        auth: req.headers.authorization,
        body: body ? (JSON.parse(body) as Record<string, unknown>) : {},
      });
      if (failStatus) {
        res.writeHead(failStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'secret upstream detail' } }));
        return;
      }
      const parsed = JSON.parse(body) as { input: string[]; dimensions: number };
      dimensions = parsed.dimensions;
      const data = parsed.input.map((text, index) => ({
        object: 'embedding',
        index,
        embedding: Array.from({ length: dimensions }, (_, dim) => (text.length + dim) / 10),
      }));
      // 故意倒序返回，验证客户端按 index 还原
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: data.reverse(), model: 'embed-model' }));
    });

    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl,
      apiKey: 'embed-secret-key',
      model: 'embed-model',
      dimensions: 8,
      timeoutMs: 2000,
      batchSize: 2,
    });
    const vectors = await provider.embed(['a', 'bb', 'ccc']);
    expect(vectors).toHaveLength(3);
    expect(vectors[0]).toHaveLength(8);
    expect(vectors[0]?.[0]).toBe(0.1);
    expect(vectors[0]?.[7]).toBe(0.8);
    expect(vectors[1]?.[0]).toBe(0.2);
    expect(vectors[2]?.[0]).toBe(0.3);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      method: 'POST',
      path: '/embeddings',
      auth: 'Bearer embed-secret-key',
      body: { model: 'embed-model', input: ['a', 'bb'], dimensions: 8 },
    });

    failStatus = 503;
    await expect(provider.embed(['x'])).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
      retryable: true,
    });
    failStatus = 401;
    await expect(provider.embed(['x'])).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      retryable: false,
    });
    // 错误信息不泄露上游响应体
    failStatus = 401;
    await expect(provider.embed(['x'])).rejects.not.toThrow(/secret upstream detail/);

    failStatus = 0;
    const custom = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ index: 0, embedding: [1, 2, 3] }] }));
    });
    await expect(
      new OpenAICompatibleEmbeddingProvider({
        baseUrl: custom,
        apiKey: '',
        model: 'm',
        dimensions: 8,
        timeoutMs: 2000,
        batchSize: 2,
      }).embed(['x']),
    ).rejects.toThrow(/维度不匹配/);
    // 通过工厂创建
    const env = makeTestEnv({ YAI_EMBEDDING_MODE: 'mock', YAI_EMBEDDING_DIMENSIONS: '64' });
    const factoryProvider = createEmbeddingProvider(env);
    expect(factoryProvider.id).toBe('mock');
    expect(factoryProvider.dimensions).toBe(64);
    const remoteEnv = makeTestEnv({
      YAI_EMBEDDING_MODE: 'openai-compatible',
      YAI_EMBEDDING_BASE_URL: baseUrl,
      YAI_EMBEDDING_MODEL: 'embed-model',
      YAI_EMBEDDING_DIMENSIONS: '8',
    });
    const remoteProvider = createEmbeddingProvider(remoteEnv);
    expect(remoteProvider.id).toBe('openai-compatible');
    expect((await remoteProvider.embed(['ok']))[0]).toHaveLength(8);
  });

  it('times out and honors external abort in OpenAI-compatible embedding', async () => {
    const baseUrl = await startServer((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ index: 0, embedding: Array.from({ length: 8 }, () => 1) }] }));
      }, 250);
    });
    const timeoutProvider = new OpenAICompatibleEmbeddingProvider({
      baseUrl,
      apiKey: '',
      model: 'm',
      dimensions: 8,
      timeoutMs: 50,
      batchSize: 2,
    });
    await expect(timeoutProvider.embed(['x'])).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: expect.stringContaining('超时'),
      retryable: true,
    });

    const controller = new AbortController();
    const abortProvider = new OpenAICompatibleEmbeddingProvider({
      baseUrl,
      apiKey: '',
      model: 'm',
      dimensions: 8,
      timeoutMs: 5000,
      batchSize: 2,
    });
    const pending = abortProvider.embed(['x'], { signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('research search providers (protocol against local mock server)', () => {
  it('speaks Tavily search protocol and maps errors without leaking bodies', async () => {
    const captured: Array<{ auth: string | undefined; body: Record<string, unknown> }> = [];
    let status = 200;
    const baseUrl = await startServer((req, res, body) => {
      captured.push({ auth: req.headers.authorization, body: JSON.parse(body) as Record<string, unknown> });
      if (status !== 200) {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ detail: 'sensitive upstream error body' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            { title: 'Tavily Result 1', url: 'https://example.com/1', content: 'snippet one' },
            { title: '', url: 'https://example.com/bad', content: 'missing title' },
            { title: 'Tavily Result 2', url: 'https://example.com/2', content: 'snippet two' },
          ],
        }),
      );
    });
    const provider = new TavilySearchProvider({ baseUrl, apiKey: 'tvly-secret', timeoutMs: 2000 });
    const results = await provider.search({ query: 'AI 智能体市场', limit: 5 });
    expect(results).toEqual([
      { title: 'Tavily Result 1', url: 'https://example.com/1', snippet: 'snippet one' },
      { title: 'Tavily Result 2', url: 'https://example.com/2', snippet: 'snippet two' },
    ]);
    expect(captured[0]?.auth).toBe('Bearer tvly-secret');
    expect(captured[0]?.body).toMatchObject({ query: 'AI 智能体市场', max_results: 5, search_depth: 'basic' });

    status = 503;
    const error = await provider.search({ query: 'x', limit: 1 }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'SEARCH_FAILED', retryable: true });
    expect(String((error as Error).message)).not.toContain('sensitive upstream error body');
  });

  it('speaks SearXNG JSON search protocol with optional API key', async () => {
    const captured: Array<{ url: URL; auth: string | undefined }> = [];
    const baseUrl = await startServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      captured.push({ url, auth: req.headers.authorization });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            { title: 'SearXNG 1', url: 'https://example.org/a', content: 'alpha' },
            { title: 'SearXNG 2', url: 'https://example.org/b', content: 'beta' },
          ],
        }),
      );
    });
    const provider = new SearxngSearchProvider({ baseUrl, apiKey: 'searx-key', timeoutMs: 2000 });
    const results = await provider.search({ query: '月活 规模', limit: 3 });
    expect(results).toHaveLength(2);
    const first = captured[0];
    expect(first?.url.pathname).toBe('/search');
    expect(first?.url.searchParams.get('q')).toBe('月活 规模');
    expect(first?.url.searchParams.get('format')).toBe('json');
    expect(first?.url.searchParams.get('language')).toBe('zh-CN');
    expect(first?.auth).toBe('Bearer searx-key');
  });
});

describe('PDF rendering', () => {
  it('renders Markdown with Chinese text, lists and citation markers to an extractable PDF', async () => {
    const markdown = [
      '# 研究报告',
      '',
      '## 摘要',
      '- 2026 年 AI 原生 App 月活达到 5.46 亿 [1]',
      '- 付费模式转向额度池与 BYOK 兜底 [2]',
      '',
      '## 参考来源',
      '- [1] QuestMobile 报告 — https://example.com/report',
    ].join('\n');
    const pdf = await renderMarkdownToPdf(markdown, { title: '研究报告' });
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const proxy = await getDocumentProxy(new Uint8Array(pdf));
    const result = await extractText(proxy, { mergePages: false });
    const text = (Array.isArray(result.text) ? result.text.join('\n') : result.text) ?? '';
    expect(text).toContain('研究报告');
    expect(text).toContain('5.46 亿');
    expect(text).toContain('[1]');
    expect(text).toContain('BYOK');
  });
});
