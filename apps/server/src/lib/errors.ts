import type { ErrorAction } from '@yai/shared';

export interface AppErrorOptions {
  statusCode?: number;
  details?: Record<string, unknown>;
  actions?: readonly ErrorAction[];
  cause?: unknown;
}

/** 业务错误：由全局 errorHandler 统一转成 `{ error: { code, message, actions, details } }`。 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;
  readonly actions: readonly ErrorAction[] | undefined;

  constructor(code: string, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.statusCode = options.statusCode ?? 400;
    this.details = options.details;
    this.actions = options.actions;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
