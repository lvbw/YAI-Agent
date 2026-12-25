import {
  getProviderPreset,
  isLocalEndpoint,
  normalizeBaseUrl,
  type CustomModelConfig,
  type ProviderPreset,
} from './models';

/**
 * BYOK 直连客户端（运行在设备端）。
 *
 * 硬边界：
 * - 本文件发出的请求只去用户配置的服务商 / 本机端点，不经过 YAI 服务端。
 * - apiKey 只用于构造请求头，不写入任何日志、错误信息或返回值。
 * - 连接测试与聊天请求都走这里；服务端没有任何接收 apiKey 的接口。
 */

export type ByokField = 'name' | 'baseUrl' | 'apiKey' | 'model';

export interface ByokFieldError {
  field: ByokField;
  code: string;
  message: string;
}

export type ByokErrorCode =
  | 'VALIDATION'
  | 'AUTH'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'MODEL_NOT_FOUND'
  | 'RATE_LIMIT'
  | 'UPSTREAM'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'ABORTED'
  | 'BAD_RESPONSE';

export interface ByokTestResult {
  ok: boolean;
  latencyMs?: number;
  modelAvailable?: boolean;
  code?: ByokErrorCode;
  message: string;
  status?: number;
  fieldErrors?: ByokFieldError[];
}

export interface ByokChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ByokStreamOptions {
  onDelta: (text: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  temperature?: number;
}

export interface ByokStreamResult {
  text: string;
  finishReason?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ByokError extends Error {
  readonly code: ByokErrorCode;
  readonly status: number | undefined;
  readonly retryable: boolean;

  constructor(code: ByokErrorCode, message: string, options: { status?: number; retryable?: boolean; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = 'ByokError';
    this.code = code;
    this.status = options.status;
    this.retryable = options.retryable ?? (code === 'RATE_LIMIT' || code === 'UPSTREAM' || code === 'TIMEOUT' || code === 'NETWORK');
  }
}

const RETRYABLE_CODES: ReadonlySet<ByokErrorCode> = new Set(['RATE_LIMIT', 'UPSTREAM', 'TIMEOUT', 'NETWORK']);

function sanitize(text: string, secret: string): string {
  const trimmed = text.trim();
  const cleaned = secret.length >= 4 ? trimmed.split(secret).join('***') : trimmed;
  return cleaned.length > 200 ? `${cleaned.slice(0, 200)}…` : cleaned;
}

/** 表单字段级校验，与 PRD FR-05 / AC-B02 对齐。 */
export function validateModelConfig(
  config: Pick<CustomModelConfig, 'providerId' | 'name' | 'baseUrl' | 'apiKey' | 'model'>,
): ByokFieldError[] {
  const errors: ByokFieldError[] = [];
  const preset = getProviderPreset(config.providerId);

  const name = (config.name ?? '').trim();
  if (!name) {
    errors.push({ field: 'name', code: 'REQUIRED', message: '请填写显示名称' });
  } else if (name.length > 60) {
    errors.push({ field: 'name', code: 'TOO_LONG', message: '显示名称不能超过 60 个字符' });
  }

  const rawBase = (config.baseUrl ?? '').trim();
  if (!rawBase) {
    errors.push({ field: 'baseUrl', code: 'REQUIRED', message: '请填写 Base URL' });
  } else if (!/^https?:\/\//i.test(rawBase)) {
    errors.push({ field: 'baseUrl', code: 'SCHEME', message: 'Base URL 需要以 http:// 或 https:// 开头' });
  } else {
    try {
      const url = new URL(rawBase);
      if (url.username || url.password) {
        errors.push({ field: 'baseUrl', code: 'CREDENTIALS', message: 'Base URL 不能包含用户名或密码' });
      }
      if (url.protocol === 'http:' && !isLocalEndpoint(rawBase)) {
        errors.push({ field: 'baseUrl', code: 'HTTPS_REQUIRED', message: '非本地端点必须使用 https:// 地址' });
      }
    } catch {
      errors.push({ field: 'baseUrl', code: 'INVALID', message: 'Base URL 格式不正确' });
    }
  }

  const key = (config.apiKey ?? '').trim();
  if (preset.keyRequired && !key) {
    errors.push({ field: 'apiKey', code: 'REQUIRED', message: '请填写 API Key' });
  } else if (key) {
    if (key.length < 8) {
      errors.push({ field: 'apiKey', code: 'TOO_SHORT', message: 'API Key 格式不完整，请检查是否复制了完整 Key' });
    } else if (/\s/.test(key)) {
      errors.push({ field: 'apiKey', code: 'WHITESPACE', message: 'API Key 不能包含空格或换行' });
    }
  }

  const model = (config.model ?? '').trim();
  if (!model) {
    errors.push({ field: 'model', code: 'REQUIRED', message: '请填写模型名称' });
  } else if (model.length > 128) {
    errors.push({ field: 'model', code: 'TOO_LONG', message: '模型名称不能超过 128 个字符' });
  }

  return errors;
}

function buildHeaders(preset: ProviderPreset, apiKey: string, accept: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept };
  if (preset.protocol === 'anthropic') {
    headers['Content-Type'] = 'application/json';
    headers['anthropic-version'] = '2023-06-01';
    if (apiKey) headers['x-api-key'] = apiKey;
  } else {
    headers['Content-Type'] = 'application/json';
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function chatEndpoint(preset: ProviderPreset, baseUrl: string): string {
  return preset.protocol === 'anthropic' ? `${baseUrl}/messages` : `${baseUrl}/chat/completions`;
}

function modelsEndpoint(baseUrl: string): string {
  return `${baseUrl}/models`;
}

function minimalChatBody(preset: ProviderPreset, model: string): Record<string, unknown> {
  if (preset.protocol === 'anthropic') {
    return { model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] };
  }
  return { model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false };
}

function extractModelIds(payload: unknown): string[] {
  const ids: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === 'string' && value) ids.push(value);
  };
  const visitItem = (item: unknown) => {
    if (!item || typeof item !== 'object') return;
    const record = item as Record<string, unknown>;
    push(record.id);
    push(record.name);
    push(record.model);
  };
  if (Array.isArray(payload)) {
    payload.forEach(visitItem);
    return ids;
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) record.data.forEach(visitItem);
    if (Array.isArray(record.models)) record.models.forEach(visitItem);
  }
  return ids;
}

function modelMatches(listed: string, configured: string): boolean {
  if (listed === configured) return true;
  // Anthropic 等厂商会返回带日期后缀的 id（claude-sonnet-4-5-20250929）。
  return listed.startsWith(`${configured}-`) || configured.startsWith(`${listed}-`);
}

function statusToCode(status: number): ByokErrorCode {
  if (status === 401) return 'AUTH';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMIT';
  if (status >= 500) return 'UPSTREAM';
  return 'UPSTREAM';
}

function statusMessage(status: number, code: ByokErrorCode): string {
  if (code === 'AUTH') return '连接失败（401）：API Key 无效或已过期，请检查 Key';
  if (code === 'FORBIDDEN') return '连接失败（403）：该 Key 无权访问此模型或端点';
  if (status === 404) return '连接失败（404）：模型或端点不存在，请检查 Base URL 与模型名称';
  if (code === 'RATE_LIMIT') return '连接失败（429）：请求过于频繁或服务商额度不足，请稍后重试';
  if (code === 'UPSTREAM' && status >= 500) return `连接失败（${status}）：服务商暂时不可用，请稍后重试`;
  return `连接失败（${status}）：请检查 Base URL、Key 与模型名称`;
}

function httpError(status: number): ByokError {
  const code = statusToCode(status);
  return new ByokError(code, statusMessage(status, code), { status, retryable: RETRYABLE_CODES.has(code) });
}

function mapThrown(err: unknown, signal: AbortSignal | undefined, timedOut: boolean, timeoutMs: number): ByokTestResult {
  if (err instanceof ByokError) {
    return { ok: false, code: err.code, message: err.message, ...(err.status ? { status: err.status } : {}) };
  }
  if (timedOut) {
    return { ok: false, code: 'TIMEOUT', message: `连接超时（${Math.round(timeoutMs / 1000)} 秒）：请检查网络或 Base URL` };
  }
  if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
    return { ok: false, code: 'ABORTED', message: '已取消测试' };
  }
  if (err instanceof TypeError) {
    return { ok: false, code: 'NETWORK', message: '无法连接到 Base URL：请检查地址、网络或服务商是否可达' };
  }
  return { ok: false, code: 'BAD_RESPONSE', message: '连接失败：服务商返回了无法解析的响应' };
}

export interface TestConnectionOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * 在设备端测试连接：先 GET /models 校验鉴权与模型可用性，
 * 端点未实现 /models（404/405）时回退到最小 chat 请求。
 * 密钥只进入本次请求头，不进入返回值与错误信息。
 */
export async function testByokConnection(
  config: Pick<CustomModelConfig, 'providerId' | 'name' | 'baseUrl' | 'apiKey' | 'model'>,
  options: TestConnectionOptions = {},
): Promise<ByokTestResult> {
  const fieldErrors = validateModelConfig(config);
  if (fieldErrors.length > 0) {
    return { ok: false, code: 'VALIDATION', message: '请先修正表单中的错误', fieldErrors };
  }

  const preset = getProviderPreset(config.providerId);
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const apiKey = (config.apiKey ?? '').trim();
  const model = config.model.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const startedAt = Date.now();
  try {
    const headers = buildHeaders(preset, apiKey, 'application/json');
    let usedFallback = false;
    // redirect: 'error' 防止密钥随重定向泄露到其他主机
    let response = await fetchImpl(modelsEndpoint(baseUrl), {
      method: 'GET',
      headers,
      signal: controller.signal,
      redirect: 'error',
    });

    if (response.status === 404 || response.status === 405) {
      await response.text().catch(() => undefined);
      usedFallback = true;
      response = await fetchImpl(chatEndpoint(preset, baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(minimalChatBody(preset, model)),
        signal: controller.signal,
        redirect: 'error',
      });
    }

    if (!response.ok) {
      await response.text().catch(() => undefined);
      const error = httpError(response.status);
      return { ok: false, code: error.code, message: error.message, status: response.status };
    }

    const latencyMs = Date.now() - startedAt;
    let modelAvailable: boolean | undefined;

    if (!usedFallback) {
      try {
        const payload: unknown = await response.json();
        const ids = extractModelIds(payload);
        if (ids.length > 0) modelAvailable = ids.some((id) => modelMatches(id, model));
      } catch {
        // 部分兼容端点返回非 JSON；视为连接成功，仅不校验模型列表。
      }
      if (modelAvailable === false) {
        return {
          ok: false,
          code: 'MODEL_NOT_FOUND',
          message: `模型 ${model} 不在该端点的可用列表中，请检查模型名称`,
          latencyMs,
        };
      }
    }

    return {
      ok: true,
      latencyMs,
      ...(modelAvailable !== undefined ? { modelAvailable } : {}),
      message: `连接成功 · ${latencyMs}ms · 模型 ${model} 可用`,
    };
  } catch (err) {
    return mapThrown(err, options.signal, timedOut, timeoutMs);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

function buildAnthropicMessages(messages: ByokChatMessage[]): {
  system?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const rest = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role as 'user' | 'assistant', content: message.content }));

  if (rest.length === 0) throw new ByokError('VALIDATION', '至少需要一条对话消息');

  if (rest[0]?.role === 'assistant') rest.unshift({ role: 'user', content: '继续' });

  const merged: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const message of rest) {
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) last.content += `\n\n${message.content}`;
    else merged.push({ ...message });
  }
  return { ...(system ? { system } : {}), messages: merged };
}

/**
 * 流式解析 SSE：按空行切分事件块，兼容 \r\n 与多行 data。
 * `onActivity` 在每次收到网络分块时触发（含注释心跳），供调用方刷新空闲超时。
 */
export async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onData: (data: string, event: string | undefined) => void,
  onActivity?: () => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    if (!block.trim()) return;
    let event: string | undefined;
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length > 0) onData(dataLines.join('\n'), event);
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      onActivity?.();
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        processBlock(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim()) processBlock(buffer);
  } finally {
    reader.releaseLock();
  }
}

function toNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function mapStreamThrown(err: unknown, signal: AbortSignal | undefined): ByokError {
  if (err instanceof ByokError) return err;
  if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
    return new ByokError('ABORTED', '已停止生成', { retryable: false });
  }
  if (err instanceof TypeError) {
    return new ByokError('NETWORK', '无法连接到服务商：请检查网络或 Base URL');
  }
  return new ByokError('BAD_RESPONSE', '服务商返回了无法解析的流式响应');
}

/**
 * 设备端直连自有模型进行文本对话（OpenAI 兼容 / Anthropic 两种协议）。
 * 停止生成：调用方 abort signal，已通过 onDelta 输出的部分内容由调用方保留。
 */
export async function streamByokChat(
  config: Pick<CustomModelConfig, 'providerId' | 'name' | 'baseUrl' | 'apiKey' | 'model'>,
  messages: ByokChatMessage[],
  options: ByokStreamOptions & { fetchImpl?: FetchLike },
): Promise<ByokStreamResult> {
  const fieldErrors = validateModelConfig(config);
  if (fieldErrors.length > 0) {
    throw new ByokError('VALIDATION', fieldErrors[0]?.message ?? '模型配置不完整');
  }

  const preset = getProviderPreset(config.providerId);
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const apiKey = (config.apiKey ?? '').trim();
  const model = config.model.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = buildHeaders(preset, apiKey, 'text/event-stream');

  let body: Record<string, unknown>;
  if (preset.protocol === 'anthropic') {
    const built = buildAnthropicMessages(messages);
    body = {
      model,
      max_tokens: options.maxTokens ?? 4096,
      stream: true,
      ...(built.system ? { system: built.system } : {}),
      messages: built.messages,
      ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    };
  } else {
    body = {
      model,
      stream: true,
      messages: messages.map((message) => ({ role: message.role, content: message.content })),
      ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : {}),
      ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    };
  }

  let response: Response;
  try {
    response = await fetchImpl(chatEndpoint(preset, baseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options.signal,
      redirect: 'error',
    });
  } catch (err) {
    throw mapStreamThrown(err, options.signal);
  }

  if (!response.ok) {
    await response.text().catch(() => undefined);
    throw httpError(response.status);
  }
  if (!response.body) {
    throw new ByokError('BAD_RESPONSE', '服务商未返回流式响应');
  }

  let text = '';
  let finishReason: string | undefined;
  let usage: ByokStreamResult['usage'];

  const handleOpenAiChunk = (parsed: unknown) => {
    const chunk = parsed as {
      choices?: Array<{ delta?: { content?: unknown }; finish_reason?: unknown }>;
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
      error?: { message?: unknown };
    };
    if (chunk.error) {
      const raw = typeof chunk.error.message === 'string' ? chunk.error.message : '服务商返回错误';
      throw new ByokError('UPSTREAM', sanitize(raw, apiKey));
    }
    const choice = chunk.choices?.[0];
    const content = choice?.delta?.content;
    if (typeof content === 'string' && content) {
      text += content;
      options.onDelta(content);
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (part && typeof part === 'object') {
          const value = (part as { text?: unknown }).text;
          if (typeof value === 'string' && value) {
            text += value;
            options.onDelta(value);
          }
        }
      }
    }
    if (typeof choice?.finish_reason === 'string') finishReason = choice.finish_reason;
    if (chunk.usage) {
      usage = {
        inputTokens: toNumber(chunk.usage.prompt_tokens),
        outputTokens: toNumber(chunk.usage.completion_tokens),
      };
    }
  };

  const handleAnthropicChunk = (parsed: unknown) => {
    const event = parsed as {
      type?: string;
      delta?: { text?: unknown; stop_reason?: unknown };
      message?: { usage?: { input_tokens?: unknown; output_tokens?: unknown } };
      usage?: { input_tokens?: unknown; output_tokens?: unknown };
      error?: { message?: unknown };
    };
    if (event.type === 'content_block_delta') {
      const value = event.delta?.text;
      if (typeof value === 'string' && value) {
        text += value;
        options.onDelta(value);
      }
    } else if (event.type === 'message_start') {
      const u = event.message?.usage;
      if (u) usage = { inputTokens: toNumber(u.input_tokens), outputTokens: toNumber(u.output_tokens) };
    } else if (event.type === 'message_delta') {
      if (typeof event.delta?.stop_reason === 'string') finishReason = event.delta.stop_reason;
      const u = event.usage;
      if (u) {
        usage = {
          inputTokens: usage?.inputTokens ?? toNumber(u.input_tokens),
          outputTokens: toNumber(u.output_tokens) ?? usage?.outputTokens,
        };
      }
    } else if (event.type === 'error') {
      const raw = typeof event.error?.message === 'string' ? event.error.message : '服务商返回错误';
      throw new ByokError('UPSTREAM', sanitize(raw, apiKey));
    }
  };

  try {
    await consumeSseStream(response.body, (data) => {
      if (!data || data === '[DONE]') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        return;
      }
      if (preset.protocol === 'anthropic') handleAnthropicChunk(parsed);
      else handleOpenAiChunk(parsed);
    });
  } catch (err) {
    throw mapStreamThrown(err, options.signal);
  }

  return {
    text,
    ...(finishReason !== undefined ? { finishReason } : {}),
    ...(usage !== undefined ? { usage } : {}),
  };
}
