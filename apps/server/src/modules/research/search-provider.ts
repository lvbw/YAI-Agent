import { ERROR_CODES } from '@yai/shared';
import type { Env } from '../../env';
import { AppError } from '../../lib/errors';
import { MOCK_SEARCH_CORPUS } from './mock-search-data';

/**
 * 研究检索与网页抓取抽象：
 * - 搜索：mock（本地语料）/ tavily / searxng（真实搜索 API）；
 * - 抓取：mock（本地页面）/ http（真实抓取，带 SSRF 防护与超时 / 大小限制）。
 * 真实搜索凭据未到位时，可注入本地 HTTP 替身验证协议与链路。
 */

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchProvider {
  readonly id: string;
  search(input: { query: string; limit: number; signal?: AbortSignal }): Promise<SearchResult[]>;
}

export interface FetchedPage {
  url: string;
  title: string;
  text: string;
  contentType: string;
}

export interface ContentFetcher {
  readonly id: string;
  fetch(url: string, options?: { signal?: AbortSignal }): Promise<FetchedPage>;
}

function scoreText(haystack: string, tokens: string[]): number {
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (!token) continue;
    if (lower.includes(token)) score += 1;
  }
  return score;
}

function queryTokens(query: string): string[] {
  const lower = query.toLowerCase();
  const tokens = new Set<string>();
  for (const match of lower.matchAll(/[a-z0-9]{2,}/g)) tokens.add(match[0]);
  for (const match of lower.matchAll(/[\u3400-\u9fff]+/g)) {
    const chars = Array.from(match[0]);
    for (let index = 0; index < chars.length - 1; index += 1) {
      tokens.add(`${chars[index]}${chars[index + 1]}`);
    }
    if (chars.length === 1) tokens.add(chars[0]!);
  }
  return [...tokens];
}

/** 本地确定性搜索：按关键词重叠排序；无外部依赖，返回本地语料中的来源。 */
export class MockSearchProvider implements SearchProvider {
  readonly id = 'mock';

  async search(input: { query: string; limit: number; signal?: AbortSignal }): Promise<SearchResult[]> {
    if (input.signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
    const tokens = queryTokens(input.query);
    const scored = MOCK_SEARCH_CORPUS.map((doc, index) => ({
      doc,
      index,
      score:
        scoreText(doc.title, tokens) * 2 +
        scoreText(doc.snippet, tokens) * 2 +
        scoreText(doc.content, tokens),
    }));
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, Math.max(0, input.limit)).map(({ doc }) => ({
      title: doc.title,
      url: doc.url,
      snippet: doc.snippet,
    }));
  }
}

/** 本地抓取替身：按 URL 返回语料中的页面文本，供 mock 模式跑通抓取 → 清洗 → 来源校验。 */
export class MockContentFetcher implements ContentFetcher {
  readonly id = 'mock';

  async fetch(url: string, options?: { signal?: AbortSignal }): Promise<FetchedPage> {
    if (options?.signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
    const doc = MOCK_SEARCH_CORPUS.find((item) => item.url === url);
    if (!doc) {
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'mock 抓取失败：未知来源地址', {
        statusCode: 502,
        retryable: false,
      });
    }
    return {
      url: doc.url,
      title: doc.title,
      text: doc.content,
      contentType: 'text/plain',
    };
  }
}

function createAbortController(timeoutMs: number, outer?: AbortSignal): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  outer?.addEventListener('abort', onAbort, { once: true });
  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    },
  };
}

function providerFetchError(status: number, service: string): AppError {
  const retryable = status === 408 || status === 429 || status >= 500;
  return new AppError(ERROR_CODES.SEARCH_FAILED, `${service} 检索失败（HTTP ${status}）`, {
    statusCode: 502,
    retryable,
  });
}

export class TavilySearchProvider implements SearchProvider {
  readonly id = 'tavily';
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(options: { baseUrl: string; apiKey: string; timeoutMs: number }) {
    this.baseUrl = (options.baseUrl.trim() || 'https://api.tavily.com').replace(/\/+$/, '');
    this.apiKey = options.apiKey.trim();
    this.timeoutMs = options.timeoutMs;
  }

  async search(input: { query: string; limit: number; signal?: AbortSignal }): Promise<SearchResult[]> {
    const { controller, didTimeout, cleanup } = createAbortController(this.timeoutMs, input.signal);
    try {
      const response = await fetch(`${this.baseUrl}/search`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          query: input.query,
          max_results: input.limit,
          search_depth: 'basic',
        }),
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) throw providerFetchError(response.status, 'Tavily');
      const payload = (await response.json()) as { results?: Array<{ title?: unknown; url?: unknown; content?: unknown }> };
      const results = Array.isArray(payload.results) ? payload.results : [];
      return results
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title.trim() : '',
          url: typeof item.url === 'string' ? item.url.trim() : '',
          snippet: typeof item.content === 'string' ? item.content.trim() : '',
        }))
        .filter((item) => item.title && item.url)
        .slice(0, input.limit);
    } catch (error) {
      if (input.signal?.aborted && !didTimeout()) throw new DOMException('The operation was aborted', 'AbortError');
      if (error instanceof AppError) throw error;
      if (didTimeout()) {
        throw new AppError(ERROR_CODES.SEARCH_FAILED, 'Tavily 检索超时', { statusCode: 502, retryable: true });
      }
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new AppError(ERROR_CODES.SEARCH_FAILED, 'Tavily 检索网络错误', { statusCode: 502, retryable: true });
    } finally {
      cleanup();
    }
  }
}

export class SearxngSearchProvider implements SearchProvider {
  readonly id = 'searxng';
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(options: { baseUrl: string; apiKey: string; timeoutMs: number }) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
    this.apiKey = options.apiKey.trim();
    this.timeoutMs = options.timeoutMs;
  }

  async search(input: { query: string; limit: number; signal?: AbortSignal }): Promise<SearchResult[]> {
    const { controller, didTimeout, cleanup } = createAbortController(this.timeoutMs, input.signal);
    try {
      const url = new URL(`${this.baseUrl}/search`);
      url.searchParams.set('q', input.query);
      url.searchParams.set('format', 'json');
      url.searchParams.set('language', 'zh-CN');
      url.searchParams.set('safesearch', '1');
      const headers: Record<string, string> = { accept: 'application/json' };
      if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
      const response = await fetch(url, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) throw providerFetchError(response.status, 'SearXNG');
      const payload = (await response.json()) as { results?: Array<{ title?: unknown; url?: unknown; content?: unknown }> };
      const results = Array.isArray(payload.results) ? payload.results : [];
      return results
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title.trim() : '',
          url: typeof item.url === 'string' ? item.url.trim() : '',
          snippet: typeof item.content === 'string' ? item.content.trim() : '',
        }))
        .filter((item) => item.title && item.url)
        .slice(0, input.limit);
    } catch (error) {
      if (input.signal?.aborted && !didTimeout()) throw new DOMException('The operation was aborted', 'AbortError');
      if (error instanceof AppError) throw error;
      if (didTimeout()) {
        throw new AppError(ERROR_CODES.SEARCH_FAILED, 'SearXNG 检索超时', { statusCode: 502, retryable: true });
      }
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new AppError(ERROR_CODES.SEARCH_FAILED, 'SearXNG 检索网络错误', { statusCode: 502, retryable: true });
    } finally {
      cleanup();
    }
  }
}

export function createSearchProvider(env: Env): SearchProvider {
  if (env.YAI_SEARCH_MODE === 'tavily') {
    return new TavilySearchProvider({
      baseUrl: env.YAI_SEARCH_BASE_URL,
      apiKey: env.YAI_SEARCH_API_KEY,
      timeoutMs: env.YAI_SEARCH_TIMEOUT_MS,
    });
  }
  if (env.YAI_SEARCH_MODE === 'searxng') {
    return new SearxngSearchProvider({
      baseUrl: env.YAI_SEARCH_BASE_URL,
      apiKey: env.YAI_SEARCH_API_KEY,
      timeoutMs: env.YAI_SEARCH_TIMEOUT_MS,
    });
  }
  return new MockSearchProvider();
}
