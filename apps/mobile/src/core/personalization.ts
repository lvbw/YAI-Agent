import {
  ACCENT_IDS,
  DEFAULT_PERSONA,
  FONT_SIZE_IDS,
  PERSONA_STYLES,
  QUICK_COMMAND_LIMIT,
  QUICK_COMMAND_PRESETS,
  QUICK_COMMAND_SCOPES,
  THEME_MODES,
  PersonaSchema,
  QuickCommandCreateRequestSchema,
  QuickCommandSchema,
  QuickCommandUpdateRequestSchema,
  personaHasContent,
  personaLabel,
  quickCommandAppliesTo,
  type AccentId,
  type Appearance,
  type FeatureFlags,
  type FontSizeId,
  type Persona,
  type PersonaInput,
  type PersonaStyle,
  type QuickCommand,
  type QuickCommandCreateRequest,
  type QuickCommandScope,
  type QuickCommandUpdateRequest,
  type ThemeMode,
  type ThemeScheme,
} from '@yai/shared';

/**
 * v1.1 移动端个性化纯逻辑（无 RN / Expo 依赖，单测覆盖）：
 * - 外观 / 人设 / 快捷指令摘要与文案；
 * - 快捷指令过滤、插入（空输入填入 / 非空追加到光标或末尾，不覆盖、不自动发送）；
 * - 账号级同步合并、409 冲突当前值解析；
 * - P1「逐步开放」占位文案（受 feature flag 控制，首版不实现功能）。
 */

export const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
};

export const ACCENT_LABELS: Record<AccentId, string> = {
  persimmon: '朱砂',
  teal: '松石',
  blue: '靛蓝',
  amber: '琥珀',
};

export const FONT_SIZE_LABELS: Record<FontSizeId, string> = {
  small: '小',
  standard: '标准',
  large: '大',
};

export const QUICK_COMMAND_SCOPE_LABELS: Record<QuickCommandScope, string> = {
  all: '全部',
  general: '通用',
  research: '研究',
  document: '文档',
};

export const TASK_AGENT_STRUCTURE_NOTE =
  '人设只改变表达方式；任务型智能体保留结构：研究助手仍会给出至少 5 个来源与引用，文档助手在资料无依据时仍会拒答。引用、拒答与安全规则不会被关闭。';

export const PERSONA_BYOK_NOTE =
  'BYOK 由设备端直连前组装 system prompt；人设文本会随请求发给服务商，不包含 Key，不改变直连与不扣平台额度。';

export const QUICK_COMMAND_INSERT_NOTE =
  '点击模板只插入输入框：空输入直接填入，非空追加到光标或末尾，不覆盖、不自动发送。';

export const PERSONA_EXAMPLE: PersonaInput = {
  role: '严谨但直接的产品顾问',
  style: 'concise',
  instructions: '先给结论，再给 2–3 个要点；不要客套；不确定时明确说明。',
};

export const APPEARANCE_OPTIONS = {
  modes: THEME_MODES,
  accents: ACCENT_IDS,
  fonts: FONT_SIZE_IDS,
} as const;

export const PERSONA_STYLE_OPTIONS = PERSONA_STYLES;
export const QUICK_COMMAND_SCOPE_OPTIONS = QUICK_COMMAND_SCOPES;

export function appearanceSummary(appearance: Appearance): string {
  return `${THEME_MODE_LABELS[appearance.mode]} · ${ACCENT_LABELS[appearance.accent]} · ${FONT_SIZE_LABELS[appearance.font]}字号`;
}

export function resolvedAppearanceSummary(appearance: Appearance, scheme: ThemeScheme): string {
  const schemeLabel = scheme === 'dark' ? '深色' : '浅色';
  return `${schemeLabel} · ${ACCENT_LABELS[appearance.accent]} · ${FONT_SIZE_LABELS[appearance.font]}字号`;
}

export function personaSummary(persona: Partial<PersonaInput> | null | undefined): string {
  return personaLabel(persona) ?? '未设置，默认助手';
}

export function personaInputFromPersona(persona: Persona): PersonaInput {
  return {
    role: persona.role,
    style: persona.style,
    instructions: persona.instructions,
  };
}

export function personaConflictSummary(persona: Persona): string {
  const label = personaLabel(persona) ?? '未设置（默认助手）';
  const instructions = persona.instructions.trim();
  if (!instructions) return label;
  const preview = instructions.length > 80 ? `${instructions.slice(0, 80)}…` : instructions;
  return `${label}\n自定义指令：${preview}`;
}

export function quickCommandConflictSummary(item: QuickCommand): string {
  const content = item.content.trim();
  const preview = content.length > 80 ? `${content.slice(0, 80)}…` : content;
  return `《${item.title}》 · ${QUICK_COMMAND_SCOPE_LABELS[item.scope]}\n${preview}`;
}

export function quickCommandScopeLabel(scope: QuickCommandScope): string {
  return QUICK_COMMAND_SCOPE_LABELS[scope];
}

export function sortQuickCommands(items: readonly QuickCommand[]): QuickCommand[] {
  return [...items].sort((left, right) => {
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
    return left.title.localeCompare(right.title);
  });
}

/** 对话输入框浮层只显示当前智能体可用 + 全部；自建智能体只显示 all。 */
export function filterQuickCommandsForAgent(
  items: readonly QuickCommand[],
  agentId: string,
  customAgent = false,
): QuickCommand[] {
  return sortQuickCommands(items.filter((item) => quickCommandAppliesTo(item.scope, agentId, customAgent)));
}

export interface TextSelection {
  start: number;
  end: number;
}

/**
 * 快捷指令插入（DV-20）：
 * - 空输入直接填入；
 * - 非空且有光标 / 选区时插入到光标 / 选区处；
 * - 非空且无选区时追加到末尾（必要时补换行），绝不覆盖已有内容；
 * - 纯函数只返回文本，不触发发送。
 */
export function insertQuickCommandText(
  current: string,
  content: string,
  selection?: TextSelection | null,
): { text: string; cursor: number } {
  const snippet = content.trim();
  if (!snippet) return { text: current, cursor: selection?.end ?? current.length };
  if (!current.trim()) return { text: snippet, cursor: snippet.length };

  const validSelection =
    selection &&
    Number.isInteger(selection.start) &&
    Number.isInteger(selection.end) &&
    selection.start >= 0 &&
    selection.end >= selection.start &&
    selection.end <= current.length
      ? selection
      : null;

  if (validSelection) {
    const before = current.slice(0, validSelection.start);
    const after = current.slice(validSelection.end);
    const separator = before.length > 0 && !/\s$/.test(before) ? '\n' : '';
    const inserted = `${separator}${snippet}`;
    const text = `${before}${inserted}${after}`;
    return { text, cursor: before.length + inserted.length };
  }

  const separator = /\s$/.test(current) ? '' : '\n';
  const text = `${current}${separator}${snippet}`;
  return { text, cursor: text.length };
}

export interface QuickCommandDraft {
  title: string;
  content: string;
  scope: QuickCommandScope;
}

export interface QuickCommandDraftErrors {
  title?: string;
  content?: string;
  scope?: string;
}

export function validateQuickCommandDraft(
  input: QuickCommandDraft,
): { ok: true; value: QuickCommandCreateRequest } | { ok: false; errors: QuickCommandDraftErrors } {
  const parsed = QuickCommandCreateRequestSchema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const errors: QuickCommandDraftErrors = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if ((key === 'title' || key === 'content' || key === 'scope') && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  return { ok: false, errors };
}

export function validateQuickCommandUpdateDraft(
  input: QuickCommandDraft,
): { ok: true; value: QuickCommandUpdateRequest } | { ok: false; errors: QuickCommandDraftErrors } {
  const parsed = QuickCommandUpdateRequestSchema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const errors: QuickCommandDraftErrors = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if ((key === 'title' || key === 'content' || key === 'scope') && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  return { ok: false, errors };
}

export function hasDuplicateQuickCommandTitle(
  items: readonly QuickCommand[],
  title: string,
  excludeId?: string,
): boolean {
  const normalized = title.trim();
  if (!normalized) return false;
  return items.some((item) => item.id !== excludeId && item.title === normalized);
}

/** 当前快捷指令列表是否仍为默认 4 条预置（用于登录后判断账号是否为空）。 */
export function isDefaultQuickCommands(items: readonly QuickCommand[]): boolean {
  if (items.length !== QUICK_COMMAND_PRESETS.length) return false;
  return QUICK_COMMAND_PRESETS.every((preset, index) => {
    const item = items[index];
    return Boolean(
      item &&
        item.source === 'preset' &&
        item.title === preset.title &&
        item.content === preset.content &&
        item.scope === preset.scope,
    );
  });
}

/** 游客本机中与默认预置不同（用户新增 / 修改过）的快捷指令，登录后用于合并到空账号。 */
export function localQuickCommandsToUpload(items: readonly QuickCommand[]): QuickCommandCreateRequest[] {
  return items
    .filter(
      (item) =>
        !QUICK_COMMAND_PRESETS.some(
          (preset) =>
            preset.title === item.title && preset.content === item.content && preset.scope === item.scope,
        ),
    )
    .slice(0, QUICK_COMMAND_LIMIT)
    .map((item) => ({ title: item.title, content: item.content, scope: item.scope }));
}

/**
 * 登录后合并人设（Q7 默认）：
 * - 账号为空且游客本机有人设 → 采纳本机并回传服务端；
 * - 账号非空 → 账号权威，本地缓存被覆盖（保留账号）。
 */
export function mergePersonaAfterLogin(
  server: Persona,
  local: Persona,
): { persona: Persona; uploadLocal: boolean } {
  if (!personaHasContent(server) && personaHasContent(local)) {
    return { persona: local, uploadLocal: true };
  }
  return { persona: server, uploadLocal: false };
}

export function personaFromConflict(error: unknown): Persona | null {
  const details = error && typeof error === 'object' ? (error as { details?: unknown }).details : undefined;
  if (!details || typeof details !== 'object') return null;
  const parsed = PersonaSchema.safeParse((details as Record<string, unknown>).current);
  return parsed.success ? parsed.data : null;
}

export function quickCommandFromConflict(error: unknown): QuickCommand | null {
  const details = error && typeof error === 'object' ? (error as { details?: unknown }).details : undefined;
  if (!details || typeof details !== 'object') return null;
  const parsed = QuickCommandSchema.safeParse((details as Record<string, unknown>).current);
  return parsed.success ? parsed.data : null;
}

export function isConflictError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; status?: unknown };
  return record.code === 'CONFLICT' || record.status === 409;
}

// ---------------------------------------------------------------------------
// P1「逐步开放」占位（demo / test 开 flag、生产关；首版不交付完整能力）
// ---------------------------------------------------------------------------

export type P1FeatureKey = 'memory' | 'customAgents';

export const P1_FEATURE_LABELS: Record<P1FeatureKey, string> = {
  memory: '记忆与偏好',
  customAgents: '我的智能体',
};

export interface P1FeatureCopy {
  key: P1FeatureKey;
  title: string;
  eyebrow: string;
  badge: string;
  summary: string;
  description: string;
  details: string[];
  flagEnabled: boolean;
  flagText: string;
  gateNote: string;
}

export function p1FlagEnabled(flags: FeatureFlags | null | undefined, feature: P1FeatureKey): boolean {
  if (!flags) return false;
  return feature === 'memory' ? flags.memory : flags.customAgents;
}

export function p1FeatureCopy(feature: P1FeatureKey, flags: FeatureFlags | null | undefined): P1FeatureCopy {
  const enabled = p1FlagEnabled(flags, feature);
  const flagText = enabled
    ? '演示 / 测试环境已开启 feature flag：完整能力仍将逐步开放，当前仅保留入口、契约与验收映射。'
    : '生产默认关闭 feature flag：入口显示「逐步开放」占位，不影响 P0 与现有对话主线。';
  if (feature === 'memory') {
    return {
      key: 'memory',
      title: P1_FEATURE_LABELS.memory,
      eyebrow: 'MEMORY · P1',
      badge: 'P1 · 逐步开放',
      summary: '让它在后续对话里记住你的偏好与背景。',
      description:
        'P1 将提供默认开启的总开关、首次显著说明、手动添加与显式「记住这条」；记忆对用户完全可见、可编辑、可删除，不用于训练。',
      details: [
        '首版只对内置模型注入：最多 20 条 / 1200 字，消息底部显示「参考 N 条记忆」（N = 实际注入条数）。',
        '关闭开关不删除已有记忆，不新增、不注入新对话；重新开启后恢复注入。',
        'BYOK / 本地模型不缓存、不注入、不显示记忆计数；记忆位于人设之后、风格之前。',
      ],
      flagEnabled: enabled,
      flagText,
      gateNote: 'P1 上线前必须通过硬门槛：关闭记忆不删除已有记忆，且不新增、不注入新对话。',
    };
  }
  return {
    key: 'customAgents',
    title: P1_FEATURE_LABELS.customAgents,
    eyebrow: 'CUSTOM AGENT · P1',
    badge: 'P1 · 逐步开放',
    summary: '给自己造一个专属智能体：名称、头像、提示词与绑定模型。',
    description:
      'P1 将支持最多 10 个自建智能体，出现在「智能体」页「我的智能体」与切换浮层；绑定模型只存 ID 与展示标签，不复制 Key。',
    details: [
      '本版不支持工具与知识库，也不提供文件范围或联网策略；创建页会明确标注。',
      '绑定模型不可用 / 跨设备缺失时提示「模型不可用」，沿用当前模型、不修改绑定、不阻断对话。',
      '删除自建智能体会在事务内级联删除其专属会话与消息；当前智能体回退通用助手。',
    ],
    flagEnabled: enabled,
    flagText,
    gateNote: 'P1 上线前必须通过硬门槛：自建智能体不提供工具与知识库，绑定模型不复制 Key。',
  };
}

export function isPersonaStyle(value: unknown): value is PersonaStyle {
  return typeof value === 'string' && (PERSONA_STYLES as readonly string[]).includes(value);
}

export function defaultPersonaDraft(): PersonaInput {
  return { ...DEFAULT_PERSONA };
}
