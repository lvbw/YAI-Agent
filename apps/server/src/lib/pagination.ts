import { ERROR_CODES } from '@yai/shared';
import { AppError } from './errors';

/**
 * 跨端分页游标（不透明字符串）：base64url(JSON)。
 * 客户端只原样回传上一页返回的 nextCursor；服务端校验字段、日期与 UUID，避免非法游标进入数据库查询。
 */
export interface CursorSpec {
  keys: readonly string[];
  dateKeys: readonly string[];
  uuidKeys?: readonly string[];
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalidCursor(): AppError {
  return new AppError(ERROR_CODES.INVALID_REQUEST, 'cursor 无效，请重新加载', { statusCode: 400 });
}

export function encodeCursor(payload: Record<string, string>): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor(
  cursor: string | undefined,
  spec: CursorSpec,
): Record<string, string> | undefined {
  if (cursor === undefined) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalidCursor();
  const record = raw as Record<string, unknown>;
  if (Object.keys(record).length !== spec.keys.length) throw invalidCursor();
  const parsed: Record<string, string> = {};
  for (const key of spec.keys) {
    const value = record[key];
    if (typeof value !== 'string' || !value) throw invalidCursor();
    if (spec.dateKeys.includes(key) && !Number.isFinite(Date.parse(value))) throw invalidCursor();
    if (spec.uuidKeys?.includes(key) && !UUID_PATTERN.test(value)) throw invalidCursor();
    parsed[key] = value;
  }
  return parsed;
}
