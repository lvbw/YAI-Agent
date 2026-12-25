import type { ErrorAction } from '@yai/shared';

export interface AppErrorOptions {
  statusCode?: number;
  details?: Record<string, unknown>;
  actions?: readonly ErrorAction[];
  /** 客户端是否可安全重试；缺省由调用方决定（流式对话缺省为可重试）。 */
  retryable?: boolean;
  cause?: unknown;
}

/** 业务错误：由全局 errorHandler 统一转成 `{ error: { code, message, actions, details } }`。 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;
  readonly actions: readonly ErrorAction[] | undefined;
  readonly retryable: boolean | undefined;

  constructor(code: string, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.statusCode = options.statusCode ?? 400;
    this.details = options.details;
    this.actions = options.actions;
    this.retryable = options.retryable;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** 上游在收到 usage 后又被客户端中止时，由中止错误携带已用 token 结算的额度点。 */
export function getAbortQuota(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = (error as { quotaCharged?: unknown }).quotaCharged;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}
