import { z } from 'zod';
import { AgentIdSchema, type AgentId } from './models';
import type { MessageMeta, QuotaLedgerReason, Source, TaskStep, Usage } from './chat';

/**
 * 账号能力契约（Phase 2 第 5 项）：游客会话、额度流水、会话云同步。
 * 所有请求体使用 strictObject；响应字段只包含可安全同步的会话 / 消息文本与标注，不含 Key。
 */

// ---------------------------------------------------------------------------
// 游客体验（1 次内置通用对话）
// ---------------------------------------------------------------------------

export interface GuestSessionResponse {
  guestToken: string;
  tokenType: 'Guest';
  expiresAt: string;
  remainingChats: number;
}

// ---------------------------------------------------------------------------
// 额度流水
// ---------------------------------------------------------------------------

export interface QuotaLedgerEntry {
  id: string;
  delta: number;
  reason: QuotaLedgerReason;
  refId: string | null;
  meta: Record<string, unknown> | null;
  periodStart: string;
  createdAt: string;
}

export interface QuotaLedgerResponse {
  entries: QuotaLedgerEntry[];
  /** 下一页（更早流水）的游标；为 null 表示已到末尾。 */
  nextCursor: string | null;
}

/** 额度流水查询：limit 1–100（默认 50）；cursor 为上一页返回的 nextCursor（不透明字符串）。 */
export const ListQuotaLedgerQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(512).optional(),
});
export type ListQuotaLedgerQuery = z.infer<typeof ListQuotaLedgerQuerySchema>;

// ---------------------------------------------------------------------------
// 会话与消息云同步
// ---------------------------------------------------------------------------

export const CreateSessionRequestSchema = z.strictObject({
  /** 客户端生成的会话 id（与 chat/stream 的 sessionId 对应）；省略由服务端生成。 */
  id: z.string().min(8).max(128).optional(),
  agentId: AgentIdSchema,
  title: z.string().trim().min(1).max(120).nullable().optional(),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;

export const UpdateSessionRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(120).nullable(),
});
export type UpdateSessionRequest = z.infer<typeof UpdateSessionRequestSchema>;

export const ListSessionsQuerySchema = z.strictObject({
  agentId: AgentIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  /** 上一页返回的 nextCursor（不透明字符串，用于继续向更早的会话分页）。 */
  cursor: z.string().min(1).max(512).optional(),
});
export type ListSessionsQuery = z.infer<typeof ListSessionsQuerySchema>;

export const ListMessagesQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  /** 上一页返回的 nextCursor（不透明字符串，用于继续向更早的消息分页）。 */
  cursor: z.string().min(1).max(512).optional(),
});
export type ListMessagesQuery = z.infer<typeof ListMessagesQuerySchema>;

export type SessionMessageRole = 'user' | 'assistant' | 'system';
export type SessionModelSource = 'builtin' | 'custom' | 'local';
export type SessionFinishReason = 'stop' | 'stopped' | 'refused' | 'error';

export interface SessionSummary {
  id: string;
  agentId: AgentId;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionMessage {
  id: string;
  sessionId: string;
  role: SessionMessageRole;
  content: string;
  modelSource: SessionModelSource | null;
  modelLabel: string | null;
  steps: TaskStep[] | null;
  sources: Source[] | null;
  artifactId: string | null;
  usage: Usage | null;
  finishReason: SessionFinishReason | null;
  /** v1.1 消息元数据快照（人设 / 记忆 / 自建智能体 / 提示词版本）；旧消息为 {} 或省略。 */
  meta?: MessageMeta;
  createdAt: string;
}

export interface SessionListResponse {
  sessions: SessionSummary[];
  /** 下一页（更早更新）的游标；为 null 表示已到末尾。 */
  nextCursor: string | null;
}

export interface SessionResponse {
  session: SessionSummary;
}

export interface SessionMessagesResponse {
  session: SessionSummary;
  messages: SessionMessage[];
  /** 下一页（更早消息）的游标；为 null 表示已到该会话最早一条。 */
  nextCursor: string | null;
}
