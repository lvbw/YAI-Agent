import { ERROR_CODES } from '@yai/shared';
import type { Env } from '../../env';
import { AppError } from '../../lib/errors';

/**
 * 文档向量化抽象：
 * - mock：本地确定性哈希向量（零外部依赖，供 mock 模式与单测验证全链路）；
 * - openai-compatible：调用外部 `POST {baseUrl}/embeddings`（OpenAI 兼容协议）。
 * 真实凭据未到位时，用本地 mock 或本地 HTTP 替身验证协议与链路。
 */
export interface EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  embed(texts: string[], options?: { signal?: AbortSignal }): Promise<number[][]>;
}

interface Feature {
  key: string;
  weight: number;
}

/** 中英混合的轻量分词：拉丁词 + 中文二元组（避免单字噪声拉高无关文本相似度） */
function extractFeatures(text: string): Feature[] {
  const lower = text.toLowerCase();
  const features: Feature[] = [];
  for (const match of lower.matchAll(/[a-z0-9_]{2,}/g)) {
    features.push({ key: `w:${match[0]}`, weight: 1 });
  }
  for (const match of lower.matchAll(/[\u3400-\u9fff]+/g)) {
    const chars = Array.from(match[0]);
    for (let index = 0; index < chars.length - 1; index += 1) {
      features.push({ key: `b:${chars[index]}${chars[index + 1]}`, weight: 1 });
    }
  }
  return features;
}

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** 本地确定性 embedding：同文本恒得同向量，字词重叠越多余弦距离越小。 */
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'mock';
  readonly dimensions: number;

  constructor(options: { dimensions?: number } = {}) {
    this.dimensions = options.dimensions ?? 384;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embedOne(text));
  }

  embedOne(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    const counts = new Map<string, { count: number; weight: number }>();
    for (const feature of extractFeatures(text)) {
      const current = counts.get(feature.key);
      if (current) current.count += 1;
      else counts.set(feature.key, { count: 1, weight: feature.weight });
    }
    for (const [key, value] of counts) {
      const index = fnv1a(key) % this.dimensions;
      // 同桶累加；使用 log-tf 抑制高频词
      vector[index] = (vector[index] ?? 0) + value.weight * (1 + Math.log(value.count));
    }
    let norm = 0;
    for (const value of vector) norm += value * value;
    norm = Math.sqrt(norm);
    if (norm === 0) {
      // 避免零向量导致余弦距离 NaN；用固定单位向量表示「无有效特征」
      vector[0] = 1;
      return vector;
    }
    return vector.map((value) => value / norm);
  }
}

export interface OpenAICompatibleEmbeddingOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions: number;
  timeoutMs: number;
  batchSize: number;
}

/** OpenAI 兼容 `/embeddings` 客户端：协议、错误映射与超时；不记录 / 返回上游响应体。 */
export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'openai-compatible';
  readonly dimensions: number;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly batchSize: number;

  constructor(options: OpenAICompatibleEmbeddingOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
    this.apiKey = options.apiKey.trim();
    this.model = options.model.trim();
    this.dimensions = options.dimensions;
    this.timeoutMs = options.timeoutMs;
    this.batchSize = options.batchSize;
  }

  async embed(texts: string[], options: { signal?: AbortSignal } = {}): Promise<number[][]> {
    if (texts.length === 0) return [];
    const vectors: number[][] = [];
    for (let offset = 0; offset < texts.length; offset += this.batchSize) {
      const batch = texts.slice(offset, offset + this.batchSize);
      const batchVectors = await this.request(batch, options.signal);
      vectors.push(...batchVectors);
    }
    return vectors;
  }

  private async request(texts: string[], outerSignal?: AbortSignal): Promise<number[][]> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    const onOuterAbort = () => controller.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
      if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
      const response = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: this.model, input: texts, dimensions: this.dimensions }),
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) {
        const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
        throw new AppError(ERROR_CODES.UPSTREAM_ERROR, `embedding 服务不可用（HTTP ${response.status}）`, {
          statusCode: 502,
          retryable,
        });
      }
      const payload = (await response.json()) as {
        data?: Array<{ index?: number; embedding?: unknown }>;
      };
      const items = Array.isArray(payload.data) ? payload.data : [];
      if (items.length !== texts.length) {
        throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'embedding 服务返回数量不匹配', {
          statusCode: 502,
          retryable: true,
        });
      }
      const sorted = [...items].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const vectors: number[][] = [];
      for (const item of sorted) {
        if (!Array.isArray(item.embedding) || item.embedding.length === 0) {
          throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'embedding 服务返回格式不合法', {
            statusCode: 502,
            retryable: true,
          });
        }
        const vector = item.embedding.map((value) => Number(value));
        if (!vector.every((value) => Number.isFinite(value))) {
          throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'embedding 服务返回了非数值向量', {
            statusCode: 502,
            retryable: true,
          });
        }
        if (vector.length !== this.dimensions) {
          throw new AppError(
            ERROR_CODES.UPSTREAM_ERROR,
            `embedding 维度不匹配：期望 ${this.dimensions}，实际 ${vector.length}（请核对 YAI_EMBEDDING_DIMENSIONS）`,
            { statusCode: 502, retryable: false },
          );
        }
        vectors.push(vector);
      }
      return vectors;
    } catch (error) {
      if (outerSignal?.aborted && !timedOut) {
        throw new DOMException('The operation was aborted', 'AbortError');
      }
      if (error instanceof AppError) throw error;
      if (timedOut) {
        throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'embedding 服务请求超时', {
          statusCode: 502,
          retryable: true,
        });
      }
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'embedding 服务网络错误', {
        statusCode: 502,
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    }
  }
}

export function createEmbeddingProvider(env: Env): EmbeddingProvider {
  if (env.YAI_EMBEDDING_MODE === 'openai-compatible') {
    return new OpenAICompatibleEmbeddingProvider({
      baseUrl: env.YAI_EMBEDDING_BASE_URL,
      apiKey: env.YAI_EMBEDDING_API_KEY,
      model: env.YAI_EMBEDDING_MODEL,
      dimensions: env.YAI_EMBEDDING_DIMENSIONS,
      timeoutMs: env.YAI_EMBEDDING_TIMEOUT_MS,
      batchSize: env.YAI_EMBEDDING_BATCH_SIZE,
    });
  }
  return new MockEmbeddingProvider({ dimensions: env.YAI_EMBEDDING_DIMENSIONS });
}
