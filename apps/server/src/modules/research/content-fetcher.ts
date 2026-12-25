import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ERROR_CODES } from '@yai/shared';
import { AppError } from '../../lib/errors';
import { extractReadableContent } from './html';
import { isPrivateIp, parseHttpUrl } from './source-guard';
import type { ContentFetcher, FetchedPage } from './search-provider';

export interface HttpContentFetcherOptions {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
  allowPrivateHosts: boolean;
  userAgent?: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_CONTENT_TYPES = new Set(['text/html', 'application/xhtml+xml', 'text/plain']);

async function assertHostAllowed(url: URL, allowPrivateHosts: boolean): Promise<void> {
  if (allowPrivateHosts) return;
  const host = url.hostname.toLowerCase();
  if (isIP(host)) {
    if (isPrivateIp(host)) {
      throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取被拒绝：来源指向私有 / 本机地址', { statusCode: 502 });
    }
    return;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：来源域名无法解析', { statusCode: 502, retryable: true });
  }
  if (addresses.length === 0 || addresses.some((item) => isPrivateIp(item.address))) {
    throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取被拒绝：来源解析到私有 / 本机地址', { statusCode: 502 });
  }
}

async function readLimited(response: Response, maxBytes: number, didTimeout: () => boolean): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：页面超过大小上限', { statusCode: 502 });
    }
    return buffer;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：页面超过大小上限', { statusCode: 502 });
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (didTimeout()) {
      throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：页面读取超时', { statusCode: 502, retryable: true });
    }
    throw error;
  }
  return Buffer.concat(chunks);
}

/**
 * 真实网页抓取：仅 http(s)，解析 DNS 后拒绝私有 / 本机地址（SSRF 防护），
 * 手动跟随并重新校验重定向，限制超时、跳转次数与响应大小；不执行脚本、不携带 Cookie。
 */
export class HttpContentFetcher implements ContentFetcher {
  readonly id = 'http';
  private readonly options: HttpContentFetcherOptions;

  constructor(options: HttpContentFetcherOptions) {
    this.options = options;
  }

  async fetch(rawUrl: string, options: { signal?: AbortSignal } = {}): Promise<FetchedPage> {
    const allowPrivateHosts = this.options.allowPrivateHosts;
    const initial = parseHttpUrl(rawUrl, { allowPrivateHosts });
    if (!initial) {
      throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取被拒绝：来源 URL 不合法', { statusCode: 502 });
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.options.timeoutMs);
    const onOuterAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      let current = initial;
      let response: Response | undefined;
      for (let redirects = 0; ; redirects += 1) {
        await assertHostAllowed(current, this.options.allowPrivateHosts);
        response = await fetch(current, {
          method: 'GET',
          headers: {
            accept: 'text/html, application/xhtml+xml, text/plain;q=0.8',
            'user-agent': this.options.userAgent ?? 'YAI-Agent-Research/0.1 (+https://github.com/lvbw/YAI-Agent)',
          },
          redirect: 'manual',
          signal: controller.signal,
        });
        if (!REDIRECT_STATUSES.has(response.status)) break;
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location) {
          throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：重定向缺少 Location', { statusCode: 502 });
        }
        if (redirects >= this.options.maxRedirects) {
          throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：重定向次数超过上限', { statusCode: 502 });
        }
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：重定向地址不合法', { statusCode: 502 });
        }
        const validated = parseHttpUrl(next.href, { allowPrivateHosts });
        if (!validated) {
          throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取被拒绝：重定向到不安全的地址', { statusCode: 502 });
        }
        current = validated;
      }

      if (!response) {
        throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：没有响应', { statusCode: 502 });
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new AppError(ERROR_CODES.SEARCH_FAILED, `抓取失败（HTTP ${response.status}）`, {
          statusCode: 502,
          retryable: response.status === 408 || response.status === 429 || response.status >= 500,
        });
      }
      const rawContentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      const contentType = rawContentType || 'text/html';
      if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
        await response.body?.cancel().catch(() => undefined);
        throw new AppError(ERROR_CODES.SEARCH_FAILED, `抓取失败：不支持的内容类型 ${contentType}`, {
          statusCode: 502,
        });
      }
      const buffer = await readLimited(response, this.options.maxBytes, () => timedOut);
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
      if (contentType === 'text/plain') {
        return { url: current.href, title: '', text: decoded, contentType };
      }
      const readable = extractReadableContent(decoded);
      return { url: current.href, title: readable.title, text: readable.text, contentType };
    } catch (error) {
      if (options.signal?.aborted && !timedOut) {
        throw new DOMException('The operation was aborted', 'AbortError');
      }
      if (error instanceof AppError) throw error;
      if (timedOut) {
        throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：请求超时', { statusCode: 502, retryable: true });
      }
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new AppError(ERROR_CODES.SEARCH_FAILED, '抓取失败：网络错误', { statusCode: 502, retryable: true });
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
}
