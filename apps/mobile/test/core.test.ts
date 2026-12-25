import { describe, expect, it } from 'vitest';
import type { AuthSessionResponse, ChatStreamEvent, CustomModelMeta, QuotaSummary } from '@yai/shared';
import { validatePickedDocument } from '../src/core/attachments';
import { parseAuthSession, serializeAuthSession, isSessionExpiredLocally } from '../src/core/authSession';
import { guestSessionAvailable, parseGuestSession, serializeGuestSession } from '../src/core/guestSession';
import {
  buildMockPurchasePayload,
  entitlementExpiryText,
  iapProductLabel,
  mockPurchaseDurationSeconds,
  parseMockPurchases,
} from '../src/core/iap';
import { buildConversationMarkdown, buildExportBundle, serializeExportBundle } from '../src/core/export';
import { formatBytes, formatRelativeTime, truncate } from '../src/core/format';
import { buildByokHistory } from '../src/core/history';
import { dataDestinationText, hostFromBaseUrl, normalizeModelRef, resolveModel } from '../src/core/models';
import { applyRemainingToQuota, parseQuotaErrorDetails, quotaConfirmMessage, quotaPercent } from '../src/core/quota';
import {
  addCustomModel,
  appendMessageDelta,
  appendSystemNote,
  appendUserMessage,
  applyStreamEvent,
  attachDocument,
  beginAssistantMessage,
  buildChatHistory,
  clearServerSessionBindings,
  clearSessionMessages,
  createInitialState,
  createSession,
  deleteCustomModel,
  failAssistantMessage,
  finishAssistantMessage,
  getCurrentSession,
  getSession,
  normalizeState,
  prepareRegenerate,
  removeDocument,
  selectAgent,
  selectModel,
  serializeStateForStorage,
  setQuota,
  setWebSearchEnabled,
  switchSession,
} from '../src/core/state';

const FIXED_NOW = () => new Date('2026-12-25T10:00:00.000Z');

function sequentialIds() {
  let n = 0;
  return (prefix: string) => `${prefix}_${++n}`;
}

const customMeta: CustomModelMeta = {
  id: 'custom-1',
  providerId: 'deepseek',
  name: '我的 DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  source: 'custom',
  status: 'connected',
};

const quota: QuotaSummary = {
  userId: 'usr_1',
  plan: 'free',
  total: 100,
  used: 30,
  remaining: 70,
  state: 'ok',
  periodStart: '2026-12-01T00:00:00.000Z',
  periodEnd: '2027-01-01T00:00:00.000Z',
};

function stateWithIds() {
  return createInitialState({ now: FIXED_NOW, idFactory: sequentialIds() });
}

function sessionOf(state: ReturnType<typeof createInitialState>) {
  return getCurrentSession(state);
}

function sendUser(state: ReturnType<typeof createInitialState>, text: string) {
  const session = sessionOf(state);
  const user = appendUserMessage(state, session.id, { text }, { now: FIXED_NOW, idFactory: sequentialIds() });
  const assistant = beginAssistantMessage(
    user.state,
    session.id,
    { modelRef: user.state.currentModel, modelSource: 'builtin' },
    { now: FIXED_NOW, idFactory: sequentialIds() },
  );
  return { state: assistant.state, sessionId: session.id, assistantId: assistant.messageId };
}

describe('mobile state core', () => {
  it('creates one independent session per agent with global default model', () => {
    const state = stateWithIds();
    expect(state.currentModel).toEqual({ source: 'builtin', id: 'builtin-fast' });
    expect(state.currentAgent).toBe('general');
    expect(state.sessions.general).toHaveLength(1);
    expect(state.sessions.research).toHaveLength(1);
    expect(state.sessions.document).toHaveLength(1);
    expect(state.webSearch.research).toBe(true);
    expect(state.webSearch.document).toBe(false);
  });

  it('keeps independent sessions per agent and model global across agent switches', () => {
    let state = stateWithIds();
    const general = sessionOf(state);
    state = appendUserMessage(state, general.id, { text: '通用问题' }, { now: FIXED_NOW }).state;
    state = selectModel(state, { source: 'builtin', id: 'builtin-deep' }, { now: FIXED_NOW });
    state = selectAgent(state, 'research');
    expect(state.currentModel).toEqual({ source: 'builtin', id: 'builtin-deep' });
    expect(sessionOf(state).id).not.toBe(general.id);
    expect(sessionOf(state).messages).toHaveLength(0);
    state = selectAgent(state, 'general');
    expect(sessionOf(state).messages[0]?.text).toBe('通用问题');
  });

  it('inserts a system note on model switch only when the current session has messages and keeps old labels', () => {
    let state = stateWithIds();
    const initial = sessionOf(state);
    state = appendUserMessage(state, initial.id, { text: '你好' }, { now: FIXED_NOW }).state;
    const assistant = beginAssistantMessage(
      state,
      initial.id,
      { modelRef: { source: 'builtin', id: 'builtin-fast' }, modelSource: 'builtin' },
      { now: FIXED_NOW, idFactory: () => 'a_first' },
    );
    state = assistant.state;
    state = selectModel(state, { source: 'builtin', id: 'builtin-deep' }, { now: FIXED_NOW, idFactory: () => 'sys_1' });
    const session = sessionOf(state);
    expect(session.messages.at(-1)).toMatchObject({ role: 'system', text: '已切换到 YAI 深度，上下文保留' });
    expect(session.messages.find((m) => m.id === 'a_first')?.modelName).toBe('YAI 极速');

    // 相同模型再选不插入重复提示
    const count = session.messages.length;
    state = selectModel(state, { source: 'builtin', id: 'builtin-deep' }, { now: FIXED_NOW });
    expect(sessionOf(state).messages).toHaveLength(count);

    // 空会话切换模型不插入系统提示
    const fresh = createSession(state, 'document', { now: FIXED_NOW, idFactory: () => 's_doc_new' });
    state = switchSession(fresh.state, 'document', fresh.sessionId);
    state = selectModel(state, { source: 'builtin', id: 'builtin-fast' }, { now: FIXED_NOW });
    expect(sessionOf(state).messages).toHaveLength(0);
  });

  it('selects custom models only when present and reports data destination', () => {
    let state = stateWithIds();
    state = addCustomModel(state, customMeta, { makeCurrent: false });
    const ref = normalizeModelRef(state.customModels, { source: 'custom', id: 'missing' });
    expect(ref).toEqual({ source: 'builtin', id: 'builtin-fast' });
    const resolved = resolveModel(state, { source: 'custom', id: 'custom-1' });
    expect(resolved.name).toBe('我的 DeepSeek');
    expect(resolved.source).toBe('custom');
    expect(dataDestinationText(state, { source: 'custom', id: 'custom-1' })).toContain('直连 api.deepseek.com');
    expect(dataDestinationText(state, { source: 'builtin', id: 'builtin-fast' })).toContain('YAI 云');
    expect(hostFromBaseUrl('http://192.168.1.9:11434/v1')).toBe('192.168.1.9:11434');
    const local = addCustomModel(state, { ...customMeta, id: 'local-1', providerId: 'ollama', source: 'local', baseUrl: 'http://localhost:11434/v1' });
    expect(dataDestinationText(local, { source: 'local', id: 'local-1' })).toContain('本机 / 局域网');
  });

  it('applies the shared SSE event contract in order and updates quota/message metadata', () => {
    let state = setQuota(stateWithIds(), quota);
    const { state: withPlaceholder, sessionId, assistantId } = sendUser(state, '调研 AI 市场');
    state = withPlaceholder;
    const events: ChatStreamEvent[] = [
      {
        type: 'message.started',
        messageId: 'srv-msg-1',
        sessionId: 'server-session-1',
        agentId: 'general',
        modelId: 'builtin-fast',
        createdAt: '2026-12-25T10:00:01.000Z',
      },
      { type: 'step', step: { id: 'plan', title: '拆解问题', status: 'running' } },
      { type: 'step', step: { id: 'plan', title: '拆解问题', status: 'done', detail: '完成' } },
      { type: 'delta', text: '你' },
      { type: 'delta', text: '好' },
      { type: 'sources', sources: [{ id: 's1', title: '报告', domain: 'example.com', url: 'https://example.com' }] },
      {
        type: 'artifact',
        artifact: { id: 'art-1', title: '报告', format: 'md', fileName: 'report.md', content: '# 报告' },
      },
      {
        type: 'usage',
        usage: {
          modelId: 'builtin-fast',
          modelName: 'YAI 极速',
          source: 'builtin',
          quotaCharged: 2,
          quotaRemaining: 68,
          estimate: { min: 1, max: 2 },
        },
      },
      { type: 'done', messageId: 'srv-msg-1', finishReason: 'stop' },
    ];
    for (const event of events) {
      state = applyStreamEvent(state, sessionId, assistantId, event, { now: FIXED_NOW });
    }
    const session = getSession(state, sessionId)!;
    expect(session.serverSessionId).toBe('server-session-1');
    const assistant = session.messages.find((m) => m.id === assistantId)!;
    expect(assistant.text).toBe('你好');
    expect(assistant.steps).toEqual([{ id: 'plan', title: '拆解问题', status: 'done', detail: '完成' }]);
    expect(assistant.sources).toHaveLength(1);
    expect(assistant.artifact?.content).toBe('# 报告');
    expect(assistant.usage?.quotaCharged).toBe(2);
    expect(assistant.serverMessageId).toBe('srv-msg-1');
    expect(assistant.finishReason).toBe('stop');
    expect(assistant.status).toBe('done');
    expect(state.quota).toMatchObject({ remaining: 68, used: 32, state: 'ok' });

    // 支持 error → done(error) 顺序：失败不扣额度
    let failed = sendUser(state, '失败请求');
    failed.state = applyStreamEvent(
      failed.state,
      failed.sessionId,
      failed.assistantId,
      { type: 'error', code: 'UPSTREAM_ERROR', message: '上游失败', retryable: true, actions: ['retry', 'use_own_model'] },
      { now: FIXED_NOW },
    );
    failed.state = applyStreamEvent(failed.state, failed.sessionId, failed.assistantId, {
      type: 'done',
      messageId: 'srv-err',
      finishReason: 'error',
    });
    const failedMsg = getSession(failed.state, failed.sessionId)!.messages.find((m) => m.id === failed.assistantId)!;
    expect(failedMsg.status).toBe('error');
    expect(failedMsg.error?.actions).toEqual(['retry', 'use_own_model']);
  });

  it('marks stopped / refused messages and preserves partial deltas', () => {
    let state = stateWithIds();
    const first = sendUser(state, '问题');
    state = appendMessageDelta(first.state, first.sessionId, first.assistantId, '部分内容');
    state = finishAssistantMessage(state, first.sessionId, first.assistantId, { finishReason: 'stopped' }, { now: FIXED_NOW });
    let msg = getSession(state, first.sessionId)!.messages.find((m) => m.id === first.assistantId)!;
    expect(msg.text).toBe('部分内容');
    expect(msg.status).toBe('stopped');

    const second = sendUser(state, '资料中没有的问题');
    state = applyStreamEvent(second.state, second.sessionId, second.assistantId, {
      type: 'done',
      messageId: 'srv-refused',
      finishReason: 'refused',
    });
    msg = getSession(state, second.sessionId)!.messages.find((m) => m.id === second.assistantId)!;
    expect(msg.status).toBe('refused');
  });

  it('regenerate reuses the original user message without duplicating it', () => {
    let state = stateWithIds();
    const sent = sendUser(state, '重新生成测试');
    state = applyStreamEvent(sent.state, sent.sessionId, sent.assistantId, {
      type: 'message.started',
      messageId: 'srv-a1',
      sessionId: 'srv-s1',
      agentId: 'general',
      modelId: 'builtin-fast',
      createdAt: '2026-12-25T10:00:01.000Z',
    });
    state = applyStreamEvent(state, sent.sessionId, sent.assistantId, { type: 'delta', text: '旧回答' });
    state = applyStreamEvent(state, sent.sessionId, sent.assistantId, {
      type: 'done',
      messageId: 'srv-a1',
      finishReason: 'stop',
    });
    const prepared = prepareRegenerate(state, sent.sessionId, sent.assistantId);
    expect(prepared).not.toBeNull();
    expect(prepared!.prompt).toBe('重新生成测试');
    expect(prepared!.regenerateOf).toBe('srv-a1');
    const session = getSession(prepared!.state, sent.sessionId)!;
    expect(session.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(session.messages).toHaveLength(1);

    // 发送前失败（未收到 message.started）时不携带 regenerateOf，避免服务端漏记用户消息
    const failed = sendUser(stateWithIds(), '发送前被额度阻断');
    const failedState = failAssistantMessage(
      failed.state,
      failed.sessionId,
      failed.assistantId,
      { code: 'QUOTA_CONFIRM_REQUIRED', message: '请确认', retryable: false },
      { now: FIXED_NOW },
    );
    const retryPrep = prepareRegenerate(failedState, failed.sessionId, failed.assistantId);
    expect(retryPrep).not.toBeNull();
    expect(retryPrep!.regenerateOf).toBeUndefined();
    expect(getSession(retryPrep!.state, failed.sessionId)!.messages.filter((m) => m.role === 'user')).toHaveLength(1);
  });

  it('deletes custom model keys metadata and falls back to builtin-fast with a system note when current', () => {
    let state = stateWithIds();
    state = addCustomModel(state, customMeta, { makeCurrent: true });
    expect(state.currentModel).toEqual({ source: 'custom', id: 'custom-1' });
    const session = sessionOf(state);
    state = appendUserMessage(state, session.id, { text: '用自有模型聊聊' }, { now: FIXED_NOW }).state;

    const removed = deleteCustomModel(state, 'custom-1', { now: FIXED_NOW, idFactory: () => 'sys_del' });
    expect(removed.removed).toBe(true);
    expect(removed.wasCurrent).toBe(true);
    expect(removed.state.customModels).toHaveLength(0);
    expect(removed.state.currentModel).toEqual({ source: 'builtin', id: 'builtin-fast' });
    expect(sessionOf(removed.state).messages.at(-1)).toMatchObject({
      role: 'system',
      text: '已删除自有模型，回退到 YAI 极速，上下文保留',
    });
    expect(sessionOf(removed.state).messages.some((m) => m.text === '用自有模型聊聊')).toBe(true);

    // 非当前模型删除不改变当前模型
    state = addCustomModel(removed.state, { ...customMeta, id: 'custom-2' });
    const notCurrent = deleteCustomModel(state, 'custom-2');
    expect(notCurrent.wasCurrent).toBe(false);
    expect(notCurrent.state.currentModel).toEqual({ source: 'builtin', id: 'builtin-fast' });
  });

  it('strips apiKey from custom model metadata and persisted/exported payloads', () => {
    let state = stateWithIds();
    const unsafe = { ...customMeta, apiKey: 'sk-secret-should-not-persist' } as CustomModelMeta;
    state = addCustomModel(state, unsafe, { makeCurrent: true });
    expect('apiKey' in state.customModels[0]!).toBe(false);
    expect(JSON.stringify(state)).not.toContain('sk-secret-should-not-persist');

    // 模拟旧存档中夹带 apiKey / 未知字段 / 流式态
    const raw = {
      ...state,
      customModels: [{ ...customMeta, apiKey: 'sk-secret-should-not-persist', evil: true }],
      sessions: {
        ...state.sessions,
        general: [
          {
            ...sessionOf(state),
            messages: [
              { id: 'u1', role: 'user', text: 'hi', createdAt: FIXED_NOW().toISOString(), apiKey: 'sk-x' },
              {
                id: 'a1',
                role: 'assistant',
                text: 'partial',
                status: 'streaming',
                modelRef: { source: 'builtin', id: 'builtin-fast' },
                modelName: 'YAI 极速',
                modelSource: 'builtin',
                createdAt: FIXED_NOW().toISOString(),
                extra: 'drop-me',
              },
            ],
          },
        ],
      },
    };
    const normalized = normalizeState(raw, { now: FIXED_NOW, idFactory: sequentialIds() });
    expect(JSON.stringify(normalized)).not.toContain('apiKey');
    expect(JSON.stringify(normalized)).not.toContain('sk-secret');
    expect(JSON.stringify(normalized)).not.toContain('drop-me');
    const msg = normalized.sessions.general[0]!.messages[1]!;
    expect(msg.status).toBe('stopped');
    expect(msg.finishReason).toBe('stopped');
    expect(JSON.parse(serializeStateForStorage(state as never))).toBeTruthy();
  });

  it('normalizes persisted state while repairing current session / model references', () => {
    const raw = {
      currentModel: { source: 'custom', id: 'gone' },
      currentAgent: 'writing',
      customModels: [{ ...customMeta, id: 'c1' }],
      sessions: {
        general: [],
        research: [{ id: 'r1', agentId: 'research', title: ' ', messages: [], documents: [] }],
        document: [
          {
            id: 'd1',
            agentId: 'document',
            title: '文档会话',
            messages: [],
            documents: [
              { id: 'doc1', name: 'a.pdf', status: 'ready', sizeBytes: 10, mime: 'application/pdf' },
              { id: 'doc1', name: 'duplicate.pdf', status: 'ready', sizeBytes: 10, mime: 'application/pdf' },
            ],
          },
        ],
      },
      currentSessionId: { general: 'missing', research: 'missing', document: 'd1' },
      webSearch: { general: false, research: false, document: true },
    };
    const state = normalizeState(raw, { now: FIXED_NOW, idFactory: sequentialIds() });
    expect(state.currentModel).toEqual({ source: 'builtin', id: 'builtin-fast' });
    expect(state.currentAgent).toBe('general');
    expect(state.sessions.general).toHaveLength(1);
    expect(state.currentSessionId.general).toBe(state.sessions.general[0]!.id);
    expect(state.currentSessionId.research).toBe('r1');
    expect(state.sessions.document[0]!.documents).toHaveLength(1);
    expect(state.webSearch).toEqual({ general: false, research: true, document: false });
  });

  it('supports multiple sessions per agent: create, switch, clear, server binding reset', () => {
    let state = stateWithIds();
    const first = sessionOf(state);
    state = appendUserMessage(state, first.id, { text: '第一段对话' }, { now: FIXED_NOW }).state;
    const created = createSession(state, 'general', { now: FIXED_NOW, idFactory: () => 's_general_2' });
    state = created.state;
    expect(sessionOf(state).id).toBe('s_general_2');
    expect(sessionOf(state).messages).toHaveLength(0);
    expect(state.sessions.general).toHaveLength(2);
    state = switchSession(state, 'general', first.id);
    expect(sessionOf(state).id).toBe(first.id);
    expect(sessionOf(state).messages).toHaveLength(1);

    state = applyStreamEvent(state, first.id, 'noop', {
      type: 'message.started',
      messageId: 'm1',
      sessionId: 'srv_1',
      agentId: 'general',
      modelId: 'builtin-fast',
      createdAt: FIXED_NOW().toISOString(),
    });
    // 不存在的消息 id 不会破坏状态
    expect(state.sessions.general.find((s) => s.id === first.id)?.serverSessionId).toBe('srv_1');
    state = clearServerSessionBindings(state);
    expect(state.sessions.general.find((s) => s.id === first.id)?.serverSessionId).toBeUndefined();

    state = clearSessionMessages(state, first.id, { now: FIXED_NOW });
    expect(sessionOf(state).messages).toHaveLength(0);
    expect(sessionOf(state).title).toBe('新会话');
  });

  it('tracks session documents and web search preferences', () => {
    let state = stateWithIds();
    const session = sessionOf(state);
    const doc = {
      id: 'att-1',
      name: 'report.pdf',
      mime: 'application/pdf',
      sizeBytes: 1024,
      status: 'ready' as const,
      sessionId: null,
      pageCount: 3,
      chunkCount: 5,
      error: null,
      createdAt: FIXED_NOW().toISOString(),
      updatedAt: FIXED_NOW().toISOString(),
    };
    state = attachDocument(state, session.id, doc);
    state = attachDocument(state, session.id, { ...doc, status: 'failed', error: '解析失败' });
    expect(getSession(state, session.id)!.documents).toHaveLength(1);
    expect(getSession(state, session.id)!.documents[0]!.status).toBe('failed');
    state = removeDocument(state, session.id, 'att-1');
    expect(getSession(state, session.id)!.documents).toHaveLength(0);

    state = setWebSearchEnabled(state, 'general', false);
    expect(state.webSearch.general).toBe(false);
    state = setWebSearchEnabled(state, 'research', false);
    expect(state.webSearch.research).toBe(true);
  });

  it('builds strict chat history for builtin and BYOK (no system notes / empty / streaming placeholders)', () => {
    let state = stateWithIds();
    const session = sessionOf(state);
    const sent = appendUserMessage(state, session.id, { text: '第一问' }, { now: FIXED_NOW }).state;
    state = appendSystemNote(sent, session.id, '已切换到 YAI 深度，上下文保留', { now: FIXED_NOW });
    const assistant = beginAssistantMessage(state, session.id, { modelRef: { source: 'builtin', id: 'builtin-deep' } }, { now: FIXED_NOW });
    state = appendMessageDelta(assistant.state, session.id, assistant.messageId, '第一答');
    state = finishAssistantMessage(state, session.id, assistant.messageId, { finishReason: 'stop' });
    const secondUser = appendUserMessage(state, session.id, { text: '   ' }, { now: FIXED_NOW }).state;

    const history = buildChatHistory(secondUser, session.id);
    expect(history).toEqual([
      { role: 'user', content: '第一问' },
      { role: 'assistant', content: '第一答' },
    ]);
    expect(buildByokHistory(secondUser, session.id)).toEqual(history);
    expect(buildChatHistory(secondUser, session.id, { excludeMessageId: assistant.messageId })).toEqual([
      { role: 'user', content: '第一问' },
    ]);
  });

  it('marks local validation failures as error without deducting quota', () => {
    let state = setQuota(stateWithIds(), quota);
    const sent = sendUser(state, '本地校验失败');
    state = failAssistantMessage(
      sent.state,
      sent.sessionId,
      sent.assistantId,
      { code: 'VALIDATION', message: '请先修正模型配置', retryable: false, actions: ['edit_config'] },
      { now: FIXED_NOW },
    );
    const msg = getSession(state, sent.sessionId)!.messages.find((m) => m.id === sent.assistantId)!;
    expect(msg.status).toBe('error');
    expect(msg.error?.actions).toEqual(['edit_config']);
    expect(state.quota).toEqual(quota);
  });

  it('builds a data export bundle without plaintext keys and includes artifacts', () => {
    let state = setQuota(stateWithIds(), quota);
    state = addCustomModel(state, { ...customMeta, apiKey: 'sk-export-secret' } as CustomModelMeta, { makeCurrent: true });
    const sent = sendUser(state, '导出测试');
    state = appendMessageDelta(sent.state, sent.sessionId, sent.assistantId, '回答');
    state = applyStreamEvent(state, sent.sessionId, sent.assistantId, {
      type: 'artifact',
      artifact: { id: 'art-9', title: '简报', format: 'md', fileName: 'brief.md', content: '# 正文' },
    });
    state = finishAssistantMessage(state, sent.sessionId, sent.assistantId, { finishReason: 'stop' }, { now: FIXED_NOW });

    const bundle = buildExportBundle(
      state,
      { id: 'usr-1', plan: 'free', phone: '+8613800000000', email: null },
      '2026-12-25T11:00:00.000Z',
    );
    expect(bundle.format).toBe('yai-agent-export');
    expect(bundle.account?.id).toBe('usr-1');
    expect(bundle.customModels).toHaveLength(1);
    expect('apiKey' in bundle.customModels[0]!).toBe(false);
    expect(bundle.sessions).toHaveLength(3);
    const exported = bundle.sessions.flatMap((session) => session.messages).find((m) => m.artifact?.id === 'art-9');
    expect(exported?.artifact?.content).toBe('# 正文');
    const json = serializeExportBundle(bundle);
    expect(json).not.toContain('sk-export-secret');
    expect(json).not.toContain('apiKey');

    const markdown = buildConversationMarkdown(getSession(state, sent.sessionId)!);
    expect(markdown).toContain('# 导出测试');
    expect(markdown).toContain('## 用户');
    expect(markdown).toContain('## 助手');
    expect(markdown).toContain('产物：简报');
    expect(markdown).not.toContain('sk-export-secret');
  });

  it('parses quota error details and keeps quota snapshots consistent', () => {
    expect(quotaPercent(null)).toBe(0);
    expect(quotaPercent(quota)).toBe(70);
    expect(quotaPercent({ ...quota, remaining: 0 })).toBe(0);
    const updated = applyRemainingToQuota(quota, 15);
    expect(updated).toMatchObject({ remaining: 15, used: 85, state: 'low' });
    expect(applyRemainingToQuota(quota, -5)?.remaining).toBe(0);
    expect(applyRemainingToQuota(quota, 500)).toMatchObject({ remaining: 100, used: 0, state: 'ok' });
    expect(applyRemainingToQuota(null, 10)).toBeNull();

    expect(parseQuotaErrorDetails({ plan: 'free', remaining: 5, estimate: { min: 6, max: 12 } })).toEqual({
      plan: 'free',
      remaining: 5,
      estimate: { min: 6, max: 12 },
    });
    expect(parseQuotaErrorDetails({ plan: 'invalid', remaining: -1 })).toEqual({ remaining: 0 });
    expect(parseQuotaErrorDetails(null)).toEqual({});
    expect(
      quotaConfirmMessage({ modelName: 'YAI 深度', estimate: { min: 6, max: 12 }, remaining: 8 }),
    ).toContain('6–12 点');
    expect(
      quotaConfirmMessage({ modelName: 'YAI 深度', estimate: { min: 6, max: 12 }, remaining: 8 }),
    ).toContain('当前剩余 8 点');
  });

  it('validates picked document type and size before upload', () => {
    expect(validatePickedDocument({ name: 'report.PDF', mimeType: 'application/pdf', sizeBytes: 1024 })).toEqual({
      ok: true,
      extension: 'pdf',
      mime: 'application/pdf',
    });
    expect(
      validatePickedDocument({
        name: 'notes.docx',
        mimeType: 'application/octet-stream',
        sizeBytes: 2048,
      }),
    ).toEqual({
      ok: true,
      extension: 'docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(validatePickedDocument({ name: 'run.exe', mimeType: 'application/octet-stream', sizeBytes: 1 }).ok).toBe(false);
    expect(
      validatePickedDocument({ name: 'big.pdf', mimeType: 'application/pdf', sizeBytes: 20 * 1024 * 1024 + 1 }),
    ).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' });
    expect(validatePickedDocument({ name: 'a.txt', mimeType: 'application/pdf', sizeBytes: 10 })).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_FILE_TYPE',
    });
    expect(validatePickedDocument({ name: 'empty.txt', mimeType: 'text/plain', sizeBytes: 0 }).ok).toBe(false);
  });

  it('validates auth session persistence shape', () => {
    const session: AuthSessionResponse = {
      token: 'access-token-123456',
      tokenType: 'Bearer',
      expiresAt: '2026-12-25T12:00:00.000Z',
      refreshToken: 'refresh-token-123456',
      refreshExpiresAt: '2027-01-24T10:00:00.000Z',
      user: { id: 'usr_1', plan: 'free', phone: '+8613800000000', email: null },
    };
    const serialized = serializeAuthSession(session);
    expect(parseAuthSession(serialized)).toEqual(session);
    expect(parseAuthSession('not-json')).toBeNull();
    expect(parseAuthSession(JSON.stringify({ ...session, tokenType: 'Basic' }))).toBeNull();
    expect(parseAuthSession(JSON.stringify({ ...session, refreshToken: 'short' }))).toBeNull();
    expect(parseAuthSession(JSON.stringify({ ...session, user: { id: 'x', plan: 'gold' } }))).toBeNull();
    expect(isSessionExpiredLocally(session, new Date('2026-12-25T10:00:00Z').getTime())).toBe(false);
    expect(isSessionExpiredLocally(session, new Date('2027-02-01T00:00:00Z').getTime())).toBe(true);
  });

  it('parses guest trial sessions and enforces one chat / expiry locally', () => {
    const guest = {
      guestToken: 'gst_guest-token-123456',
      tokenType: 'Guest' as const,
      expiresAt: '2026-12-25T12:00:00.000Z',
      remainingChats: 1,
    };
    const serialized = serializeGuestSession(guest);
    expect(parseGuestSession(serialized)).toEqual(guest);
    expect(parseGuestSession('not-json')).toBeNull();
    expect(parseGuestSession(JSON.stringify({ ...guest, guestToken: 'nope' }))).toBeNull();
    expect(parseGuestSession(JSON.stringify({ ...guest, tokenType: 'Bearer' }))).toBeNull();
    expect(guestSessionAvailable(guest, new Date('2026-12-25T10:00:00Z').getTime())).toBe(true);
    expect(guestSessionAvailable({ ...guest, remainingChats: 0 }, new Date('2026-12-25T10:00:00Z').getTime())).toBe(false);
    expect(guestSessionAvailable(guest, new Date('2026-12-25T12:00:01Z').getTime())).toBe(false);
    expect(guestSessionAvailable(null)).toBe(false);
  });

  it('builds mock IAP purchases with monthly / yearly durations and whitelist parsing', () => {
    expect(mockPurchaseDurationSeconds('yai.pro.monthly')).toBe(30 * 24 * 60 * 60);
    expect(mockPurchaseDurationSeconds('yai.pro.yearly')).toBe(365 * 24 * 60 * 60);
    expect(iapProductLabel('yai.pro.monthly')).toContain('月付');
    expect(iapProductLabel('yai.pro.yearly')).toContain('年付');

    const fixedNow = new Date('2026-12-25T10:00:00.000Z').getTime();
    const payload = buildMockPurchasePayload({
      productId: 'yai.pro.monthly',
      originalTransactionId: 'mock-orig-1',
      now: fixedNow,
    });
    expect(payload).toMatchObject({
      productId: 'yai.pro.monthly',
      originalTransactionId: 'mock-orig-1',
      status: 'active',
    });
    expect(new Date(payload.expiresAt ?? 0).getTime()).toBe(fixedNow + 30 * 24 * 60 * 60 * 1000);

    const parsed = parseMockPurchases(JSON.stringify([{ ...payload, apiKey: 'should-drop' }, { bad: true }]));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual(payload);
    expect(parseMockPurchases('not-json')).toEqual([]);
    expect(parseMockPurchases(JSON.stringify({ purchases: [payload] }))).toEqual([]);

    expect(
      entitlementExpiryText({
        plan: 'pro',
        active: true,
        provider: 'apple',
        originalTransactionId: 'orig',
        status: 'active',
        expiresAt: '2027-01-24T10:00:00.000Z',
      }),
    ).toContain('有效期至');
    expect(
      entitlementExpiryText({ plan: 'free', active: false, provider: null, originalTransactionId: null, status: null, expiresAt: null }),
    ).toBe('');
  });

  it('formats utility strings', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
    expect(truncate('abcdefghij', 5)).toBe('abcd…');
    const now = new Date('2026-12-25T10:00:00.000Z').getTime();
    expect(formatRelativeTime('2026-12-25T09:59:40.000Z', now)).toBe('刚刚');
    expect(formatRelativeTime('2026-12-25T09:50:00.000Z', now)).toBe('10 分钟前');
    expect(formatRelativeTime('2026-12-25T07:00:00.000Z', now)).toBe('3 小时前');
  });
});
