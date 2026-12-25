import { describe, expect, it } from 'vitest';
import {
  PROMPT_ASSEMBLY_VERSION,
  assemblePrompt,
  type Appearance,
  type SessionMessage,
} from '@yai/shared';
import {
  applyStreamEvent,
  beginAssistantMessage,
  createInitialState,
  getCurrentSession,
  normalizeState,
  resetLocalState,
} from '../src/core/state';
import { buildExportBundle, serializeExportBundle } from '../src/core/export';
import { mergeRemoteHistory } from '../src/core/sync';

const FIXED_NOW = () => new Date('2026-12-25T12:00:00.000Z');

describe('v1.1 本地个性化数据层与旧数据兼容', () => {
  it('新状态默认：空人设 + 4 条预置快捷指令；旧 v1.0 状态按默认值补齐', () => {
    const initial = createInitialState({ now: FIXED_NOW });
    expect(initial.persona).toMatchObject({ role: '', style: 'default', instructions: '', version: 1 });
    expect(initial.quickCommands).toHaveLength(4);
    expect(initial.quickCommands.map((item) => item.scope)).toEqual(['all', 'all', 'research', 'document']);

    // 模拟 v1.0 存档（无 persona / quickCommands 字段）
    const legacy = normalizeState(
      {
        currentModel: { source: 'builtin', id: 'builtin-fast' },
        currentAgent: 'general',
        customModels: [],
        sessions: {},
        currentSessionId: {},
        webSearch: { general: true },
        quota: null,
      },
      { now: FIXED_NOW },
    );
    expect(legacy.persona).toMatchObject({ role: '', style: 'default', instructions: '' });
    expect(legacy.quickCommands).toHaveLength(4);
  });

  it('归一化保留合法人设与快捷指令，过滤非法项并限制最多 20 条', () => {
    const normalized = normalizeState(
      {
        persona: { role: '产品顾问', style: 'concise', instructions: '先给结论', version: 3, updatedAt: '2026-12-25T00:00:00.000Z' },
        quickCommands: Array.from({ length: 25 }, (_, index) => ({
          id: `qc-${index}`,
          title: `模板 ${index}`,
          content: `内容 ${index}`,
          scope: 'all',
          source: 'user',
          sortOrder: index + 1,
          version: 1,
          updatedAt: '2026-12-25T00:00:00.000Z',
        })),
      },
      { now: FIXED_NOW },
    );
    expect(normalized.persona).toMatchObject({ role: '产品顾问', style: 'concise', version: 3 });
    expect(normalized.quickCommands).toHaveLength(20);

    const invalid = normalizeState(
      {
        persona: { role: '角'.repeat(60), style: 'unknown', instructions: 'x' },
        quickCommands: [{ id: 'bad', title: '', content: '', scope: 'nope', source: 'user' }],
      },
      { now: FIXED_NOW },
    );
    expect(invalid.persona).toMatchObject({ role: '', style: 'default', instructions: '' });
    expect(invalid.quickCommands).toEqual([]);
  });

  it('SSE message.started.meta 与本地 BYOK meta 写入消息，旧消息不改写，持久化保留 meta', () => {
    let state = createInitialState({ now: FIXED_NOW });
    const session = getCurrentSession(state);
    const began = beginAssistantMessage(
      state,
      session.id,
      {
        modelRef: { source: 'builtin', id: 'builtin-fast' },
        meta: { personaLabel: '产品顾问 · 简洁', promptVersion: PROMPT_ASSEMBLY_VERSION },
      },
      { now: FIXED_NOW },
    );
    state = began.state;
    state = applyStreamEvent(
      state,
      session.id,
      began.messageId,
      {
        type: 'message.started',
        messageId: 'srv-1',
        sessionId: 'srv-session-1',
        agentId: 'general',
        modelId: 'builtin-fast',
        createdAt: '2026-12-25T12:00:01.000Z',
        meta: { personaLabel: '严谨但直接的产品顾问 · 简洁', promptVersion: PROMPT_ASSEMBLY_VERSION },
      },
      { now: FIXED_NOW },
    );
    const assistant = getCurrentSession(state).messages.find((message) => message.id === began.messageId);
    expect(assistant?.meta).toEqual({
      personaLabel: '严谨但直接的产品顾问 · 简洁',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });

    // 持久化 / 归一化后 meta 仍在；未知字段被丢弃
    const restored = normalizeState(
      JSON.parse(JSON.stringify({ ...state, unknownKey: 'drop-me' })),
      { now: FIXED_NOW },
    );
    const restoredMessage = getCurrentSession(restored).messages.find((message) => message.id === began.messageId);
    expect(restoredMessage?.meta?.personaLabel).toBe('严谨但直接的产品顾问 · 简洁');
    expect('unknownKey' in restored).toBe(false);
  });

  it('导出包包含人设 / 快捷指令 / 外观 / 消息 meta，且永不含 apiKey', () => {
    let state = createInitialState({ now: FIXED_NOW });
    state = {
      ...state,
      persona: { role: '产品顾问', style: 'warm', instructions: '温和一点', version: 2, updatedAt: '2026-12-25T00:00:00.000Z' },
      customModels: [
        {
          id: 'm1',
          providerId: 'openai',
          name: '我的 OpenAI',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-5-mini',
          source: 'custom',
          status: 'connected',
        },
      ],
    };
    const session = getCurrentSession(state);
    const began = beginAssistantMessage(
      state,
      session.id,
      {
        modelRef: { source: 'custom', id: 'm1' },
        modelSource: 'custom',
        modelName: '我的 OpenAI',
        meta: { personaLabel: '产品顾问 · 温和', promptVersion: PROMPT_ASSEMBLY_VERSION },
      },
      { now: FIXED_NOW },
    );
    state = began.state;
    const appearance: Appearance = { mode: 'dark', accent: 'teal', font: 'large' };
    const bundle = buildExportBundle(
      state,
      { id: 'usr-1', plan: 'free', phone: null, email: 'a@example.com' },
      '2026-12-25T12:00:00.000Z',
      appearance,
    );
    expect(bundle.persona).toMatchObject({ role: '产品顾问', style: 'warm' });
    expect(bundle.quickCommands).toHaveLength(4);
    expect(bundle.appearance).toEqual(appearance);
    const assistant = bundle.sessions.flatMap((item) => item.messages).find((message) => message.role === 'assistant');
    expect(assistant?.meta?.personaLabel).toBe('产品顾问 · 温和');
    const json = serializeExportBundle(bundle);
    expect(json).not.toContain('apiKey');
    expect(json).not.toContain('sk-');
  });

  it('云端历史合并保留服务端消息 meta（人设快照不随当前配置变化）', () => {
    const state = createInitialState({ now: FIXED_NOW });
    const remote: SessionMessage = {
      id: '00000000-0000-4000-8000-000000000101',
      sessionId: '00000000-0000-4000-8000-000000000102',
      role: 'assistant',
      content: '历史回答',
      modelSource: 'builtin',
      modelLabel: 'YAI 极速',
      steps: null,
      sources: null,
      artifactId: null,
      usage: null,
      finishReason: 'stop',
      meta: { personaLabel: '旧人设 · 专业', promptVersion: PROMPT_ASSEMBLY_VERSION },
      createdAt: '2026-12-24T10:00:00.000Z',
    };
    const merged = mergeRemoteHistory(state, [
      {
        session: {
          id: '00000000-0000-4000-8000-000000000102',
          agentId: 'general',
          title: '历史会话',
          createdAt: '2026-12-24T09:00:00.000Z',
          updatedAt: '2026-12-24T10:00:00.000Z',
        },
        messages: [remote],
      },
    ]);
    const synced = merged.state.sessions.general.find((session) => session.serverSessionId === remote.sessionId);
    expect(synced?.messages.find((message) => message.serverMessageId === remote.id)?.meta).toEqual({
      personaLabel: '旧人设 · 专业',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });
  });

  it('BYOK 与内置共用 PromptAssembler：本地人设生成 system 与 meta', () => {
    const assembled = assemblePrompt({
      agentId: 'general',
      persona: { role: '产品顾问', style: 'concise', instructions: '先给结论' },
    });
    expect(assembled.personaLabel).toBe('产品顾问 · 简洁');
    expect(assembled.version).toBe(PROMPT_ASSEMBLY_VERSION);
    expect(assembled.systemText).toContain('产品顾问');
    expect(assembled.systemText.startsWith('【平台安全与合规规则')).toBe(true);
  });

  it('重置本机数据恢复默认人设与 4 条预置快捷指令', () => {
    const fresh = resetLocalState({ now: FIXED_NOW });
    expect(fresh.persona).toMatchObject({ role: '', style: 'default', instructions: '' });
    expect(fresh.quickCommands).toHaveLength(4);
  });
});
