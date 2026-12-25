import { ERROR_CODES, ErrorActionSchema, type ErrorAction } from '@yai/shared';

export interface ApiErrorOptions {
  status?: number;
  actions?: ErrorAction[];
  details?: unknown;
  retryable?: boolean;
  retryAfterSeconds?: number;
}

function defaultMessage(status: number): string {
  if (status === 400) return '请求参数不合法';
  if (status === 401) return '未登录或登录已过期';
  if (status === 403) return '没有权限执行该操作';
  if (status === 404) return '请求的资源不存在';
  if (status === 413) return '文件超过大小限制（单文件最大 20MB）';
  if (status === 429) return '请求过于频繁，请稍后重试';
  if (status >= 500) return '服务暂时不可用，请稍后重试';
  return `请求失败（HTTP ${status}）`;
}

function defaultRetryable(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** 服务端统一错误信封解析结果。 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly actions: ErrorAction[] | undefined;
  readonly details: unknown;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: string, message: string, options: ApiErrorOptions = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = options.status ?? 0;
    this.actions = options.actions;
    this.details = options.details;
    this.retryable = options.retryable ?? defaultRetryable(this.status);
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  static fromResponse(status: number, body: unknown, retryAfterHeader?: string | null): ApiError {
    let code: string = status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.INVALID_REQUEST;
    let message = defaultMessage(status);
    let actions: ErrorAction[] | undefined;
    let details: unknown;
    let retryAfterSeconds: number | undefined;
    let hasServerCode = false;

    if (body && typeof body === 'object') {
      const envelope = (body as { error?: unknown }).error;
      if (envelope && typeof envelope === 'object') {
        const record = envelope as Record<string, unknown>;
        if (typeof record.code === 'string' && record.code) {
          code = record.code;
          hasServerCode = true;
        }
        if (typeof record.message === 'string' && record.message) message = record.message;
        if (Array.isArray(record.actions)) {
          const parsed: ErrorAction[] = [];
          for (const action of record.actions) {
            const result = ErrorActionSchema.safeParse(action);
            if (result.success) parsed.push(result.data);
          }
          if (parsed.length > 0) actions = parsed;
        }
        details = record.details;
      }
    }

    if (details && typeof details === 'object') {
      const retryAfter = (details as Record<string, unknown>).retryAfterSeconds;
      if (typeof retryAfter === 'number' && Number.isFinite(retryAfter)) retryAfterSeconds = retryAfter;
    }
    if (retryAfterSeconds === undefined && retryAfterHeader) {
      const parsed = Number(retryAfterHeader);
      if (Number.isFinite(parsed)) retryAfterSeconds = parsed;
    }
    if (status === 401 && !hasServerCode) {
      code = ERROR_CODES.UNAUTHORIZED;
    }

    return new ApiError(code, message, {
      status,
      ...(actions ? { actions } : {}),
      details,
      retryable: defaultRetryable(status),
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    });
  }
}

export function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'AbortException')) return true;
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError' || name === 'AbortException';
}
