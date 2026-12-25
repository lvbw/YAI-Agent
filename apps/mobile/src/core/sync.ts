import {
  AGENT_IDS,
  BUILTIN_MODELS,
  type AgentId,
  type ModelRef,
  type SessionMessage,
  type SessionSummary,
} from '@yai/shared';
import type {
  AppState,
  ChatMessageItem,
  ConversationSession,
  MessageFinishReason,
  MessageStatus,
} from './types';

/**
 * 跨设备会话历史：服务端会话 / 消息拉取后的本地合并。
 * - 服务端消息为权威内容（步骤 / 来源 / 用量 / 结束原因）；
 * - 本地未同步消息（BYOK、系统提示、失败占位等）保留；
 * - 按服务端消息 id / 角色 + 内容 + 最近时间配对，避免重复拉取产生重复消息。
 */

export interface RemoteSessionBundle {
  session: SessionSummary;
  messages: SessionMessage[];
}

export interface MergeHistoryStats {
  remoteSessions: number;
  addedSessions: number;
  updatedSessions: number;
  addedMessages: number;
  updatedMessages: number;
  skippedSessions: number;
}

export interface MergeHistoryResult {
  state: AppState;
  stats: MergeHistoryStats;
}

export interface HistorySyncState {
  status: 'idle' | 'loading' | 'success' | 'error';
  lastSyncedAt: string | null;
  remoteSessions: number;
  addedSessions: number;
  updatedSessions: number;
  addedMessages: number;
  updatedMessages: number;
  error: string | null;
}

export function createHistorySyncState(): HistorySyncState {
  return {
    status: 'idle',
    lastSyncedAt: null,
    remoteSessions: 0,
    addedSessions: 0,
    updatedSessions: 0,
    addedMessages: 0,
    updatedMessages: 0,
    error: null,
  };
}

function parseTime(iso: string | undefined | null): number {
  if (!iso) return 0;
  const time = Date.parse(iso);
  return Number.isFinite(time) ? time : 0;
}

function laterIso(left: string, right: string): string {
  return parseTime(right) > parseTime(left) ? right : left;
}

function statusFromFinishReason(reason: MessageFinishReason | undefined): MessageStatus {
  if (reason === 'stopped') return 'stopped';
  if (reason === 'refused') return 'refused';
  if (reason === 'error') return 'error';
  return 'done';
}

function inferModelRef(source: SessionMessage['modelSource'], label: string | null): ModelRef | undefined {
  if (source === 'custom' || source === 'local') return undefined;
  if (!label) return undefined;
  const matched = BUILTIN_MODELS.find((model) => model.name === label);
  return matched ? { source: 'builtin', id: matched.id } : undefined;
}

function mergeAssistantFields(
  base: ChatMessageItem,
  remote: SessionMessage,
  existing?: ChatMessageItem,
): ChatMessageItem {
  const modelRef = inferModelRef(remote.modelSource, remote.modelLabel) ?? existing?.modelRef;
  const finishReason = remote.finishReason ?? existing?.finishReason;
  const status = finishReason
    ? statusFromFinishReason(finishReason)
    : existing?.status && existing.status !== 'streaming'
      ? existing.status
      : 'done';
  let artifact = existing?.artifact;
  if (artifact && remote.artifactId && artifact.id !== remote.artifactId) {
    artifact = undefined;
  }
  const steps = remote.steps && remote.steps.length > 0 ? remote.steps : existing?.steps;
  const sources = remote.sources && remote.sources.length > 0 ? remote.sources : existing?.sources;
  const usage = remote.usage ?? existing?.usage;
  const artifactId = remote.artifactId ?? existing?.artifactId;
  const error = finishReason === 'error' ? existing?.error : undefined;
  const meta = remote.meta ?? existing?.meta;
  return {
    ...base,
    ...(modelRef ? { modelRef } : {}),
    ...(remote.modelLabel ?? existing?.modelName
      ? { modelName: remote.modelLabel ?? existing?.modelName }
      : {}),
    ...(remote.modelSource ?? existing?.modelSource
      ? { modelSource: remote.modelSource ?? existing?.modelSource }
      : {}),
    ...(steps ? { steps } : {}),
    ...(sources ? { sources } : {}),
    ...(artifact ? { artifact } : {}),
    ...(artifactId ? { artifactId } : {}),
    ...(usage ? { usage } : {}),
    ...(finishReason ? { finishReason } : {}),
    status,
    ...(error ? { error } : {}),
    ...(meta ? { meta } : {}),
    serverMessageId: remote.id,
  };
}

function toLocalRemoteMessage(remote: SessionMessage): ChatMessageItem {
  const base: ChatMessageItem = {
    id: remote.id,
    role: remote.role,
    text: remote.content,
    createdAt: remote.createdAt,
  };
  if (remote.role !== 'assistant') return base;
  return mergeAssistantFields(base, remote);
}

function matchLocalMessage(
  localMessages: ChatMessageItem[],
  used: Set<number>,
  remote: SessionMessage,
): number {
  if (remote.role === 'assistant') {
    const byServerId = localMessages.findIndex(
      (message, index) =>
        !used.has(index) && message.role === 'assistant' && message.serverMessageId === remote.id,
    );
    if (byServerId >= 0) return byServerId;
  }
  const remoteText = remote.content.trim();
  const remoteTime = parseTime(remote.createdAt);
  let bestIndex = -1;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let index = 0; index < localMessages.length; index += 1) {
    if (used.has(index)) continue;
    const candidate = localMessages[index]!;
    if (candidate.role !== remote.role) continue;
    if (candidate.text.trim() !== remoteText) continue;
    // 已绑定其他服务端消息 id 的本地助手消息不能再被另一条远端消息认领。
    if (remote.role === 'assistant' && candidate.serverMessageId && candidate.serverMessageId !== remote.id) {
      continue;
    }
    const diff = Math.abs(parseTime(candidate.createdAt) - remoteTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function mergeMessages(
  localMessages: ChatMessageItem[],
  remoteMessages: SessionMessage[],
): { messages: ChatMessageItem[]; added: number; updated: number } {
  const merged = localMessages.map((message) => ({ ...message }));
  const used = new Set<number>();
  const unmatched: SessionMessage[] = [];
  let added = 0;
  let updated = 0;

  for (const remote of remoteMessages) {
    const index = matchLocalMessage(localMessages, used, remote);
    if (index >= 0) {
      used.add(index);
      const existing = localMessages[index]!;
      const base: ChatMessageItem = {
        ...existing,
        role: remote.role,
        text: remote.content,
        createdAt: remote.createdAt,
      };
      merged[index] =
        remote.role === 'assistant' ? mergeAssistantFields(base, remote, existing) : base;
      updated += 1;
    } else {
      unmatched.push(remote);
    }
  }

  for (const remote of unmatched) {
    const message = toLocalRemoteMessage(remote);
    const time = parseTime(message.createdAt);
    let insertAt = merged.length;
    for (let index = 0; index < merged.length; index += 1) {
      if (parseTime(merged[index]!.createdAt) > time) {
        insertAt = index;
        break;
      }
    }
    merged.splice(insertAt, 0, message);
    added += 1;
  }

  return { messages: merged, added, updated };
}

function firstUserTitle(messages: SessionMessage[]): string | null {
  const first = messages.find((message) => message.role === 'user' && message.content.trim());
  if (!first) return null;
  const normalized = first.content.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, 40) : null;
}

function remoteSessionTitle(bundle: RemoteSessionBundle): string {
  const remoteTitle = bundle.session.title?.trim();
  if (remoteTitle) return remoteTitle.slice(0, 80);
  return firstUserTitle(bundle.messages) ?? '新会话';
}

/** 将服务端会话与消息合并进本机状态；不删除本地未同步内容。 */
export function mergeRemoteHistory(
  state: AppState,
  remoteSessions: readonly RemoteSessionBundle[],
): MergeHistoryResult {
  const stats: MergeHistoryStats = {
    remoteSessions: remoteSessions.length,
    addedSessions: 0,
    updatedSessions: 0,
    addedMessages: 0,
    updatedMessages: 0,
    skippedSessions: 0,
  };
  const sessionsByAgent: Record<AgentId, ConversationSession[]> = {
    general: state.sessions.general.slice(),
    research: state.sessions.research.slice(),
    document: state.sessions.document.slice(),
  };
  let changed = false;

  for (const bundle of remoteSessions) {
    const agentId = bundle.session.agentId;
    if (!AGENT_IDS.includes(agentId)) {
      stats.skippedSessions += 1;
      continue;
    }
    const list = sessionsByAgent[agentId];
    const existingIndex = list.findIndex(
      (session) => session.serverSessionId === bundle.session.id || session.id === bundle.session.id,
    );
    if (existingIndex >= 0) {
      const existing = list[existingIndex]!;
      const merged = mergeMessages(existing.messages, bundle.messages);
      stats.addedMessages += merged.added;
      stats.updatedMessages += merged.updated;
      stats.updatedSessions += 1;
      const keepLocalTitle = existing.title && existing.title !== '新会话';
      const title = keepLocalTitle ? existing.title : remoteSessionTitle(bundle);
      list[existingIndex] = {
        ...existing,
        title,
        serverSessionId: bundle.session.id,
        createdAt: existing.createdAt || bundle.session.createdAt,
        updatedAt: laterIso(existing.updatedAt, bundle.session.updatedAt),
        messages: merged.messages,
      };
      changed = true;
    } else {
      const merged = mergeMessages([], bundle.messages);
      stats.addedSessions += 1;
      stats.addedMessages += merged.added;
      list.push({
        id: bundle.session.id,
        agentId,
        title: remoteSessionTitle(bundle),
        createdAt: bundle.session.createdAt,
        updatedAt: bundle.session.updatedAt,
        serverSessionId: bundle.session.id,
        messages: merged.messages,
        documents: [],
      });
      changed = true;
    }
    list.sort((left, right) => parseTime(right.updatedAt) - parseTime(left.updatedAt));
  }

  return {
    state: changed ? { ...state, sessions: sessionsByAgent } : state,
    stats,
  };
}

export function historySyncStatusText(sync: HistorySyncState, hasAuth: boolean): string {
  if (!hasAuth) return '登录后拉取并合并其他设备的会话历史';
  if (sync.status === 'loading') return '正在同步云端会话与消息…';
  if (sync.status === 'error') return sync.error ?? '同步失败，请重试';
  if (sync.status === 'success') {
    if (sync.remoteSessions === 0) return '云端暂无会话，当前仅显示本机历史';
    return `已同步 ${sync.remoteSessions} 个云端会话（新增 ${sync.addedSessions}，合并 ${sync.updatedSessions}，新增 ${sync.addedMessages} 条消息）`;
  }
  return '尚未同步，点击同步跨设备历史';
}
