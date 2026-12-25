import { z } from 'zod';
import { AgentIdSchema, BuiltinModelIdSchema, type AgentId, type BuiltinModelId } from './models';

/**
 * 内置模型对话契约：请求体、SSE 事件、额度与智能体定义。
 * 服务端只接受内置模型请求；自有模型请求由设备端直连服务商，不经过这里。
 */

export const ERROR_CODES = {
  INVALID_REQUEST: 'INVALID_REQUEST',
  QUOTA_EXHAUSTED: 'QUOTA_EXHAUSTED',
  QUOTA_CONFIRM_REQUIRED: 'QUOTA_CONFIRM_REQUIRED',
  MODEL_UNAVAILABLE: 'MODEL_UNAVAILABLE',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  AGENT_NOT_IMPLEMENTED: 'AGENT_NOT_IMPLEMENTED',
  SHARE_NOT_FOUND: 'SHARE_NOT_FOUND',
  SHARE_REVOKED: 'SHARE_REVOKED',
  AUTH_CODE_INVALID: 'AUTH_CODE_INVALID',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  INSUFFICIENT_SOURCES: 'INSUFFICIENT_SOURCES',
  SEARCH_FAILED: 'SEARCH_FAILED',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  UPLOAD_INVALID: 'UPLOAD_INVALID',
  INDEXING_FAILED: 'INDEXING_FAILED',
  DOCUMENT_NOT_READY: 'DOCUMENT_NOT_READY',
  ATTACHMENT_NOT_FOUND: 'ATTACHMENT_NOT_FOUND',
  ARTIFACT_NOT_FOUND: 'ARTIFACT_NOT_FOUND',
  ARTIFACT_NOT_READY: 'ARTIFACT_NOT_READY',
  GUEST_CHAT_EXHAUSTED: 'GUEST_CHAT_EXHAUSTED',
  SUBSCRIPTION_RECEIPT_INVALID: 'SUBSCRIPTION_RECEIPT_INVALID',
  SUBSCRIPTION_PRODUCT_MISMATCH: 'SUBSCRIPTION_PRODUCT_MISMATCH',
  SUBSCRIPTION_PROVIDER_UNAVAILABLE: 'SUBSCRIPTION_PROVIDER_UNAVAILABLE',
  SUBSCRIPTION_PROVIDER_ERROR: 'SUBSCRIPTION_PROVIDER_ERROR',
  SUBSCRIPTION_OWNERSHIP_CONFLICT: 'SUBSCRIPTION_OWNERSHIP_CONFLICT',
} as const;

export const ChatMessageSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(32_000),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

/**
 * 内置模型流式对话请求。
 * 使用 strictObject：任何 apiKey / baseUrl 字段都会在入口被拒绝（400）。
 */
export const BuiltinChatRequestSchema = z.strictObject({
  sessionId: z.string().min(1).max(128).optional(),
  agentId: AgentIdSchema.default('general'),
  modelId: BuiltinModelIdSchema,
  messages: z.array(ChatMessageSchema).min(1).max(100),
  webSearch: z.boolean().optional(),
  attachmentIds: z.array(z.string().min(1).max(128)).max(10).optional(),
  /** 余额低于预估上限时，用户确认后才继续。 */
  confirmEstimate: z.boolean().optional(),
  regenerateOf: z.string().min(1).max(128).optional(),
});
export type BuiltinChatRequest = z.infer<typeof BuiltinChatRequestSchema>;

export const StepStatusSchema = z.enum(['running', 'done', 'failed']);
export const TaskStepSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  status: StepStatusSchema,
  detail: z.string().optional(),
});
export type TaskStep = z.infer<typeof TaskStepSchema>;

export const SourceSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  domain: z.string().optional(),
  url: z.string().optional(),
  note: z.string().optional(),
  /** 文档助手：真实页码或段落编号（至少一个存在，来自真实分块）。 */
  page: z.number().int().positive().optional(),
  paragraph: z.number().int().positive().optional(),
  /** 文档助手：来源附件；id 对应真实文档分块，可据此定位原文。 */
  attachmentId: z.string().optional(),
  quote: z.string().optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const ArtifactSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  format: z.enum(['md', 'pdf']),
  fileName: z.string(),
  meta: z.string().optional(),
  content: z.string().optional(),
  downloadUrl: z.string().optional(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const UsageSchema = z.strictObject({
  modelId: BuiltinModelIdSchema,
  modelName: z.string(),
  source: z.enum(['builtin', 'custom', 'local']),
  quotaCharged: z.number().nonnegative(),
  quotaRemaining: z.number().nonnegative().optional(),
  estimate: z.strictObject({ min: z.number().nonnegative(), max: z.number().nonnegative() }).optional(),
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
});
export type Usage = z.infer<typeof UsageSchema>;

export const ErrorActionSchema = z.enum([
  'retry',
  'edit_config',
  'switch_builtin',
  'use_own_model',
  'upgrade_pro',
  'confirm_estimate',
  'add_files',
]);
export type ErrorAction = z.infer<typeof ErrorActionSchema>;

/**
 * SSE 事件协议：`event: <type>` + `data: <JSON>`。
 * 事件顺序约定：
 *   message.started → (step | delta | sources | artifact)* → usage → done
 *   出错时在 done 之前发送 error；客户端必须保留已收到的 delta。
 */
export const ChatStreamEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('message.started'),
    messageId: z.string(),
    sessionId: z.string(),
    agentId: AgentIdSchema,
    modelId: BuiltinModelIdSchema,
    createdAt: z.string(),
  }),
  z.strictObject({ type: z.literal('step'), step: TaskStepSchema }),
  z.strictObject({ type: z.literal('delta'), text: z.string() }),
  z.strictObject({ type: z.literal('sources'), sources: z.array(SourceSchema) }),
  z.strictObject({ type: z.literal('artifact'), artifact: ArtifactSchema }),
  z.strictObject({ type: z.literal('usage'), usage: UsageSchema }),
  z.strictObject({
    type: z.literal('done'),
    messageId: z.string(),
    finishReason: z.enum(['stop', 'stopped', 'refused', 'error']),
  }),
  z.strictObject({
    type: z.literal('error'),
    code: z.string(),
    message: z.string(),
    retryable: z.boolean(),
    actions: z.array(ErrorActionSchema).optional(),
  }),
]);
export type ChatStreamEvent = z.infer<typeof ChatStreamEventSchema>;

/** 额度方案（测试值，最终数值见 PRD 待决策 Q2）。 */
export const QUOTA_PLANS = {
  free: { id: 'free', name: 'Free', monthlyPoints: 100, priceCnyMonthly: 0, priceCnyYearly: 0 },
  pro: { id: 'pro', name: 'Pro', monthlyPoints: 1200, priceCnyMonthly: 39, priceCnyYearly: 299 },
} as const;
export type PlanId = keyof typeof QUOTA_PLANS;
export const PlanIdSchema = z.enum(['free', 'pro']);

export const QuotaLedgerReasonSchema = z.enum([
  'estimate',
  'charge',
  'stop',
  'failure',
  'adjust',
  'refund',
]);
export type QuotaLedgerReason = z.infer<typeof QuotaLedgerReasonSchema>;

export type QuotaState = 'ok' | 'low' | 'exhausted';

export function quotaState(remaining: number, total: number): QuotaState {
  if (remaining <= 0) return 'exhausted';
  if (total > 0 && remaining / total <= 0.2) return 'low';
  return 'ok';
}

export interface QuotaSummary {
  userId: string;
  plan: PlanId;
  total: number;
  used: number;
  remaining: number;
  state: QuotaState;
  periodStart: string;
  periodEnd: string;
}

export interface AgentDefinition {
  id: AgentId;
  name: string;
  description: string;
  tools: readonly string[];
  defaultModelId: BuiltinModelId;
  webSearchDefault: boolean;
  p1: boolean;
}

export const AGENTS: readonly AgentDefinition[] = [
  {
    id: 'general',
    name: '通用助手',
    description: '日常问答、改写、写作模板',
    tools: ['可选联网'],
    defaultModelId: 'builtin-fast',
    webSearchDefault: false,
    p1: false,
  },
  {
    id: 'research',
    name: '研究助手',
    description: '联网检索、对比分析、带引用报告',
    tools: ['联网搜索', '来源引用', '报告导出'],
    defaultModelId: 'builtin-deep',
    webSearchDefault: true,
    p1: false,
  },
  {
    id: 'document',
    name: '文档助手',
    description: '基于文件回答，引用到页码',
    tools: ['文件检索', '原文引用', '无依据拒答'],
    defaultModelId: 'builtin-deep',
    webSearchDefault: false,
    p1: false,
  },
];

/** P1 智能体只用于展示禁用态，不可被选择。 */
export const P1_AGENTS = [{ id: 'writing', name: '写作助手', description: '长文写作、改写与风格迁移' }] as const;

export function getAgent(id: AgentId): AgentDefinition {
  const found = AGENTS.find((agent) => agent.id === id);
  if (!found) throw new Error(`Unknown agent: ${id}`);
  return found;
}
