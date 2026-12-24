import { ERROR_CODES, consumeSseStream, getBuiltinModel, type FetchLike } from '@yai/shared';
import { AppError } from '../../lib/errors';
import type { GatewayStreamInput, GatewayStreamOutput, ModelGateway } from './model-gateway';

export interface UpstreamGatewayOptions {
  baseUrl: string;
  apiKey: string;
  modelFast: string;
  modelDeep: string;
  pointsPer1kFast: number;
  pointsPer1kDeep: number;
  fetchImpl?: FetchLike;
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 真实上游网关：YAI 云 / 合规 API 网关（OpenAI 兼容）。
 * 只由服务端持有上游密钥；对客户端永远只暴露「YAI 极速 / YAI 深度」。
 */
export class UpstreamModelGateway implements ModelGateway {
  private readonly options: UpstreamGatewayOptions;

  constructor(options: UpstreamGatewayOptions) {
    this.options = options;
  }

  async streamChat(input: GatewayStreamInput): Promise<GatewayStreamOutput> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const model = input.modelId === 'builtin-deep' ? this.options.modelDeep : this.options.modelFast;
    const baseUrl = this.options.baseUrl.replace(/\/+$/, '');

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/chat/completions`, {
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
        signal: input.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'YAI 云模型暂时不可用，请稍后重试', {
        statusCode: 502,
        cause: error,
      });
    }

    if (!response.ok) {
      // 不记录上游响应体，避免任何凭证或用户内容进入日志
      await response.text().catch(() => undefined);
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, `YAI 云模型暂时不可用（${response.status}）`, {
        statusCode: 502,
      });
    }
    if (!response.body) {
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'YAI 云模型未返回流式响应', { statusCode: 502 });
    }

    let text = '';
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    try {
      await consumeSseStream(response.body, (data) => {
        if (!data || data === '[DONE]') return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          return;
        }
        const chunk = parsed as {
          choices?: Array<{ delta?: { content?: unknown }; finish_reason?: unknown }>;
          usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
          error?: { message?: unknown };
        };
        if (chunk.error) {
          throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'YAI 云模型返回错误，请稍后重试', { statusCode: 502 });
        }
        const content = chunk.choices?.[0]?.delta?.content;
        if (typeof content === 'string' && content) {
          text += content;
          input.onDelta(content);
        }
        if (chunk.usage) {
          inputTokens = toNumber(chunk.usage.prompt_tokens);
          outputTokens = toNumber(chunk.usage.completion_tokens);
        }
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new AppError(ERROR_CODES.UPSTREAM_ERROR, 'YAI 云模型流式响应中断，请重试', {
        statusCode: 502,
        cause: error,
      });
    }

    const tokens = (inputTokens ?? 0) + (outputTokens ?? 0);
    const rate = input.modelId === 'builtin-deep' ? this.options.pointsPer1kDeep : this.options.pointsPer1kFast;
    const quotaCharged =
      tokens > 0 ? Math.max(1, Math.ceil((tokens / 1000) * rate)) : getBuiltinModel(input.modelId).estimate.min;

    return {
      text,
      usage: { ...(inputTokens !== undefined ? { inputTokens } : {}), ...(outputTokens !== undefined ? { outputTokens } : {}) },
      quotaCharged,
    };
  }
}
