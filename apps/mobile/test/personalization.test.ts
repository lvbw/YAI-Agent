import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FEATURE_FLAGS,
  PROMPT_ASSEMBLY_VERSION,
  assemblePrompt,
  type Appearance,
  type Persona,
  type QuickCommand,
  type SessionMessage,
} from '@yai/shared';
import {
  applyStreamEvent,
  beginAssistantMessage,
  createInitialState,
  createLocalQuickCommand,
  getCurrentSession,
  normalizeState,
  removeLocalQuickCommand,
  resetLocalState,
  resetPersonalizationState,
  saveLocalPersona,
  updateLocalQuickCommand,
} from '../src/core/state';
import {
  ACCENT_LABELS,
  FONT_SIZE_LABELS,
  THEME_MODE_LABELS,
  appearanceSummary,
  filterQuickCommandsForAgent,
  hasDuplicateQuickCommandTitle,
  insertQuickCommandText,
  isDefaultQuickCommands,
  localQuickCommandsToUpload,
  mergePersonaAfterLogin,
  p1FeatureCopy,
  p1FlagEnabled,
  personaFromConflict,
  quickCommandFromConflict,
  resolvedAppearanceSummary,
  validateQuickCommandDraft,
} from '../src/core/personalization';
import { ApiError } from '../src/api/errors';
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

describe('v1.1 个性化页面纯逻辑（P0-5 / P0-6）', () => {
  it('外观摘要覆盖 3 明暗 × 4 主题色 × 3 字号，标签完整', () => {
    expect(THEME_MODE_LABELS).toEqual({ system: '跟随系统', light: '浅色', dark: '深色' });
    expect(ACCENT_LABELS).toEqual({ persimmon: '朱砂', teal: '松石', blue: '靛蓝', amber: '琥珀' });
    expect(FONT_SIZE_LABELS).toEqual({ small: '小', standard: '标准', large: '大' });
    for (const mode of ['system', 'light', 'dark'] as const) {
      for (const accent of ['persimmon', 'teal', 'blue', 'amber'] as const) {
        for (const font of ['small', 'standard', 'large'] as const) {
          const appearance: Appearance = { mode, accent, font };
          expect(appearanceSummary(appearance)).toContain(ACCENT_LABELS[accent]);
          expect(appearanceSummary(appearance)).toContain(FONT_SIZE_LABELS[font]);
          expect(resolvedAppearanceSummary(appearance, 'dark')).toContain('深色');
        }
      }
    }
  });

  it('快捷指令按智能体过滤：官方显示全部 + 自身，自建只显示全部', () => {
    const initial = createInitialState({ now: FIXED_NOW });
    const items = initial.quickCommands;
    expect(filterQuickCommandsForAgent(items, 'general').map((item) => item.title)).toEqual([
      '总结成 3 条',
      '改得更简洁',
    ]);
    expect(filterQuickCommandsForAgent(items, 'research').map((item) => item.title)).toEqual([
      '总结成 3 条',
      '改得更简洁',
      '研究并给来源',
    ]);
    expect(filterQuickCommandsForAgent(items, 'document').map((item) => item.title)).toEqual([
      '总结成 3 条',
      '改得更简洁',
      '总结文件',
    ]);
    expect(filterQuickCommandsForAgent(items, 'ca_00000000-0000-4000-8000-000000000001', true)).toHaveLength(2);
  });

  it('快捷指令插入：空输入填入，非空追加到末尾或光标，不覆盖、不自动发送', () => {
    const snippet = '把上面的内容总结成 3 条要点。';
    expect(insertQuickCommandText('', snippet)).toEqual({ text: snippet, cursor: snippet.length });
    expect(insertQuickCommandText('   ', snippet)).toEqual({ text: snippet, cursor: snippet.length });

    const appended = insertQuickCommandText('先帮我改写', snippet);
    expect(appended.text).toBe(`先帮我改写\n${snippet}`);
    expect(appended.text.startsWith('先帮我改写')).toBe(true);
    expect(appended.cursor).toBe(appended.text.length);

    const atCursor = insertQuickCommandText('开头结尾', snippet, { start: 2, end: 2 });
    expect(atCursor.text).toBe(`开头\n${snippet}结尾`);
    expect(atCursor.cursor).toBe(atCursor.text.indexOf('结尾'));

    const replacedSelection = insertQuickCommandText('保留【删掉】保留', snippet, { start: 3, end: 7 });
    expect(replacedSelection.text).toContain('保留');
    expect(replacedSelection.text).toContain(snippet);
    expect(replacedSelection.text).not.toContain('【删掉】');

    // 返回结构只有 text / cursor，不包含发送动作（插入只改输入框）
    expect(Object.keys(insertQuickCommandText('已有内容', snippet)).sort()).toEqual(['cursor', 'text']);
  });

  it('快捷指令草稿校验定位字段、重复标题仅提示不阻止', () => {
    const invalid = validateQuickCommandDraft({ title: '  ', content: '', scope: 'all' });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.title).toBeTruthy();
      expect(invalid.errors.content).toBeTruthy();
    }
    const valid = validateQuickCommandDraft({ title: '  总结  ', content: ' 总结要点 ', scope: 'research' });
    expect(valid).toEqual({ ok: true, value: { title: '总结', content: '总结要点', scope: 'research' } });

    const initial = createInitialState({ now: FIXED_NOW });
    expect(hasDuplicateQuickCommandTitle(initial.quickCommands, '总结成 3 条')).toBe(true);
    expect(
      hasDuplicateQuickCommandTitle(initial.quickCommands, '总结成 3 条', initial.quickCommands[0]!.id),
    ).toBe(false);
    expect(hasDuplicateQuickCommandTitle(initial.quickCommands, '新标题')).toBe(false);
  });

  it('本机模式人设与快捷指令状态：版本递增、20 条上限、删除与重置', () => {
    let state = createInitialState({ now: FIXED_NOW });
    const savedPersona = saveLocalPersona(
      state,
      { role: '产品顾问', style: 'concise', instructions: '先给结论' },
      { now: FIXED_NOW },
    );
    expect(savedPersona.persona).toMatchObject({
      role: '产品顾问',
      style: 'concise',
      instructions: '先给结论',
      version: 2,
    });
    state = savedPersona;

    const created = createLocalQuickCommand(
      state,
      { title: '新模板', content: '新内容', scope: 'general' },
      { now: FIXED_NOW },
    );
    expect(created).not.toBeNull();
    state = created!.state;
    expect(state.quickCommands).toHaveLength(5);
    expect(created!.item).toMatchObject({ source: 'user', version: 1, sortOrder: 5 });

    const updated = updateLocalQuickCommand(
      state,
      created!.item.id,
      { title: '改过的模板', scope: 'research' },
      { now: FIXED_NOW },
    );
    expect(updated?.item).toMatchObject({ title: '改过的模板', scope: 'research', version: 2 });
    state = updated!.state;

    const removed = removeLocalQuickCommand(state, created!.item.id);
    expect(removed.removed).toBe(true);
    expect(removed.state.quickCommands).toHaveLength(4);

    let full = removed.state;
    for (let index = 0; index < 16; index += 1) {
      const next = createLocalQuickCommand(
        full,
        { title: `模板 ${index}`, content: `内容 ${index}`, scope: 'all' },
        { now: FIXED_NOW },
      );
      expect(next).not.toBeNull();
      full = next!.state;
    }
    expect(full.quickCommands).toHaveLength(20);
    expect(createLocalQuickCommand(full, { title: '超限', content: '超限', scope: 'all' })).toBeNull();

    const reset = resetPersonalizationState(full, { now: FIXED_NOW });
    expect(reset.persona).toMatchObject({ role: '', style: 'default', instructions: '' });
    expect(reset.quickCommands).toHaveLength(4);
  });

  it('登录合并策略：空账号采纳游客本机并回传；非空账号以账号为准', () => {
    const local: Persona = {
      role: '游客人设',
      style: 'warm',
      instructions: '温和一点',
      version: 2,
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    const emptyServer: Persona = {
      role: '',
      style: 'default',
      instructions: '',
      version: 1,
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    expect(mergePersonaAfterLogin(emptyServer, local)).toEqual({ persona: local, uploadLocal: true });

    const server: Persona = {
      role: '账号人设',
      style: 'professional',
      instructions: '',
      version: 3,
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    expect(mergePersonaAfterLogin(server, local)).toEqual({ persona: server, uploadLocal: false });
    expect(mergePersonaAfterLogin(emptyServer, emptyServer)).toEqual({ persona: emptyServer, uploadLocal: false });

    const initial = createInitialState({ now: FIXED_NOW });
    expect(isDefaultQuickCommands(initial.quickCommands)).toBe(true);
    expect(localQuickCommandsToUpload(initial.quickCommands)).toEqual([]);

    const withCustom = createLocalQuickCommand(
      initial,
      { title: '自定义模板', content: '自定义内容', scope: 'general' },
      { now: FIXED_NOW },
    )!.state;
    expect(isDefaultQuickCommands(withCustom.quickCommands)).toBe(false);
    expect(localQuickCommandsToUpload(withCustom.quickCommands)).toEqual([
      { title: '自定义模板', content: '自定义内容', scope: 'general' },
    ]);
  });

  it('409 冲突解析：从 ApiError.details.current 提取服务端当前值', () => {
    const persona: Persona = {
      role: '云端角色',
      style: 'professional',
      instructions: '云端指令',
      version: 5,
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    const personaError = new ApiError('CONFLICT', '人设已被其他设备更新', {
      status: 409,
      details: { current: persona },
    });
    expect(personaFromConflict(personaError)).toEqual(persona);
    expect(personaFromConflict(new Error('network'))).toBeNull();

    const command: QuickCommand = {
      id: 'qc-cloud',
      title: '云端模板',
      content: '云端内容',
      scope: 'all',
      source: 'user',
      sortOrder: 1,
      version: 4,
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    const commandError = new ApiError('CONFLICT', '快捷指令已被其他设备更新', {
      status: 409,
      details: { current: command },
    });
    expect(quickCommandFromConflict(commandError)).toEqual(command);
    expect(quickCommandFromConflict(new ApiError('CONFLICT', 'no details', { status: 409 }))).toBeNull();
  });

  it('P1「逐步开放」占位文案随 flag 变化（默认关闭）', () => {
    expect(DEFAULT_FEATURE_FLAGS).toEqual({ memory: false, customAgents: false });
    expect(p1FlagEnabled(DEFAULT_FEATURE_FLAGS, 'memory')).toBe(false);
    const memoryOff = p1FeatureCopy('memory', DEFAULT_FEATURE_FLAGS);
    expect(memoryOff.badge).toBe('P1 · 逐步开放');
    expect(memoryOff.flagEnabled).toBe(false);
    expect(memoryOff.flagText).toContain('生产默认关闭');
    expect(memoryOff.details.join(' ')).toContain('20 条 / 1200 字');

    const memoryOn = p1FeatureCopy('memory', { memory: true, customAgents: false });
    expect(memoryOn.flagEnabled).toBe(true);
    expect(memoryOn.flagText).toContain('已开启 feature flag');

    const agentOn = p1FeatureCopy('customAgents', { memory: false, customAgents: true });
    expect(agentOn.flagEnabled).toBe(true);
    expect(agentOn.details.join(' ')).toContain('不支持工具与知识库');
    expect(agentOn.gateNote).toContain('不复制 Key');
  });

  it('导出与删除覆盖新实体：修改后的快捷指令进入导出，退出清理保留会话', () => {
    let state = createInitialState({ now: FIXED_NOW });
    state = saveLocalPersona(state, { role: '导出角色', style: 'creative', instructions: '导出指令' }, { now: FIXED_NOW });
    const created = createLocalQuickCommand(
      state,
      { title: '导出模板', content: '导出内容', scope: 'document' },
      { now: FIXED_NOW },
    )!;
    state = created.state;
    const bundle = buildExportBundle(state, null, '2026-12-25T12:00:00.000Z', {
      mode: 'dark',
      accent: 'amber',
      font: 'large',
    });
    expect(bundle.persona).toMatchObject({ role: '导出角色', style: 'creative', instructions: '导出指令' });
    expect(bundle.quickCommands.some((item) => item.title === '导出模板')).toBe(true);
    expect(bundle.appearance).toEqual({ mode: 'dark', accent: 'amber', font: 'large' });
    expect(serializeExportBundle(bundle)).not.toContain('apiKey');

    const cleared = resetPersonalizationState(state, { now: FIXED_NOW });
    expect(cleared.persona.role).toBe('');
    expect(cleared.quickCommands).toHaveLength(4);
    expect(cleared.sessions).toBe(state.sessions);
  });
});
