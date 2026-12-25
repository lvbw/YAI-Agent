import { describe, expect, it } from 'vitest';
import {
  CUSTOM_AGENT_CAPABILITIES,
  DEFAULT_APPEARANCE,
  DEFAULT_PERSONA,
  MEMORY_INJECT_MAX_CHARS,
  MEMORY_INJECT_MAX_ITEMS,
  PERSONA_INSTRUCTIONS_MAX,
  PERSONA_ROLE_MAX,
  QUICK_COMMAND_CONTENT_MAX,
  QUICK_COMMAND_LIMIT,
  QUICK_COMMAND_PRESETS,
  QUICK_COMMAND_PRESETS_COUNT,
  QUICK_COMMAND_TITLE_MAX,
  QuickCommandCreateRequestSchema,
  QuickCommandUpdateRequestSchema,
  createLocalPresetQuickCommands,
  normalizeAppearance,
  personaLabel,
  quickCommandAppliesTo,
  selectMemoriesForInjection,
  validatePersonaInput,
  validateQuickCommandCreateInput,
  type QuickCommand,
} from '../src';

describe('personalization 契约常量与默认值', () => {
  it('冻结长度与数量上限（20 / 100 / 10 与标题内容上限）', () => {
    expect(PERSONA_ROLE_MAX).toBe(40);
    expect(PERSONA_INSTRUCTIONS_MAX).toBe(500);
    expect(QUICK_COMMAND_TITLE_MAX).toBe(20);
    expect(QUICK_COMMAND_CONTENT_MAX).toBe(500);
    expect(QUICK_COMMAND_LIMIT).toBe(20);
    expect(QUICK_COMMAND_PRESETS_COUNT).toBe(4);
    expect(DEFAULT_PERSONA).toEqual({ role: '', style: 'default', instructions: '' });
    expect(DEFAULT_APPEARANCE).toEqual({ mode: 'system', accent: 'persimmon', font: 'standard' });
    expect(CUSTOM_AGENT_CAPABILITIES).toEqual({ tools: false, knowledge: false, webSearch: false });
  });

  it('预置 4 条快捷指令：2 条 all + research + document', () => {
    expect(QUICK_COMMAND_PRESETS).toHaveLength(4);
    expect(QUICK_COMMAND_PRESETS.map((item) => item.scope)).toEqual(['all', 'all', 'research', 'document']);
    expect(QUICK_COMMAND_PRESETS.every((item) => item.source === 'preset')).toBe(true);
    expect(QUICK_COMMAND_PRESETS.every((item) => item.title.length <= 20 && item.content.length <= 500)).toBe(true);
  });

  it('本地播种 4 条预置模板（游客模式）', () => {
    const items = createLocalPresetQuickCommands((index) => `local-${index}`, '2026-12-25T00:00:00.000Z');
    expect(items).toHaveLength(4);
    expect(items.map((item) => item.sortOrder)).toEqual([1, 2, 3, 4]);
    expect(items.every((item) => item.source === 'preset' && item.version === 1)).toBe(true);
  });
});

describe('人设校验与人设标签', () => {
  it('角色 ≤40、指令 ≤500，超长字段级报错', () => {
    const ok = validatePersonaInput({ role: '产品顾问', style: 'concise', instructions: '先给结论' });
    expect(ok.ok).toBe(true);
    const tooLong = validatePersonaInput({
      role: '角'.repeat(41),
      style: 'default',
      instructions: '指'.repeat(501),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(['role', 'instructions']));
    }
    const badStyle = validatePersonaInput({ role: '', style: 'unknown', instructions: '' });
    expect(badStyle.ok).toBe(false);
  });

  it('人设标签：role · style / 仅指令 / 仅风格 / 全空不显示', () => {
    expect(personaLabel({ role: '严谨但直接的产品顾问', style: 'concise', instructions: '' })).toBe(
      '严谨但直接的产品顾问 · 简洁',
    );
    expect(personaLabel({ role: '', style: 'default', instructions: '回答用中文' })).toBe('自定义指令');
    expect(personaLabel({ role: '助手', style: 'default', instructions: '回答用中文' })).toBe('助手');
    expect(personaLabel({ role: '', style: 'warm', instructions: '' })).toBe('温和');
    expect(personaLabel({ role: '', style: 'default', instructions: '' })).toBeUndefined();
    expect(personaLabel(null)).toBeUndefined();
  });
});

describe('外观归一化', () => {
  it('缺失 / 非法字段回退默认值，旧版本地状态兼容', () => {
    expect(normalizeAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
    expect(normalizeAppearance({ mode: 'dark', accent: 'teal', font: 'large' })).toEqual({
      mode: 'dark',
      accent: 'teal',
      font: 'large',
    });
    expect(normalizeAppearance({ mode: 'neon', accent: 'pink', font: 'huge' })).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('快捷指令校验、过滤与上限', () => {
  it('创建校验：空标题 / 空内容 / 超长字段级报错', () => {
    expect(QuickCommandCreateRequestSchema.safeParse({ title: '  ', content: 'x', scope: 'all' }).success).toBe(false);
    expect(QuickCommandCreateRequestSchema.safeParse({ title: '标题', content: '', scope: 'all' }).success).toBe(false);
    expect(
      QuickCommandCreateRequestSchema.safeParse({ title: '标'.repeat(21), content: 'x', scope: 'all' }).success,
    ).toBe(false);
    expect(
      QuickCommandCreateRequestSchema.safeParse({ title: '标题', content: '内'.repeat(501), scope: 'all' }).success,
    ).toBe(false);
    expect(
      QuickCommandCreateRequestSchema.safeParse({ title: '标题', content: '内容', scope: 'writing' }).success,
    ).toBe(false);
    const valid = validateQuickCommandCreateInput({ title: '  总结  ', content: '  总结成 3 条  ', scope: 'all' });
    expect(valid).toEqual({ ok: true, value: { title: '总结', content: '总结成 3 条', scope: 'all' } });
  });

  it('更新校验：至少修改一个字段，禁止未知字段', () => {
    expect(QuickCommandUpdateRequestSchema.safeParse({ baseVersion: 1 }).success).toBe(false);
    expect(QuickCommandUpdateRequestSchema.safeParse({ title: '新标题', baseVersion: 2 }).success).toBe(true);
    expect(QuickCommandUpdateRequestSchema.safeParse({ title: '新标题', apiKey: 'x' }).success).toBe(false);
  });

  it('作用域过滤：官方智能体显示 all + 自身；自建智能体只见 all', () => {
    const items: QuickCommand[] = [
      { id: '1', title: 'a', content: 'a', scope: 'all', source: 'user', sortOrder: 1, version: 1, updatedAt: '' },
      { id: '2', title: 'b', content: 'b', scope: 'general', source: 'user', sortOrder: 2, version: 1, updatedAt: '' },
      { id: '3', title: 'c', content: 'c', scope: 'research', source: 'user', sortOrder: 3, version: 1, updatedAt: '' },
      { id: '4', title: 'd', content: 'd', scope: 'document', source: 'user', sortOrder: 4, version: 1, updatedAt: '' },
    ];
    const visibleFor = (agentId: string, custom = false) =>
      items.filter((item) => quickCommandAppliesTo(item.scope, agentId, custom)).map((item) => item.id);
    expect(visibleFor('general')).toEqual(['1', '2']);
    expect(visibleFor('research')).toEqual(['1', '3']);
    expect(visibleFor('document')).toEqual(['1', '4']);
    expect(visibleFor('ca_00000000-0000-4000-8000-000000000000', true)).toEqual(['1']);
  });
});

describe('P1 记忆注入选择器（预留）', () => {
  it('≤20 条且 ≤1200 字全量注入；超限按顺序截断并返回实际条数', () => {
    const many = Array.from({ length: 25 }, (_, index) => ({ text: `记忆 ${index}` }));
    expect(selectMemoriesForInjection(many)).toHaveLength(MEMORY_INJECT_MAX_ITEMS);
    const long = Array.from({ length: 10 }, () => ({ text: '字'.repeat(200) }));
    const selected = selectMemoriesForInjection(long);
    expect(selected.length * 200).toBeLessThanOrEqual(MEMORY_INJECT_MAX_CHARS);
    expect(selected).toHaveLength(6);
    expect(selectMemoriesForInjection([{ text: '   ' }, { text: '偏好中文' }])).toEqual([{ text: '偏好中文' }]);
  });
});
