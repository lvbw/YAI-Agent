import { describe, expect, it } from 'vitest';
import type { QuotaLedgerEntry, SessionMessage, SessionSummary, Source } from '@yai/shared';
import { ledgerDeltaText, ledgerMetaSummary, ledgerReasonLabel, ledgerReasonTone } from '../src/core/ledger';
import {
  buildShareRequestForMessage,
  buildShareRequestFromSession,
  shareIsActive,
  shareLifecycleText,
  shareStatusLabel,
  shareStatusTone,
} from '../src/core/shares';
import {
  appendMessageDelta,
  appendSystemNote,
  appendUserMessage,
  applyStreamEvent,
  beginAssistantMessage,
  createInitialState,
  finishAssistantMessage,
  getCurrentSession,
  getSession,
  normalizeState,
  setSessionServerSessionId,
} from '../src/core/state';
import {
  createHistorySyncState,
  historySyncStatusText,
  mergeRemoteHistory,
  type RemoteSessionBundle,
} from '../src/core/sync';
import type { ChatMessageItem, ConversationSession } from '../src/core/types';

function sequentialIds() {
  let n = 0;
  return (prefix: string) => `${prefix}_${++n}`;
}

function at(iso: string) {
  return () => new Date(iso);
}

function remoteMessage(overrides: Partial<SessionMessage> & Pick<SessionMessage, 'id' | 'role' | 'content' | 'createdAt'>): SessionMessage {
  return {
    sessionId: 'srv-s1',
    modelSource: null,
    modelLabel: null,
    steps: null,
    sources: null,
    artifactId: null,
    usage: null,
    finishReason: null,
    ...overrides,
  };
}

function remoteSession(id: string, agentId: SessionSummary['agentId'], title: string | null, createdAt: string, updatedAt: string): SessionSummary {
  return { id, agentId, title, createdAt, updatedAt };
}

function buildLocalGeneralState() {
  let state = createInitialState({ now: at('2026-12-25T09:00:00.000Z'), idFactory: sequentialIds() });
  const session = getCurrentSession(state);
  state = setSessionServerSessionId(state, session.id, 'srv-s1');

  state = appendUserMessage(
    state,
    session.id,
    { text: '第一问', attachmentIds: ['att-1'] },
    { now: at('2026-12-25T10:00:00.000Z'), idFactory: () => 'u_local_1' },
  ).state;
  const assistant = beginAssistantMessage(
    state,
    session.id,
    { modelRef: { source: 'builtin', id: 'builtin-fast' }, modelName: 'YAI 极速', modelSource: 'builtin' },
    { now: at('2026-12-25T10:00:01.000Z'), idFactory: () => 'a_local_1' },
  );
  state = assistant.state;
  state = applyStreamEvent(state, session.id, assistant.messageId, {
    type: 'message.started',
    messageId: 'm-a1',
    sessionId: 'srv-s1',
    agentId: 'general',
    modelId: 'builtin-fast',
    createdAt: '2026-12-25T10:00:01.000Z',
  });
  state = applyStreamEvent(state, session.id, assistant.messageId, { type: 'delta', text: '第一问的回答' });
  state = applyStreamEvent(state, session.id, assistant.messageId, {
    type: 'artifact',
    artifact: { id: 'art-srv', title: '本地缓存产物', format: 'md', fileName: 'local.md', content: '# 本地内容' },
  });
  state = applyStreamEvent(state, session.id, assistant.messageId, {
    type: 'done',
    messageId: 'm-a1',
    finishReason: 'stop',
  });

  // 系统提示与 BYOK 对话只存在本机，跨设备合并必须保留
  state = appendSystemNote(state, session.id, '已切换到 YAI 深度，上下文保留', {
    now: at('2026-12-25T10:01:00.000Z'),
    idFactory: () => 'sys_local_1',
  });
  state = appendUserMessage(state, session.id, { text: '本机自有模型问题' }, {
    now: at('2026-12-25T10:02:00.000Z'),
    idFactory: () => 'u_local_2',
  }).state;
  const byok = beginAssistantMessage(
    state,
    session.id,
    { modelRef: { source: 'custom', id: 'custom-1' }, modelName: '我的 DeepSeek', modelSource: 'custom' },
    { now: at('2026-12-25T10:02:01.000Z'), idFactory: () => 'a_local_2' },
  );
  state = appendMessageDelta(byok.state, session.id, byok.messageId, '本机自有模型回答');
  state = finishAssistantMessage(state, session.id, byok.messageId, { finishReason: 'stop' }, {
    now: at('2026-12-25T10:02:02.000Z'),
  });
  return { state, sessionId: session.id };
}

function buildRemoteBundles(): RemoteSessionBundle[] {
  return [
    {
      session: remoteSession('srv-s1', 'general', '云端标题', '2026-12-25T09:59:00.000Z', '2026-12-25T10:05:01.000Z'),
      messages: [
        remoteMessage({
          id: 'm-u1',
          role: 'user',
          content: '第一问',
          createdAt: '2026-12-25T10:00:00.000Z',
        }),
        remoteMessage({
          id: 'm-a1',
          role: 'assistant',
          content: '第一问的回答',
          createdAt: '2026-12-25T10:00:01.000Z',
          modelSource: 'builtin',
          modelLabel: 'YAI 极速',
          steps: [{ id: 'plan', title: '拆解问题', status: 'done' }],
          sources: [{ id: 's1', title: '来源一', domain: 'example.com', url: 'https://example.com' }],
          artifactId: 'art-srv',
          usage: {
            modelId: 'builtin-fast',
            modelName: 'YAI 极速',
            source: 'builtin',
            quotaCharged: 2,
            quotaRemaining: 68,
          },
          finishReason: 'stop',
        }),
        remoteMessage({
          id: 'm-u2',
          role: 'user',
          content: '另一台设备的问题',
          createdAt: '2026-12-25T10:05:00.000Z',
        }),
        remoteMessage({
          id: 'm-a2',
          role: 'assistant',
          content: '另一台设备的回答',
          createdAt: '2026-12-25T10:05:01.000Z',
          modelSource: 'builtin',
          modelLabel: 'YAI 深度',
          usage: {
            modelId: 'builtin-deep',
            modelName: 'YAI 深度',
            source: 'builtin',
            quotaCharged: 8,
          },
          finishReason: 'stop',
        }),
      ],
    },
    {
      session: remoteSession('srv-r1', 'research', '跨设备调研', '2026-12-25T11:00:00.000Z', '2026-12-25T11:00:02.000Z'),
      messages: [
        remoteMessage({
          id: 'm-r-u',
          role: 'user',
          content: '调研主题',
          createdAt: '2026-12-25T11:00:01.000Z',
          sessionId: 'srv-r1',
        }),
        remoteMessage({
          id: 'm-r-a',
          role: 'assistant',
          content: '调研报告',
          createdAt: '2026-12-25T11:00:02.000Z',
          sessionId: 'srv-r1',
          modelSource: 'builtin',
          modelLabel: 'YAI 深度',
          finishReason: 'stop',
        }),
      ],
    },
  ];
}

describe('cross-device history merge', () => {
  it('merges remote sessions/messages across devices without duplicating or dropping local-only content', () => {
    const { state: local, sessionId } = buildLocalGeneralState();
    const localSession = getSession(local, sessionId)!;
    expect(localSession.messages).toHaveLength(5);

    const bundles = buildRemoteBundles();
    const merged = mergeRemoteHistory(local, bundles);
    expect(merged.stats).toEqual({
      remoteSessions: 2,
      addedSessions: 1,
      updatedSessions: 1,
      addedMessages: 4,
      updatedMessages: 2,
      skippedSessions: 0,
    });

    const session = getSession(merged.state, sessionId)!;
    expect(session.serverSessionId).toBe('srv-s1');
    expect(session.title).toBe('第一问');
    expect(session.messages).toHaveLength(7);
    expect(session.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'system',
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    // 本地消息保持原 id，且不丢失附件与本机 BYOK / 系统提示
    const matchedUser = session.messages.find((message) => message.id === 'u_local_1')!;
    expect(matchedUser).toMatchObject({ role: 'user', text: '第一问', attachmentIds: ['att-1'] });
    const matchedAssistant = session.messages.find((message) => message.id === 'a_local_1')!;
    expect(matchedAssistant).toMatchObject({
      serverMessageId: 'm-a1',
      text: '第一问的回答',
      finishReason: 'stop',
      status: 'done',
      modelName: 'YAI 极速',
      modelSource: 'builtin',
      modelRef: { source: 'builtin', id: 'builtin-fast' },
      artifactId: 'art-srv',
    });
    expect(matchedAssistant.steps).toEqual([{ id: 'plan', title: '拆解问题', status: 'done' }]);
    expect(matchedAssistant.sources?.[0]?.url).toBe('https://example.com');
    expect(matchedAssistant.usage?.quotaCharged).toBe(2);
    // 远端只有 artifactId 时保留本机已有产物内容
    expect(matchedAssistant.artifact?.content).toBe('# 本地内容');

    const system = session.messages.find((message) => message.id === 'sys_local_1')!;
    expect(system.text).toContain('已切换到 YAI 深度');
    const byokAssistant = session.messages.find((message) => message.id === 'a_local_2')!;
    expect(byokAssistant).toMatchObject({ modelSource: 'custom', text: '本机自有模型回答' });

    // 远端新增的跨设备消息按时间插入且只出现一次
    const newUser = session.messages.find((message) => message.id === 'm-u2')!;
    const newAssistant = session.messages.find((message) => message.id === 'm-a2')!;
    expect(newUser.text).toBe('另一台设备的问题');
    expect(newAssistant).toMatchObject({
      text: '另一台设备的回答',
      serverMessageId: 'm-a2',
      modelName: 'YAI 深度',
      modelRef: { source: 'builtin', id: 'builtin-deep' },
      status: 'done',
    });
    expect(session.messages.filter((message) => message.text === '第一问')).toHaveLength(1);
    expect(session.messages.filter((message) => message.text === '第一问的回答')).toHaveLength(1);
    expect(session.updatedAt).toBe('2026-12-25T10:05:01.000Z');

    // 其他设备的会话被加入对应智能体列表，当前会话指针不被打断
    const researchRemote = merged.state.sessions.research.find((item) => item.id === 'srv-r1')!;
    expect(researchRemote).toMatchObject({
      agentId: 'research',
      serverSessionId: 'srv-r1',
      title: '跨设备调研',
    });
    expect(researchRemote.messages.map((message) => message.text)).toEqual(['调研主题', '调研报告']);
    expect(merged.state.sessions.research[0]!.id).toBe('srv-r1');
    expect(merged.state.currentSessionId.general).toBe(sessionId);
    expect(merged.state.currentSessionId.research).not.toBe('srv-r1');
  });

  it('is idempotent on repeated pulls and upgrades a local streaming placeholder by server message id', () => {
    const { state: local } = buildLocalGeneralState();
    const first = mergeRemoteHistory(local, buildRemoteBundles());
    const second = mergeRemoteHistory(first.state, buildRemoteBundles());
    expect(second.stats).toMatchObject({
      addedSessions: 0,
      updatedSessions: 2,
      addedMessages: 0,
      updatedMessages: 6,
    });
    expect(second.state.sessions.general.find((item) => item.serverSessionId === 'srv-s1')?.messages).toHaveLength(7);
    expect(getSession(second.state, 'srv-r1')?.messages).toHaveLength(2);

    // 本地流式 / 停止占位与远端同一 serverMessageId 合并为一条，保留本地 id
    let state = createInitialState({ now: at('2026-12-25T09:00:00.000Z'), idFactory: sequentialIds() });
    const session = getCurrentSession(state);
    state = setSessionServerSessionId(state, session.id, 'srv-x');
    state = appendUserMessage(state, session.id, { text: '问题' }, {
      now: at('2026-12-25T12:00:00.000Z'),
      idFactory: () => 'u_x',
    }).state;
    const localAssistant = beginAssistantMessage(
      state,
      session.id,
      { modelRef: { source: 'builtin', id: 'builtin-fast' }, modelSource: 'builtin' },
      { now: at('2026-12-25T12:00:01.000Z'), idFactory: () => 'a_x' },
    );
    state = applyStreamEvent(localAssistant.state, session.id, localAssistant.messageId, {
      type: 'message.started',
      messageId: 'm-ax',
      sessionId: 'srv-x',
      agentId: 'general',
      modelId: 'builtin-fast',
      createdAt: '2026-12-25T12:00:01.000Z',
    });
    state = appendMessageDelta(state, session.id, localAssistant.messageId, '部分');
    state = finishAssistantMessage(state, session.id, localAssistant.messageId, { finishReason: 'stopped' });

    const merged = mergeRemoteHistory(state, [
      {
        session: remoteSession('srv-x', 'general', null, '2026-12-25T11:59:00.000Z', '2026-12-25T12:00:02.000Z'),
        messages: [
          remoteMessage({ id: 'm-ux', role: 'user', content: '问题', createdAt: '2026-12-25T12:00:00.000Z', sessionId: 'srv-x' }),
          remoteMessage({
            id: 'm-ax',
            role: 'assistant',
            content: '完整回答',
            createdAt: '2026-12-25T12:00:02.000Z',
            sessionId: 'srv-x',
            modelSource: 'builtin',
            modelLabel: 'YAI 极速',
            finishReason: 'stop',
          }),
        ],
      },
    ]);
    expect(merged.stats).toMatchObject({ addedMessages: 0, updatedMessages: 2 });
    const mergedSession = getSession(merged.state, session.id)!;
    expect(mergedSession.messages).toHaveLength(2);
    expect(mergedSession.messages[1]).toMatchObject({
      id: 'a_x',
      serverMessageId: 'm-ax',
      text: '完整回答',
      status: 'done',
      finishReason: 'stop',
    });
  });

  it('handles empty remote lists, invalid agent ids and sync status copy', () => {
    const { state } = buildLocalGeneralState();
    const untouched = mergeRemoteHistory(state, []);
    expect(untouched.state).toBe(state);
    expect(untouched.stats).toMatchObject({ remoteSessions: 0, addedSessions: 0, addedMessages: 0 });

    const invalid = mergeRemoteHistory(state, [
      {
        session: { ...remoteSession('bad', 'general', 'bad', '2026-12-25T10:00:00.000Z', '2026-12-25T10:00:00.000Z'), agentId: 'writing' as never },
        messages: [],
      },
    ]);
    expect(invalid.stats).toMatchObject({ skippedSessions: 1, addedSessions: 0 });
    expect(invalid.state).toBe(state);

    const empty = createHistorySyncState();
    expect(historySyncStatusText(empty, false)).toContain('登录后');
    expect(historySyncStatusText(empty, true)).toContain('尚未同步');
    expect(historySyncStatusText({ ...empty, status: 'loading' }, true)).toContain('正在同步');
    expect(historySyncStatusText({ ...empty, status: 'error', error: '网络超时' }, true)).toBe('网络超时');
    expect(historySyncStatusText({ ...empty, status: 'success', remoteSessions: 0 }, true)).toContain('云端暂无会话');
    expect(
      historySyncStatusText(
        {
          ...empty,
          status: 'success',
          remoteSessions: 2,
          addedSessions: 1,
          updatedSessions: 1,
          addedMessages: 3,
        },
        true,
      ),
    ).toBe('已同步 2 个云端会话（新增 1，合并 1，新增 3 条消息）');
  });

  it('inserts an older history page before existing messages and stays idempotent when re-fetched', () => {
    const { state: local, sessionId } = buildLocalGeneralState();
    const olderPage: RemoteSessionBundle[] = [
      {
        session: remoteSession('srv-s1', 'general', null, '2026-12-25T09:59:00.000Z', '2026-12-25T10:05:01.000Z'),
        messages: [
          remoteMessage({
            id: 'm-old-u',
            role: 'user',
            content: '更早的问题',
            createdAt: '2026-12-25T09:30:00.000Z',
          }),
          remoteMessage({
            id: 'm-old-a',
            role: 'assistant',
            content: '更早的回答',
            createdAt: '2026-12-25T09:30:01.000Z',
            modelSource: 'builtin',
            modelLabel: 'YAI 极速',
            finishReason: 'stop',
          }),
        ],
      },
    ];
    const first = mergeRemoteHistory(local, olderPage);
    const session = getSession(first.state, sessionId)!;
    expect(session.messages.map((message) => message.id).slice(0, 2)).toEqual(['m-old-u', 'm-old-a']);
    expect(session.messages.find((message) => message.id === 'u_local_1')?.text).toBe('第一问');
    expect(first.stats).toMatchObject({ addedMessages: 2, updatedSessions: 1 });

    const second = mergeRemoteHistory(first.state, olderPage);
    expect(second.stats).toMatchObject({ addedMessages: 0, updatedMessages: 2 });
    expect(getSession(second.state, sessionId)!.messages).toHaveLength(session.messages.length);
  });

  it('keeps artifactId in normalized local state without allowing unknown / secret fields', () => {
    const raw = {
      sessions: {
        general: [
          {
            id: 's1',
            agentId: 'general',
            title: '历史',
            createdAt: '2026-12-25T10:00:00.000Z',
            updatedAt: '2026-12-25T10:00:00.000Z',
            messages: [
              {
                id: 'a1',
                role: 'assistant',
                text: '回答',
                createdAt: '2026-12-25T10:00:00.000Z',
                artifactId: 'art-1',
                apiKey: 'sk-should-not-persist',
              },
            ],
            documents: [],
          },
        ],
      },
    };
    const normalized = normalizeState(raw, { now: at('2026-12-25T10:00:00.000Z'), idFactory: sequentialIds() });
    expect(normalized.sessions.general[0]!.messages[0]!.artifactId).toBe('art-1');
    expect(JSON.stringify(normalized)).not.toContain('apiKey');
    expect(JSON.stringify(normalized)).not.toContain('sk-should-not-persist');
  });
});

describe('quota ledger helpers', () => {
  const baseEntry: QuotaLedgerEntry = {
    id: 'l1',
    delta: 0,
    reason: 'estimate',
    refId: null,
    meta: null,
    periodStart: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-25T10:00:00.000Z',
  };

  it('formats reason labels, tones, delta and meta summaries', () => {
    expect(ledgerReasonLabel('estimate')).toBe('发送前预估');
    expect(ledgerReasonLabel('charge')).toBe('完成实扣');
    expect(ledgerReasonLabel('stop')).toBe('停止生成扣费');
    expect(ledgerReasonLabel('failure')).toBe('失败未扣费');
    expect(ledgerReasonLabel('adjust')).toBe('套餐额度调整');
    expect(ledgerReasonLabel('refund')).toBe('额度退回');
    expect(ledgerReasonTone('charge')).toBe('primary');
    expect(ledgerReasonTone('stop')).toBe('amber');
    expect(ledgerReasonTone('failure')).toBe('danger');
    expect(ledgerReasonTone('adjust')).toBe('blue');
    expect(ledgerReasonTone('estimate')).toBe('neutral');

    expect(ledgerDeltaText(3)).toBe('已用 +3 点');
    expect(ledgerDeltaText(0)).toBe('0 点');
    expect(ledgerDeltaText(-2)).toBe('已用 -2 点');
    expect(ledgerDeltaText(Number.NaN)).toBe('0 点');

    expect(
      ledgerMetaSummary({
        ...baseEntry,
        meta: { modelId: 'builtin-deep', estimate: { min: 6, max: 12 }, plan: 'free', remaining: 50 },
      }),
    ).toBe('YAI 深度 · 预估 6–12 点');
    expect(
      ledgerMetaSummary({ ...baseEntry, reason: 'adjust', meta: { plan: 'pro', total: 1200 } }),
    ).toMatch(/Pro 套餐 · 额度 1,?200 点/);
    expect(
      ledgerMetaSummary({ ...baseEntry, reason: 'failure', meta: { errorCode: 'UPSTREAM_ERROR' } }),
    ).toBe('失败原因：UPSTREAM_ERROR');
    expect(ledgerMetaSummary({ ...baseEntry, reason: 'failure' })).toBe('失败不扣额度');
    expect(ledgerMetaSummary({ ...baseEntry, reason: 'stop' })).toBe('按已产生内容扣费');
    expect(ledgerMetaSummary({ ...baseEntry, reason: 'charge', refId: 'm1' })).toBe('按实际消耗扣费');
    expect(ledgerMetaSummary({ ...baseEntry, reason: 'refund' })).toBe('额度已退回');
  });
});

describe('share management helpers', () => {
  it('formats status labels, tones and lifecycle copy', () => {
    expect(shareStatusLabel('active')).toBe('有效');
    expect(shareStatusLabel('revoked')).toBe('已撤销');
    expect(shareStatusLabel('expired')).toBe('已过期');
    expect(shareStatusTone('active')).toBe('primary');
    expect(shareStatusTone('revoked')).toBe('danger');
    expect(shareStatusTone('expired')).toBe('amber');
    expect(shareIsActive('active')).toBe(true);
    expect(shareIsActive('revoked')).toBe(false);
    expect(shareLifecycleText({ status: 'active', expiresAt: null, revokedAt: null })).toContain('长期有效');
    expect(shareLifecycleText({ status: 'revoked', expiresAt: null, revokedAt: '2026-12-25T10:00:00.000Z' })).toContain('撤销于');
    expect(shareLifecycleText({ status: 'expired', expiresAt: '2026-12-25T10:00:00.000Z', revokedAt: null })).toContain('过期于');
  });

  it('builds a strict whitelist share request from a conversation without secrets or system notes', () => {
    const sourceA: Source = { id: 's1', title: '来源一', domain: 'example.com', url: 'https://example.com' };
    const messageWithSecret = {
      id: 'a1',
      role: 'assistant',
      text: '  回答内容  ',
      createdAt: '2026-12-25T10:00:01.000Z',
      modelName: 'YAI 极速',
      sources: [sourceA, sourceA, { id: 's2', title: '来源二', page: 2, quote: '原文' }],
      artifact: { id: 'art-1', title: '报告', format: 'md', fileName: 'report.md', content: '# 报告' },
      apiKey: 'sk-share-secret',
    } as unknown as ChatMessageItem;
    const session: ConversationSession = {
      id: 'local-1',
      agentId: 'general',
      title: '新会话',
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:01.000Z',
      serverSessionId: 'srv-1',
      messages: [
        { id: 'u1', role: 'user', text: '  请帮我总结  ', createdAt: '2026-12-25T10:00:00.000Z' },
        messageWithSecret,
        { id: 'sys', role: 'system', text: '已切换到 YAI 深度，上下文保留', createdAt: '2026-12-25T10:00:02.000Z' },
        { id: 'empty', role: 'assistant', text: '   ', createdAt: '2026-12-25T10:00:03.000Z' },
      ],
      documents: [],
    };
    const request = buildShareRequestFromSession(session);
    expect(request).not.toBeNull();
    expect(request!.title).toBe('请帮我总结');
    expect(request!.messages).toEqual([
      { role: 'user', text: '请帮我总结' },
      { role: 'assistant', text: '回答内容', modelName: 'YAI 极速' },
    ]);
    expect(request!.sources).toHaveLength(2);
    expect(request!.artifact?.id).toBe('art-1');
    const serialized = JSON.stringify(request);
    expect(serialized).not.toContain('apiKey');
    expect(serialized).not.toContain('sk-share-secret');
    expect(serialized).not.toContain('系统提示');

    // 空会话不可分享
    expect(
      buildShareRequestFromSession({ ...session, messages: [], title: '新会话' }),
    ).toBeNull();

    // 超长文本截断到契约上限，且只保留最近 200 条
    const many: ChatMessageItem[] = Array.from({ length: 205 }, (_, index) => ({
      id: `m${index}`,
      role: 'user' as const,
      text: `消息 ${index}`,
      createdAt: '2026-12-25T10:00:00.000Z',
    }));
    many[204] = { ...many[204]!, text: 'x'.repeat(25_000) };
    const truncated = buildShareRequestFromSession({ ...session, messages: many })!;
    expect(truncated.messages).toHaveLength(200);
    expect(truncated.messages[0]!.text).toBe('消息 5');
    expect(truncated.messages.at(-1)!.text).toHaveLength(20_000);
  });

  it('hides attachment sources when hideAttachments is enabled while keeping public sources', () => {
    const session: ConversationSession = {
      id: 'local-hide',
      agentId: 'document',
      title: '文档问答',
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:01.000Z',
      messages: [
        { id: 'u1', role: 'user', text: '文件讲了什么？', createdAt: '2026-12-25T10:00:00.000Z', attachmentIds: ['att-1'] },
        {
          id: 'a1',
          role: 'assistant',
          text: '结论如下',
          createdAt: '2026-12-25T10:00:01.000Z',
          modelName: 'YAI 深度',
          sources: [
            { id: 'web-1', title: '公开来源', domain: 'example.com', url: 'https://example.com' },
            {
              id: 'doc-1',
              title: '内部文件.pdf',
              attachmentId: 'att-1',
              page: 2,
              paragraph: 4,
              quote: '内部原文摘录',
            },
          ],
        },
      ],
      documents: [],
    };
    const hidden = buildShareRequestFromSession(session, { hideAttachments: true })!;
    expect(hidden.hideAttachments).toBe(true);
    expect(hidden.sources).toEqual([
      { id: 'web-1', title: '公开来源', domain: 'example.com', url: 'https://example.com' },
    ]);
    expect(JSON.stringify(hidden)).not.toContain('att-1');
    expect(JSON.stringify(hidden)).not.toContain('内部原文摘录');

    const visible = buildShareRequestFromSession(session)!;
    expect(visible).not.toHaveProperty('hideAttachments');
    expect(visible.sources).toHaveLength(2);
  });

  it('builds a single-message share with only that message and its own sources / artifact', () => {
    const session: ConversationSession = {
      id: 'local-single',
      agentId: 'research',
      title: '整段会话标题',
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:02:00.000Z',
      messages: [
        { id: 'sys', role: 'system', text: '已切换到 YAI 深度，上下文保留', createdAt: '2026-12-25T10:00:00.000Z' },
        { id: 'u1', role: 'user', text: '调研主题是？', createdAt: '2026-12-25T10:00:01.000Z' },
        {
          id: 'a1',
          role: 'assistant',
          text: '第一条回答',
          createdAt: '2026-12-25T10:00:02.000Z',
          modelName: 'YAI 深度',
          sources: [
            { id: 's1', title: '来源一', domain: 'example.com', url: 'https://example.com' },
            { id: 's2', title: '来源二', url: 'https://example.org' },
          ],
          artifact: { id: 'art-1', title: '报告一', format: 'md', fileName: 'one.md', content: '# 一' },
        },
        {
          id: 'a2',
          role: 'assistant',
          text: '第二条回答',
          createdAt: '2026-12-25T10:00:03.000Z',
          modelName: 'YAI 极速',
          sources: [{ id: 's3', title: '来源三', url: 'https://third.example' }],
          artifact: { id: 'art-2', title: '报告二', format: 'md', fileName: 'two.md', content: '# 二' },
        },
        { id: 'empty', role: 'assistant', text: '   ', createdAt: '2026-12-25T10:00:04.000Z' },
      ],
      documents: [],
    };

    const request = buildShareRequestForMessage(session, 'a1')!;
    expect(request.title).toContain('第一条回答');
    expect(request.messages).toEqual([
      { role: 'assistant', text: '第一条回答', modelName: 'YAI 深度' },
    ]);
    expect(request.sources?.map((source) => source.id)).toEqual(['s1', 's2']);
    expect(request.artifact?.id).toBe('art-1');
    expect(JSON.stringify(request)).not.toContain('第二条回答');
    expect(JSON.stringify(request)).not.toContain('art-2');

    const userRequest = buildShareRequestForMessage(session, 'u1')!;
    expect(userRequest.messages).toEqual([{ role: 'user', text: '调研主题是？' }]);
    expect(userRequest).not.toHaveProperty('sources');
    expect(userRequest).not.toHaveProperty('artifact');

    const hidden = buildShareRequestForMessage(
      {
        ...session,
        messages: session.messages.map((message) =>
          message.id === 'a1'
            ? {
                ...message,
                sources: [
                  ...(message.sources ?? []),
                  { id: 'doc-src', title: '附件.pdf', attachmentId: 'att-1', page: 1, quote: '原文' },
                ],
              }
            : message,
        ),
      },
      'a1',
      { hideAttachments: true },
    )!;
    expect(hidden.hideAttachments).toBe(true);
    expect(hidden.sources?.map((source) => source.id)).toEqual(['s1', 's2']);
    expect(JSON.stringify(hidden)).not.toContain('附件.pdf');

    expect(buildShareRequestForMessage(session, 'sys')).toBeNull();
    expect(buildShareRequestForMessage(session, 'empty')).toBeNull();
    expect(buildShareRequestForMessage(session, 'missing')).toBeNull();
  });
});
