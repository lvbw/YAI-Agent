import {
  ERROR_CODES,
  consumeSseStream,
  isLocalEndpoint,
  normalizeBaseUrl,
  type FetchLike,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import { sleep } from '../../lib/sse';
import type { GatewayStreamInput, GatewayStreamOutput, ModelGateway } from './model-gateway';

export interface UpstreamGatewayOptions {
  baseUrl: string;
  apiKey: string;
  modelFast: string;
  modelDeep: string;
  pointsPer1kFast: number;
  pointsPer1kDeep: number;
  /** 建立连接并拿到响应头的超时（毫秒）。 */
  timeoutMs?: number;
  /** 流式读取阶段相邻网络分块的最大间隔（毫秒）。 */
  streamIdleTimeoutMs?: number;
  /** 首个 delta 发出前的最大重试次数；一旦向客户端输出过 delta 不再自动重试。 */
  maxRetries?: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  fetchImpl?: FetchLike;
  sleepImpl?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_DELAY_MS = 300;
const DEFAULT_RETRY_MAX_DELAY_MS = 5_000;

interface ResolvedOptions {
  baseUrl: string;
  apiKey: string;
  modelFast: string;
  modelDeep: string;
  pointsPer1kFast: number;
  pointsPer1kDeep: number;
  timeoutMs: number;
  streamIdleTimeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  retryMaxDelayMs: number;
  fetchImpl: FetchLike;
  sleepImpl: (ms: number, signal: AbortSignal) => Promise<void>;
}

interface FailureOptions {
  retryable: boolean;
  statusCode?: number;
  retryAfterMs?: number;
  cause?: unknown;
}

/** 内部失败包装：决定是否自动重试，并携带上游 Retry-After。 */
class UpstreamFailure extends Error {
  readonly appError: AppError;
  readonly retryAfterMs: number | undefined;

  constructor(appError: AppError, retryAfterMs?: number) {
    super(appError.message, { cause: appError });
    this.name = 'UpstreamFailure';
    this.appError = appError;
    this.retryAfterMs = retryAfterMs;
  }
}

function upstreamFailure(message: string, options: FailureOptions): UpstreamFailure {
  const appError = new AppError(ERROR_CODES.UPSTREAM_ERROR, message, {
    statusCode: options.statusCode ?? 502,
    retryable: options.retryable,
    ...(options.cause !== undefined ? { cause: options.cause } : {}),
  });
  return new UpstreamFailure(appError, options.retryAfterMs);
}

function isAbortError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'AbortError';
}

function abortError(quotaCharged?: number): Error {
  const error = new DOMException('Aborted', 'AbortError') as Error & { quotaCharged?: number };
  if (quotaCharged !== undefined) error.quotaCharged = quotaCharged;
  return error;
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // 忽略取消响应体时的异常；不记录上游响应内容
  }
}

function mapStatusFailure(status: number, retryAfterMs?: number): UpstreamFailure {
  if (status === 401 || status === 403) {
    return upstreamFailure('YAI 云模型服务鉴权异常，请稍后重试', { retryable: false });
  }
  if (status === 400 || status === 404 || status === 422) {
    return upstreamFailure('YAI 云模型不可用，请稍后重试', { retryable: false });
  }
  if (status === 408) {
    return upstreamFailure('YAI 云模型响应超时，请稍后重试', { retryable: true, retryAfterMs });
  }
  if (status === 429) {
    return upstreamFailure('YAI 云模型请求过于频繁，请稍后重试', { retryable: true, retryAfterMs });
  }
  if (status >= 500) {
    return upstreamFailure(`YAI 云模型暂时不可用（${status}），请稍后重试`, {
      retryable: true,
      retryAfterMs,
    });
  }
  return upstreamFailure(`YAI 云模型暂时不可用（${status}）`, { retryable: false });
}

function extractDeltaContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  let content = '';
  for (const part of value) {
    if (typeof part === 'string') content += part;
    else if (part && typeof part === 'object') {
      const text = (part as { text?: unknown }).text;
      if (typeof text === 'string') content += text;
    }
  }
  return content;
}

function validateOptions(options: UpstreamGatewayOptions): ResolvedOptions {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('YAI_CLOUD_BASE_URL 不是合法的 URL');
  }
  if (parsed.username || parsed.password) {
    throw new Error('YAI_CLOUD_BASE_URL 不能包含用户名或密码');
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalEndpoint(baseUrl))) {
    throw new Error('YAI_CLOUD_BASE_URL 必须使用 https://（仅本地 mock upstream 允许 http://）');
  }
  const apiKey = options.apiKey.trim();
  const modelFast = options.modelFast.trim();
  const modelDeep = options.modelDeep.trim();
  if (!apiKey) throw new Error('YAI_CLOUD_API_KEY 不能为空');
  if (!modelFast || !modelDeep) throw new Error('YAI_CLOUD_MODEL_FAST / YAI_CLOUD_MODEL_DEEP 不能为空');
  if (!Number.isFinite(options.pointsPer1kFast) || options.pointsPer1kFast < 0) {
    throw new Error('YAI_POINTS_PER_1K_FAST 必须为非负数');
  }
  if (!Number.isFinite(options.pointsPer1kDeep) || options.pointsPer1kDeep < 0) {
    throw new Error('YAI_POINTS_PER_1K_DEEP 必须为非负数');
  }
  return {
    baseUrl,
    apiKey,
    modelFast,
    modelDeep,
    pointsPer1kFast: options.pointsPer1kFast,
    pointsPer1kDeep: options.pointsPer1kDeep,
    timeoutMs: Math.max(1, Math.floor(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)),
    streamIdleTimeoutMs: Math.max(1, Math.floor(options.streamIdleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS)),
    maxRetries: Math.min(5, Math.max(0, Math.floor(options.maxRetries ?? DEFAULT_MAX_RETRIES))),
    retryBaseDelayMs: Math.max(0, Math.floor(options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS)),
    retryMaxDelayMs: Math.max(0, Math.floor(options.retryMaxDelayMs ?? DEFAULT_RETRY_MAX_DELAY_MS)),
    fetchImpl: options.fetchImpl ?? fetch,
    sleepImpl: options.sleepImpl ?? sleep,
  };
}

/**
 * 真实上游网关：YAI 云 / 合规 API 网关（OpenAI 兼容）。
 * 只由服务端持有上游密钥；对客户端永远只暴露「YAI 极速 / YAI 深度」。
 *
 * 协议约定：
 * - POST {baseUrl}/chat/completions，stream=true + stream_options.include_usage=true，redirect: 'error'。
 * - 仅对响应头返回前的网络错误 / 超时、408 / 429 / 5xx、以及尚未输出 delta 时中断的流做指数退避重试。
 * - 已输出 delta 后不再重试，避免重复内容；错误以 502 UPSTREAM_ERROR 映射，不记录上游响应体。
 * - 有 usage 时按 token 换算额度点；无 usage 时按 1 点结算。
 */
export class UpstreamModelGateway implements ModelGateway {
  private readonly options: ResolvedOptions;

  constructor(options: UpstreamGatewayOptions) {
    this.options = validateOptions(options);
  }

  async streamChat(input: GatewayStreamInput): Promise<GatewayStreamOutput> {
    const isDeep = input.modelId === 'builtin-deep';
    const model = isDeep ? this.options.modelDeep : this.options.modelFast;
    const rate = isDeep ? this.options.pointsPer1kDeep : this.options.pointsPer1kFast;
    let emitted = false;
    const wrappedInput: GatewayStreamInput = {
      ...input,
      onDelta: (text) => {
        emitted = true;
        input.onDelta(text);
      },
    };

    let retriesUsed = 0;
    for (;;) {
      if (input.signal.aborted) throw abortError();
      try {
        return await this.streamOnce(wrappedInput, model, rate);
      } catch (error) {
        if (isAbortError(error) || input.signal.aborted) {
          throw isAbortError(error) ? error : abortError();
        }
        if (!(error instanceof UpstreamFailure)) {
          throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'YAI 云模型暂时不可用，请稍后重试', {
            statusCode: 502,
            retryable: true,
            cause: error,
          });
        }
        const retryable = error.appError.retryable ?? false;
        if (!retryable || emitted || retriesUsed >= this.options.maxRetries) {
          throw error.appError;
        }
        const delay = this.retryDelay(retriesUsed, error.retryAfterMs);
        retriesUsed += 1;
        try {
          await this.options.sleepImpl(delay, input.signal);
        } catch (sleepError) {
          if (isAbortError(sleepError) || input.signal.aborted) throw abortError();
          throw sleepError;
        }
      }
    }
  }

  private retryDelay(retryIndex: number, retryAfterMs?: number): number {
    const backoff = this.options.retryBaseDelayMs * 2 ** retryIndex;
    const desired = Math.max(backoff, retryAfterMs ?? 0);
    return Math.max(0, Math.min(this.options.retryMaxDelayMs, desired));
  }

  private async streamOnce(input: GatewayStreamInput, model: string, rate: number): Promise<GatewayStreamOutput> {
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    if (input.signal.aborted) throw abortError();
    input.signal.addEventListener('abort', onExternalAbort, { once: true });

    let timedOut: 'response' | 'stream' | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clearTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };
    const armTimer = (ms: number, kind: 'response' | 'stream') => {
      clearTimer();
      timer = setTimeout(() => {
        timedOut = kind;
        controller.abort();
      }, ms);
    };

    try {
      armTimer(this.options.timeoutMs, 'response');
      let response: Response;
      try {
        response = await this.options.fetchImpl(`${this.options.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            model,
            messages: input.messages,
            stream: true,
            stream_options: { include_usage: true },
          }),
          signal: controller.signal,
          redirect: 'error',
        });
      } catch (error) {
        clearTimer();
        if (input.signal.aborted) throw abortError();
        if (timedOut === 'response') {
          throw upstreamFailure('YAI 云模型响应超时，请稍后重试', { retryable: true });
        }
        throw upstreamFailure('YAI 云模型暂时不可用，请稍后重试', { retryable: true, cause: error });
      }
      clearTimer();

      if (!response.ok) {
        // 不记录上游响应体，避免任何凭证或用户内容进入日志
        const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
        await cancelBody(response);
        throw mapStatusFailure(response.status, retryAfterMs);
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('application/json')) {
        await cancelBody(response);
        throw upstreamFailure('YAI 云网关返回了非流式响应', { retryable: false });
      }
      if (!response.body) {
        throw upstreamFailure('YAI 云模型未返回流式响应', { retryable: true });
      }

      let text = '';
      let inputTokens: number | undefined;
      let outputTokens: number | undefined;
      let sawEvent = false;
      let sawDone = false;

      const partialQuota = (): number | undefined => {
        const tokens = (inputTokens ?? 0) + (outputTokens ?? 0);
        return tokens > 0 ? Math.max(1, Math.ceil((tokens / 1000) * rate)) : undefined;
      };

      const resetIdle = () => armTimer(this.options.streamIdleTimeoutMs, 'stream');
      resetIdle();

      const handleData = (data: string) => {
        resetIdle();
        if (!data) return;
        if (data.trim() === '[DONE]') {
          sawDone = true;
          return;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          return;
        }
        sawEvent = true;
        const chunk = parsed as {
          choices?: Array<{ delta?: { content?: unknown } }>;
          usage?: { [key: string]: unknown };
          error?: unknown;
        };
        if (chunk.error) {
          throw upstreamFailure('YAI 云模型返回错误，请稍后重试', { retryable: false });
        }
        const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined;
        const content = extractDeltaContent(choice?.delta?.content);
        if (content) {
          text += content;
          input.onDelta(content);
        }
        if (chunk.usage && typeof chunk.usage === 'object') {
          const promptTokens = toNumber(chunk.usage.prompt_tokens) ?? toNumber(chunk.usage.input_tokens);
          const completionTokens = toNumber(chunk.usage.completion_tokens) ?? toNumber(chunk.usage.output_tokens);
          if (promptTokens !== undefined) inputTokens = promptTokens;
          if (completionTokens !== undefined) outputTokens = completionTokens;
        }
      };

      try {
        await consumeSseStream(response.body, handleData, resetIdle);
      } catch (error) {
        clearTimer();
        controller.abort();
        if (error instanceof UpstreamFailure) throw error;
        if (input.signal.aborted) throw abortError(partialQuota());
        if (timedOut === 'stream') {
          throw upstreamFailure('YAI 云模型流式响应超时，请重试', { retryable: true });
        }
        throw upstreamFailure('YAI 云模型流式响应中断，请重试', { retryable: true, cause: error });
      } finally {
        clearTimer();
      }

      if (!sawEvent && !sawDone) {
        throw upstreamFailure('YAI 云网关返回了无法解析的流式响应', { retryable: false });
      }

      const tokens = (inputTokens ?? 0) + (outputTokens ?? 0);
      const quotaCharged = tokens > 0 ? Math.max(1, Math.ceil((tokens / 1000) * rate)) : 1;

      return {
        text,
        usage: {
          ...(inputTokens !== undefined ? { inputTokens } : {}),
          ...(outputTokens !== undefined ? { outputTokens } : {}),
        },
        quotaCharged,
      };
    } finally {
      clearTimer();
      input.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
