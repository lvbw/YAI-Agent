import {
  AGENT_IDS,
  ArtifactSchema,
  ChatMessageSchema,
  DEFAULT_PERSONA,
  ErrorActionSchema,
  MessageMetaSchema,
  PersonaInputSchema,
  PlanIdSchema,
  ProviderIdSchema,
  QUICK_COMMAND_LIMIT,
  QuickCommandSchema,
  SourceSchema,
  TaskStepSchema,
  UsageSchema,
  createLocalPresetQuickCommands,
  type AgentId,
  type Artifact,
  type BuiltinModelId,
  type CustomModelMeta,
  type DocumentSummary,
  type ErrorAction,
  type MessageMeta,
  type ModelRef,
  type Persona,
  type PersonaInput,
  type QuickCommand,
  type QuickCommandScope,
  type QuotaSummary,
  type Source,
  type TaskStep,
  type Usage,
} from '@yai/shared';
import { createId } from './ids';
import { agentDefaultBuiltinId, getCustomModel, isBuiltinModelId, normalizeModelRef, resolveModel, sameModelRef } from './models';
import { applyRemainingToQuota } from './quota';
import {
  DEFAULT_BUILTIN_MODEL_ID,
  type AppState,
  type ChatError,
  type ChatMessageItem,
  type ConversationSession,
  type IdFactory,
  type MessageFinishReason,
  type MessageStatus,
} from './types';

export interface StateFactoryOptions {
  now?: () => Date;
  idFactory?: IdFactory;
}

function defaultIdFactory(prefix: string): string {
  return createId(prefix);
}

function nowIso(options: StateFactoryOptions = {}): string {
  return (options.now?.() ?? new Date()).toISOString();
}

function newId(prefix: string, options: StateFactoryOptions = {}): string {
  return (options.idFactory ?? defaultIdFactory)(prefix);
}

function emptySession(agentId: AgentId, options: StateFactoryOptions = {}): ConversationSession {
  const timestamp = nowIso(options);
  return {
    id: newId(`s_${agentId}`, options),
    agentId,
    title: '新会话',
    createdAt: timestamp,
    updatedAt: timestamp,
    messages: [],
    documents: [],
  };
}

export function createInitialState(options: StateFactoryOptions = {}): AppState {
  const sessions = {} as Record<AgentId, ConversationSession[]>;
  const currentSessionId = {} as Record<AgentId, string>;
  for (const agentId of AGENT_IDS) {
    const session = emptySession(agentId, options);
    sessions[agentId] = [session];
    currentSessionId[agentId] = session.id;
  }
  const timestamp = nowIso(options);
  return {
    currentModel: { source: 'builtin', id: DEFAULT_BUILTIN_MODEL_ID },
    currentAgent: 'general',
    customModels: [],
    sessions,
    currentSessionId,
    webSearch: { general: true, research: true, document: false },
    quota: null,
    persona: { ...DEFAULT_PERSONA, version: 1, updatedAt: timestamp },
    quickCommands: createLocalPresetQuickCommands((index) => newId(`qc_${index}`, options), timestamp),
  };
}

/** 归一化本机人设：非法 / 缺失字段按默认空值补齐（v1.0 本地状态兼容）。 */
export function sanitizePersona(input: unknown, timestamp: string): Persona {
  if (!input || typeof input !== 'object') {
    return { ...DEFAULT_PERSONA, version: 1, updatedAt: timestamp };
  }
  const record = input as Record<string, unknown>;
  const parsed = PersonaInputSchema.safeParse({
    role: typeof record.role === 'string' ? record.role.slice(0, 40) : '',
    style: record.style ?? 'default',
    instructions: typeof record.instructions === 'string' ? record.instructions.slice(0, 500) : '',
  });
  const values = parsed.success ? parsed.data : DEFAULT_PERSONA;
  return {
    role: values.role,
    style: values.style,
    instructions: values.instructions,
    version: typeof record.version === 'number' && Number.isFinite(record.version) ? Math.max(0, Math.trunc(record.version)) : 1,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : timestamp,
  };
}

function sanitizeQuickCommands(input: unknown, timestamp: string, options: StateFactoryOptions): QuickCommand[] {
  if (!Array.isArray(input)) {
    // v1.0 本地状态无快捷指令字段：按默认值播种 4 条预置（游客 / 未登录本机模式）
    return createLocalPresetQuickCommands((index) => newId(`qc_${index}`, options), timestamp);
  }
  const result: QuickCommand[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const parsed = QuickCommandSchema.safeParse(item);
    if (!parsed.success) continue;
    if (seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    result.push(parsed.data);
    if (result.length >= QUICK_COMMAND_LIMIT) break;
  }
  return result;
}

function sanitizeMeta(input: unknown): MessageMeta | undefined {
  const parsed = MessageMetaSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

/** 只保留安全元数据字段，从结构上丢弃 apiKey 等任何额外字段。 */
export function sanitizeCustomModelMeta(input: unknown): CustomModelMeta | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id.trim()) return null;
  const providerId = ProviderIdSchema.safeParse(record.providerId);
  if (!providerId.success) return null;
  if (typeof record.name !== 'string' || !record.name.trim()) return null;
  if (typeof record.baseUrl !== 'string' || !record.baseUrl.trim()) return null;
  if (typeof record.model !== 'string' || !record.model.trim()) return null;
  const source = record.source === 'local' ? 'local' : 'custom';
  return {
    id: record.id.trim(),
    providerId: providerId.data,
    name: record.name.trim().slice(0, 80),
    baseUrl: record.baseUrl.trim(),
    model: record.model.trim().slice(0, 128),
    source,
    status: 'connected',
  };
}

function sanitizeQuota(input: unknown): QuotaSummary | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  const plan = PlanIdSchema.safeParse(record.plan);
  if (!plan.success) return null;
  const numeric = ['total', 'used', 'remaining'] as const;
  for (const key of numeric) {
    if (typeof record[key] !== 'number' || !Number.isFinite(record[key] as number)) return null;
  }
  const total = Math.max(0, record.total as number);
  const remaining = Math.max(0, Math.min(total, record.remaining as number));
  const used = Math.max(0, Math.min(total, record.used as number));
  const state = record.state === 'low' || record.state === 'exhausted' || record.state === 'ok' ? record.state : 'ok';
  return {
    userId: typeof record.userId === 'string' ? record.userId : '',
    plan: plan.data,
    total,
    used,
    remaining,
    state,
    periodStart: typeof record.periodStart === 'string' ? record.periodStart : '',
    periodEnd: typeof record.periodEnd === 'string' ? record.periodEnd : '',
  };
}

function sanitizeModelRef(input: unknown): ModelRef | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) return null;
  if (record.source === 'builtin') {
    return isBuiltinModelId(record.id) ? { source: 'builtin', id: record.id } : null;
  }
  if (record.source === 'custom' || record.source === 'local') {
    return { source: record.source, id: record.id };
  }
  return null;
}

function sanitizeSteps(input: unknown): TaskStep[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const steps: TaskStep[] = [];
  for (const item of input) {
    const parsed = TaskStepSchema.safeParse(item);
    if (parsed.success) steps.push(parsed.data);
  }
  return steps.length > 0 ? steps : undefined;
}

function sanitizeSources(input: unknown): Source[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const sources: Source[] = [];
  for (const item of input) {
    const parsed = SourceSchema.safeParse(item);
    if (parsed.success) sources.push(parsed.data);
  }
  return sources.length > 0 ? sources : undefined;
}

function sanitizeArtifact(input: unknown): Artifact | undefined {
  const parsed = ArtifactSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

function sanitizeUsage(input: unknown): Usage | undefined {
  const parsed = UsageSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

function sanitizeError(input: unknown): ChatError | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const record = input as Record<string, unknown>;
  if (typeof record.code !== 'string' || typeof record.message !== 'string') return undefined;
  const actions: ErrorAction[] = [];
  if (Array.isArray(record.actions)) {
    for (const action of record.actions) {
      const parsed = ErrorActionSchema.safeParse(action);
      if (parsed.success) actions.push(parsed.data);
    }
  }
  return {
    code: record.code,
    message: record.message,
    retryable: record.retryable !== false,
    ...(actions.length > 0 ? { actions } : {}),
  };
}

function sanitizeFinishReason(value: unknown): MessageFinishReason | undefined {
  return value === 'stop' || value === 'stopped' || value === 'refused' || value === 'error' ? value : undefined;
}

function sanitizeStatus(value: unknown): MessageStatus | undefined {
  return value === 'streaming' || value === 'done' || value === 'stopped' || value === 'error' || value === 'refused'
    ? value
    : undefined;
}

function sanitizeMessage(input: unknown, timestamp: string): ChatMessageItem | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  if (record.role !== 'user' && record.role !== 'assistant' && record.role !== 'system') return null;
  if (typeof record.text !== 'string') return null;
  const role = record.role;
  const base: ChatMessageItem = {
    id: typeof record.id === 'string' && record.id ? record.id : createId('m'),
    role,
    text: record.text,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : timestamp,
  };
  if (role === 'user') {
    const attachmentIds = Array.isArray(record.attachmentIds)
      ? record.attachmentIds.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : undefined;
    return { ...base, ...(attachmentIds && attachmentIds.length > 0 ? { attachmentIds } : {}) };
  }
  if (role === 'system') return base;

  const modelRef = sanitizeModelRef(record.modelRef) ?? undefined;
  const modelSource =
    record.modelSource === 'builtin' || record.modelSource === 'custom' || record.modelSource === 'local'
      ? record.modelSource
      : modelRef?.source;
  const finishReason = sanitizeFinishReason(record.finishReason);
  const error = sanitizeError(record.error);
  const steps = sanitizeSteps(record.steps);
  const sources = sanitizeSources(record.sources);
  const artifact = sanitizeArtifact(record.artifact);
  const usage = sanitizeUsage(record.usage);
  const meta = sanitizeMeta(record.meta);
  let status = sanitizeStatus(record.status);
  if (!status) {
    status = finishReason === 'error' || error ? 'error' : finishReason === 'stopped' ? 'stopped' : finishReason === 'refused' ? 'refused' : 'done';
  }
  // 应用重启时不保留流式态，已收到的内容标注为已停止。
  if (status === 'streaming') status = 'stopped';
  const resolvedFinishReason = finishReason ?? (status === 'stopped' ? 'stopped' : status === 'error' ? 'error' : status === 'refused' ? 'refused' : undefined);
  return {
    ...base,
    ...(modelRef ? { modelRef } : {}),
    ...(typeof record.modelName === 'string' ? { modelName: record.modelName } : {}),
    ...(modelSource ? { modelSource } : {}),
    ...(steps ? { steps } : {}),
    ...(sources ? { sources } : {}),
    ...(artifact ? { artifact } : {}),
    ...(typeof record.artifactId === 'string' && record.artifactId ? { artifactId: record.artifactId } : {}),
    ...(usage ? { usage } : {}),
    ...(resolvedFinishReason ? { finishReason: resolvedFinishReason } : {}),
    status,
    ...(error ? { error } : {}),
    ...(typeof record.serverMessageId === 'string' ? { serverMessageId: record.serverMessageId } : {}),
    ...(meta ? { meta } : {}),
  };
}

function sanitizeDocument(input: unknown, timestamp: string): DocumentSummary | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) return null;
  if (typeof record.name !== 'string') return null;
  const status = record.status === 'indexing' || record.status === 'ready' || record.status === 'failed' ? record.status : 'indexing';
  const optionalNumber = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  return {
    id: record.id,
    name: record.name,
    mime: typeof record.mime === 'string' ? record.mime : 'application/octet-stream',
    sizeBytes: typeof record.sizeBytes === 'number' && Number.isFinite(record.sizeBytes) ? Math.max(0, record.sizeBytes) : 0,
    status,
    sessionId: typeof record.sessionId === 'string' ? record.sessionId : null,
    pageCount: optionalNumber(record.pageCount),
    chunkCount: optionalNumber(record.chunkCount),
    error: typeof record.error === 'string' ? record.error : null,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : timestamp,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : timestamp,
  };
}

/**
 * 归一化持久化数据：逐字段白名单、丢弃未知字段与 apiKey、修复失效引用。
 * 同时用于加载本机存档与导出前的脱敏。
 */
export function normalizeState(raw: unknown, options: StateFactoryOptions = {}): AppState {
  const fallback = createInitialState(options);
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Record<string, unknown>;
  const timestamp = nowIso(options);

  const customModels: CustomModelMeta[] = [];
  if (Array.isArray(record.customModels)) {
    const seen = new Set<string>();
    for (const item of record.customModels) {
      const meta = sanitizeCustomModelMeta(item);
      if (meta && !seen.has(meta.id)) {
        seen.add(meta.id);
        customModels.push(meta);
      }
    }
  }

  const sessions = {} as Record<AgentId, ConversationSession[]>;
  const rawSessions = record.sessions && typeof record.sessions === 'object' ? (record.sessions as Record<string, unknown>) : {};
  for (const agentId of AGENT_IDS) {
    const rawList = rawSessions[agentId];
    const list: ConversationSession[] = [];
    if (Array.isArray(rawList)) {
      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const sessionRecord = item as Record<string, unknown>;
        const id = typeof sessionRecord.id === 'string' && sessionRecord.id ? sessionRecord.id : newId(`s_${agentId}`, options);
        if (list.some((session) => session.id === id)) continue;
        const messages: ChatMessageItem[] = [];
        if (Array.isArray(sessionRecord.messages)) {
          for (const message of sessionRecord.messages) {
            const sanitized = sanitizeMessage(message, timestamp);
            if (sanitized) messages.push(sanitized);
          }
        }
        const documents: DocumentSummary[] = [];
        if (Array.isArray(sessionRecord.documents)) {
          for (const doc of sessionRecord.documents) {
            const sanitized = sanitizeDocument(doc, timestamp);
            if (sanitized && !documents.some((item) => item.id === sanitized.id)) documents.push(sanitized);
          }
        }
        list.push({
          id,
          agentId,
          title: typeof sessionRecord.title === 'string' && sessionRecord.title.trim() ? sessionRecord.title.trim().slice(0, 80) : '新会话',
          createdAt: typeof sessionRecord.createdAt === 'string' ? sessionRecord.createdAt : timestamp,
          updatedAt: typeof sessionRecord.updatedAt === 'string' ? sessionRecord.updatedAt : timestamp,
          ...(typeof sessionRecord.serverSessionId === 'string' && sessionRecord.serverSessionId
            ? { serverSessionId: sessionRecord.serverSessionId }
            : {}),
          messages,
          documents,
        });
      }
    }
    sessions[agentId] = list.length > 0 ? list : [emptySession(agentId, options)];
  }

  const rawCurrent = record.currentSessionId && typeof record.currentSessionId === 'object'
    ? (record.currentSessionId as Record<string, unknown>)
    : {};
  const currentSessionId = {} as Record<AgentId, string>;
  for (const agentId of AGENT_IDS) {
    const wanted = rawCurrent[agentId];
    const list = sessions[agentId];
    const found = typeof wanted === 'string' ? list.find((session) => session.id === wanted) : undefined;
    currentSessionId[agentId] = found?.id ?? list[0]!.id;
  }

  const currentAgent = AGENT_IDS.includes(record.currentAgent as AgentId) ? (record.currentAgent as AgentId) : 'general';
  const rawSearch = record.webSearch && typeof record.webSearch === 'object' ? (record.webSearch as Record<string, unknown>) : {};
  const webSearch = {
    general: typeof rawSearch.general === 'boolean' ? rawSearch.general : fallback.webSearch.general,
    research: true,
    document: false,
  };

  return {
    currentModel: normalizeModelRef(customModels, sanitizeModelRef(record.currentModel)),
    currentAgent,
    customModels,
    sessions,
    currentSessionId,
    webSearch,
    quota: sanitizeQuota(record.quota),
    persona: sanitizePersona(record.persona, timestamp),
    quickCommands: sanitizeQuickCommands(record.quickCommands, timestamp, options),
  };
}

/** 持久化 / 导出前统一走白名单归一化，确保不会写入 apiKey。 */
export function serializeStateForStorage(state: AppState): string {
  return JSON.stringify(normalizeState(state, { now: () => new Date(0) }));
}

export function getCurrentSession(state: AppState): ConversationSession {
  const agentId = state.currentAgent;
  const list = state.sessions[agentId];
  const current = list.find((session) => session.id === state.currentSessionId[agentId]);
  return current ?? list[0]!;
}

export function findSession(state: AppState, sessionId: string): { agentId: AgentId; session: ConversationSession; index: number } | null {
  for (const agentId of AGENT_IDS) {
    const list = state.sessions[agentId];
    const index = list.findIndex((session) => session.id === sessionId);
    if (index >= 0) return { agentId, session: list[index]!, index };
  }
  return null;
}

export function getSession(state: AppState, sessionId: string): ConversationSession | null {
  return findSession(state, sessionId)?.session ?? null;
}

function mapSession(state: AppState, sessionId: string, updater: (session: ConversationSession) => ConversationSession): AppState {
  const found = findSession(state, sessionId);
  if (!found) return state;
  const nextList = state.sessions[found.agentId].slice();
  nextList[found.index] = updater(found.session);
  return { ...state, sessions: { ...state.sessions, [found.agentId]: nextList } };
}

function mapMessage(
  state: AppState,
  sessionId: string,
  messageId: string,
  updater: (message: ChatMessageItem, session: ConversationSession) => ChatMessageItem,
): AppState {
  return mapSession(state, sessionId, (session) => {
    const index = session.messages.findIndex((message) => message.id === messageId);
    if (index < 0) return session;
    const nextMessages = session.messages.slice();
    nextMessages[index] = updater(session.messages[index]!, session);
    return { ...session, messages: nextMessages };
  });
}

export function appendSystemNote(
  state: AppState,
  sessionId: string,
  text: string,
  options: StateFactoryOptions = {},
): AppState {
  const timestamp = nowIso(options);
  return mapSession(state, sessionId, (session) => ({
    ...session,
    updatedAt: timestamp,
    messages: [
      ...session.messages,
      {
        id: newId('sys', options),
        role: 'system',
        text,
        createdAt: timestamp,
      },
    ],
  }));
}

function noteForCurrentSession(state: AppState, text: string, options: StateFactoryOptions = {}): AppState {
  const session = getCurrentSession(state);
  if (session.messages.length === 0) return state;
  return appendSystemNote(state, session.id, text, options);
}

/**
 * 切换全局当前模型：只影响后续消息，旧消息保留原标注；
 * 若当前会话已有消息，插入系统提示「已切换到 X，上下文保留」。
 */
export function selectModel(state: AppState, ref: ModelRef, options: StateFactoryOptions = {}): AppState {
  const nextRef = normalizeModelRef(state.customModels, ref);
  if (sameModelRef(state.currentModel, nextRef)) return state;
  const resolved = resolveModel(state, nextRef);
  let next: AppState = { ...state, currentModel: resolved.ref };
  const kind = resolved.source === 'local' ? '（本地模型）' : resolved.source === 'custom' ? '（自有模型）' : '';
  next = noteForCurrentSession(next, `已切换到 ${resolved.name}${kind}，上下文保留`, options);
  return next;
}

export function selectAgent(state: AppState, agentId: AgentId): AppState {
  if (state.currentAgent === agentId) return state;
  return { ...state, currentAgent: agentId };
}

export function createSession(
  state: AppState,
  agentId: AgentId,
  options: StateFactoryOptions = {},
): { state: AppState; sessionId: string } {
  const session = emptySession(agentId, options);
  const list = state.sessions[agentId];
  return {
    sessionId: session.id,
    state: {
      ...state,
      sessions: { ...state.sessions, [agentId]: [session, ...list] },
      currentSessionId: { ...state.currentSessionId, [agentId]: session.id },
    },
  };
}

export function switchSession(state: AppState, agentId: AgentId, sessionId: string): AppState {
  const exists = state.sessions[agentId].some((session) => session.id === sessionId);
  if (!exists) return state;
  return {
    ...state,
    currentAgent: agentId,
    currentSessionId: { ...state.currentSessionId, [agentId]: sessionId },
  };
}

export function clearSessionMessages(state: AppState, sessionId: string, options: StateFactoryOptions = {}): AppState {
  return mapSession(state, sessionId, (session) => ({
    ...session,
    title: '新会话',
    updatedAt: nowIso(options),
    messages: [],
  }));
}

export function setWebSearchEnabled(state: AppState, agentId: AgentId, enabled: boolean): AppState {
  if (agentId === 'research') return state;
  if (agentId === 'document') return state;
  return { ...state, webSearch: { ...state.webSearch, [agentId]: enabled } };
}

export function appendUserMessage(
  state: AppState,
  sessionId: string,
  input: { text: string; attachmentIds?: string[] },
  options: StateFactoryOptions = {},
): { state: AppState; messageId: string } {
  const timestamp = nowIso(options);
  const messageId = newId('u', options);
  const attachmentIds = input.attachmentIds?.filter((id) => id.length > 0);
  const message: ChatMessageItem = {
    id: messageId,
    role: 'user',
    text: input.text,
    createdAt: timestamp,
    ...(attachmentIds && attachmentIds.length > 0 ? { attachmentIds } : {}),
  };
  const next = mapSession(state, sessionId, (session) => {
    const firstUser = !session.messages.some((item) => item.role === 'user');
    return {
      ...session,
      title: firstUser && session.title === '新会话' ? messageTitleFromText(input.text) : session.title,
      updatedAt: timestamp,
      messages: [...session.messages, message],
    };
  });
  return { state: next, messageId };
}

function messageTitleFromText(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, 28) : '新会话';
}

export function beginAssistantMessage(
  state: AppState,
  sessionId: string,
  input: {
    modelRef: ModelRef;
    modelName?: string;
    modelSource?: 'builtin' | 'custom' | 'local';
    meta?: MessageMeta;
  },
  options: StateFactoryOptions = {},
): { state: AppState; messageId: string } {
  const timestamp = nowIso(options);
  const messageId = newId('a', options);
  const resolved = resolveModel(state, input.modelRef);
  const message: ChatMessageItem = {
    id: messageId,
    role: 'assistant',
    text: '',
    createdAt: timestamp,
    modelRef: resolved.ref,
    modelName: input.modelName ?? resolved.name,
    modelSource: input.modelSource ?? resolved.source,
    status: 'streaming',
    ...(input.meta ? { meta: input.meta } : {}),
  };
  const next = mapSession(state, sessionId, (session) => ({
    ...session,
    updatedAt: timestamp,
    messages: [...session.messages, message],
  }));
  return { state: next, messageId };
}

function upsertStep(steps: TaskStep[] | undefined, step: TaskStep): TaskStep[] {
  const list = steps ? steps.slice() : [];
  const index = list.findIndex((item) => item.id === step.id);
  if (index >= 0) list[index] = step;
  else list.push(step);
  return list;
}

function statusFromFinishReason(reason: MessageFinishReason): MessageStatus {
  if (reason === 'stopped') return 'stopped';
  if (reason === 'refused') return 'refused';
  if (reason === 'error') return 'error';
  return 'done';
}

/** 应用服务端 SSE 事件（严格使用 @yai/shared ChatStreamEvent 契约）。 */
export function applyStreamEvent(
  state: AppState,
  sessionId: string,
  messageId: string,
  event: import('@yai/shared').ChatStreamEvent,
  options: StateFactoryOptions = {},
): AppState {
  const timestamp = nowIso(options);
  let next = state;
  if (event.type === 'message.started') {
    next = mapSession(next, sessionId, (session) => ({
      ...session,
      serverSessionId: event.sessionId,
      updatedAt: timestamp,
    }));
  }
  next = mapMessage(next, sessionId, messageId, (message) => {
    switch (event.type) {
      case 'message.started':
        return {
          ...message,
          serverMessageId: event.messageId,
          status: 'streaming',
          ...(event.meta ? { meta: event.meta } : {}),
        };
      case 'step':
        return { ...message, steps: upsertStep(message.steps, event.step) };
      case 'delta':
        return { ...message, text: message.text + event.text };
      case 'sources':
        return { ...message, sources: event.sources };
      case 'artifact':
        return { ...message, artifact: event.artifact };
      case 'usage':
        return { ...message, usage: event.usage };
      case 'error':
        return {
          ...message,
          error: {
            code: event.code,
            message: event.message,
            retryable: event.retryable,
            ...(event.actions ? { actions: event.actions } : {}),
          },
          status: 'error',
        };
      case 'done':
        return {
          ...message,
          serverMessageId: event.messageId,
          finishReason: event.finishReason,
          status: statusFromFinishReason(event.finishReason),
        };
      default:
        return message;
    }
  });
  if (event.type === 'usage' && event.usage.quotaRemaining !== undefined && next.quota) {
    next = { ...next, quota: applyRemainingToQuota(next.quota, event.usage.quotaRemaining) };
  }
  if (event.type === 'usage' || event.type === 'done' || event.type === 'step' || event.type === 'sources' || event.type === 'artifact') {
    next = mapSession(next, sessionId, (session) => ({ ...session, updatedAt: timestamp }));
  }
  return next;
}

export function appendMessageDelta(state: AppState, sessionId: string, messageId: string, text: string): AppState {
  if (!text) return state;
  return mapMessage(state, sessionId, messageId, (message) => ({ ...message, text: message.text + text }));
}

export function finishAssistantMessage(
  state: AppState,
  sessionId: string,
  messageId: string,
  result: { finishReason: MessageFinishReason; error?: ChatError },
  options: StateFactoryOptions = {},
): AppState {
  const timestamp = nowIso(options);
  const next = mapMessage(state, sessionId, messageId, (message) => ({
    ...message,
    status: statusFromFinishReason(result.finishReason),
    finishReason: result.finishReason,
    ...(result.error ? { error: result.error } : {}),
  }));
  return mapSession(next, sessionId, (session) => ({ ...session, updatedAt: timestamp }));
}

export function failAssistantMessage(
  state: AppState,
  sessionId: string,
  messageId: string,
  error: ChatError,
  options: StateFactoryOptions = {},
): AppState {
  return finishAssistantMessage(state, sessionId, messageId, { finishReason: 'error', error }, options);
}

/**
 * 重新生成 / 重试准备：复用原用户消息（不重复插入），移除旧的助手消息。
 * 返回原用户提示与旧的助手 id（作为 regenerateOf 传给服务端）。
 */
export function prepareRegenerate(
  state: AppState,
  sessionId: string,
  assistantMessageId: string,
): { state: AppState; prompt: string; attachmentIds?: string[]; regenerateOf?: string } | null {
  const session = getSession(state, sessionId);
  if (!session) return null;
  const index = session.messages.findIndex((message) => message.id === assistantMessageId);
  if (index < 0) return null;
  const target = session.messages[index]!;
  if (target.role !== 'assistant') return null;
  let user: ChatMessageItem | undefined;
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    if (session.messages[cursor]!.role === 'user') {
      user = session.messages[cursor];
      break;
    }
  }
  if (!user) return null;
  const nextMessages = session.messages.filter((message) => message.id !== assistantMessageId);
  const nextState = mapSession(state, sessionId, (current) => ({ ...current, messages: nextMessages }));
  return {
    state: nextState,
    prompt: user.text,
    ...(user.attachmentIds && user.attachmentIds.length > 0 ? { attachmentIds: user.attachmentIds } : {}),
    // 只有服务端已经创建过该轮次（收到过 message.started）才携带 regenerateOf，避免服务端漏记用户消息。
    ...(target.serverMessageId ? { regenerateOf: target.serverMessageId } : {}),
  };
}

export function setSessionServerSessionId(state: AppState, sessionId: string, serverSessionId: string): AppState {
  return mapSession(state, sessionId, (session) => ({ ...session, serverSessionId }));
}

export function addCustomModel(
  state: AppState,
  meta: CustomModelMeta,
  options: { makeCurrent?: boolean } & StateFactoryOptions = {},
): AppState {
  const clean = sanitizeCustomModelMeta(meta);
  if (!clean) return state;
  const exists = state.customModels.some((model) => model.id === clean.id);
  const customModels = exists
    ? state.customModels.map((model) => (model.id === clean.id ? clean : model))
    : [...state.customModels, clean];
  let next: AppState = { ...state, customModels };
  if (options.makeCurrent) {
    const ref: ModelRef = { source: clean.source, id: clean.id };
    if (!sameModelRef(state.currentModel, ref)) {
      const kind = clean.source === 'local' ? '（本地模型）' : '（自有模型）';
      next = noteForCurrentSession(
        { ...next, currentModel: ref },
        `已切换到 ${clean.name}${kind}，上下文保留`,
        options,
      );
    }
  }
  return next;
}

/** 删除自有模型：移除元数据；若为当前模型则回退 YAI 极速、保留上下文并插入系统提示。 */
export function deleteCustomModel(
  state: AppState,
  modelId: string,
  options: StateFactoryOptions = {},
): { state: AppState; removed: boolean; wasCurrent: boolean } {
  const existing = getCustomModel(state, modelId);
  if (!existing) return { state, removed: false, wasCurrent: false };
  const customModels = state.customModels.filter((model) => model.id !== modelId);
  let next: AppState = { ...state, customModels };
  const wasCurrent =
    (state.currentModel.source === 'custom' || state.currentModel.source === 'local') && state.currentModel.id === modelId;
  if (wasCurrent) {
    next = { ...next, currentModel: { source: 'builtin', id: DEFAULT_BUILTIN_MODEL_ID } };
    next = noteForCurrentSession(next, '已删除自有模型，回退到 YAI 极速，上下文保留', options);
  } else {
    next = { ...next, currentModel: normalizeModelRef(customModels, state.currentModel) };
  }
  return { state: next, removed: true, wasCurrent };
}

export function setQuota(state: AppState, quota: QuotaSummary | null): AppState {
  return { ...state, quota };
}

export function attachDocument(state: AppState, sessionId: string, document: DocumentSummary): AppState {
  return mapSession(state, sessionId, (session) => {
    const exists = session.documents.some((doc) => doc.id === document.id);
    return {
      ...session,
      updatedAt: nowIso({}),
      documents: exists
        ? session.documents.map((doc) => (doc.id === document.id ? document : doc))
        : [...session.documents, document],
    };
  });
}

export function removeDocument(state: AppState, sessionId: string, documentId: string): AppState {
  return mapSession(state, sessionId, (session) => ({
    ...session,
    documents: session.documents.filter((doc) => doc.id !== documentId),
  }));
}

/** 切换账号 / 退出登录后清空服务端会话映射，避免跨账号串会话。 */
export function clearServerSessionBindings(state: AppState): AppState {
  const sessions = {} as Record<AgentId, ConversationSession[]>;
  for (const agentId of AGENT_IDS) {
    sessions[agentId] = state.sessions[agentId].map((session) => {
      const { serverSessionId: _drop, ...rest } = session;
      return rest;
    });
  }
  return { ...state, sessions };
}

export function resetLocalState(options: StateFactoryOptions = {}): AppState {
  return createInitialState(options);
}

/** 仅重置账号级个性化缓存（人设 + 预置快捷指令），保留对话 / 模型 / 额度；用于退出登录与过期清理。 */
export function resetPersonalizationState(state: AppState, options: StateFactoryOptions = {}): AppState {
  const timestamp = nowIso(options);
  return {
    ...state,
    persona: { ...DEFAULT_PERSONA, version: 1, updatedAt: timestamp },
    quickCommands: createLocalPresetQuickCommands((index) => newId(`qc_${index}`, options), timestamp),
  };
}

/** 游客 / 未登录模式保存人设：本机版本 +1，不调用服务端。 */
export function saveLocalPersona(
  state: AppState,
  input: PersonaInput,
  options: StateFactoryOptions = {},
): AppState {
  return {
    ...state,
    persona: {
      role: input.role,
      style: input.style,
      instructions: input.instructions,
      version: Math.max(0, state.persona.version) + 1,
      updatedAt: nowIso(options),
    },
  };
}

export function replaceQuickCommands(state: AppState, items: readonly QuickCommand[]): AppState {
  return { ...state, quickCommands: items.slice(0, QUICK_COMMAND_LIMIT) };
}

/** 游客 / 未登录模式新建快捷指令；达到 20 条上限返回 null。 */
export function createLocalQuickCommand(
  state: AppState,
  input: { title: string; content: string; scope: QuickCommandScope },
  options: StateFactoryOptions = {},
): { state: AppState; item: QuickCommand } | null {
  if (state.quickCommands.length >= QUICK_COMMAND_LIMIT) return null;
  const timestamp = nowIso(options);
  const maxOrder = state.quickCommands.reduce((max, item) => Math.max(max, item.sortOrder), 0);
  const item: QuickCommand = {
    id: newId('qc', options),
    title: input.title,
    content: input.content,
    scope: input.scope,
    source: 'user',
    sortOrder: maxOrder + 1,
    version: 1,
    updatedAt: timestamp,
  };
  return { state: { ...state, quickCommands: [...state.quickCommands, item] }, item };
}

/** 游客 / 未登录模式编辑快捷指令：仅更新合法字段并递增版本。 */
export function updateLocalQuickCommand(
  state: AppState,
  id: string,
  patch: { title?: string; content?: string; scope?: QuickCommandScope },
  options: StateFactoryOptions = {},
): { state: AppState; item: QuickCommand } | null {
  const index = state.quickCommands.findIndex((item) => item.id === id);
  if (index < 0) return null;
  const existing = state.quickCommands[index]!;
  const item: QuickCommand = {
    ...existing,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.content !== undefined ? { content: patch.content } : {}),
    ...(patch.scope !== undefined ? { scope: patch.scope } : {}),
    version: existing.version + 1,
    updatedAt: nowIso(options),
  };
  const next = state.quickCommands.slice();
  next[index] = item;
  return { state: { ...state, quickCommands: next }, item };
}

/** 游客 / 未登录模式删除快捷指令。 */
export function removeLocalQuickCommand(state: AppState, id: string): { state: AppState; removed: boolean } {
  const next = state.quickCommands.filter((item) => item.id !== id);
  if (next.length === state.quickCommands.length) return { state, removed: false };
  return { state: { ...state, quickCommands: next }, removed: true };
}

/** 为内置模型请求构造严格对话历史（只含 user / assistant，排除流式占位）。 */
export function buildChatHistory(
  state: AppState,
  sessionId: string,
  options: { excludeMessageId?: string } = {},
): import('@yai/shared').ChatMessage[] {
  const session = getSession(state, sessionId);
  if (!session) return [];
  const result: import('@yai/shared').ChatMessage[] = [];
  for (const message of session.messages) {
    if (message.role === 'system') continue;
    if (options.excludeMessageId && message.id === options.excludeMessageId) continue;
    const content = message.text.trim();
    if (!content) continue;
    const parsed = ChatMessageSchema.safeParse({ role: message.role, content: content.slice(0, 32_000) });
    if (parsed.success) result.push(parsed.data);
  }
  return result.slice(-100);
}

export function defaultBuiltinForAgent(agentId: AgentId): BuiltinModelId {
  return agentDefaultBuiltinId(agentId);
}
