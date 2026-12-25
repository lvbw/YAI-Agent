import { z } from 'zod';

/**
 * v1.1 个性化共享契约（唯一事实来源）：
 * - P0：人设与自定义指令、外观（仅设备本地）、快捷指令；
 * - P1 预留：记忆与偏好、用户自建智能体（受 feature flag 控制，首版不实现功能）。
 * 页面与服务端不得自行定义长度 / 枚举 / 预置数据。
 */

// ---------------------------------------------------------------------------
// 人设与自定义指令（P0）
// ---------------------------------------------------------------------------

export const PERSONA_STYLES = ['default', 'concise', 'professional', 'warm', 'creative'] as const;
export const PersonaStyleSchema = z.enum(PERSONA_STYLES);
export type PersonaStyle = z.infer<typeof PersonaStyleSchema>;

export const PERSONA_ROLE_MAX = 40;
export const PERSONA_INSTRUCTIONS_MAX = 500;

export interface PersonaInput {
  role: string;
  style: PersonaStyle;
  instructions: string;
}

export interface Persona extends PersonaInput {
  version: number;
  updatedAt: string;
}

export const DEFAULT_PERSONA: PersonaInput = {
  role: '',
  style: 'default',
  instructions: '',
};

export function defaultPersona(updatedAt = ''): Persona {
  return { ...DEFAULT_PERSONA, version: 0, updatedAt };
}

export const PersonaSchema = z.strictObject({
  role: z.string().max(PERSONA_ROLE_MAX),
  style: PersonaStyleSchema,
  instructions: z.string().max(PERSONA_INSTRUCTIONS_MAX),
  version: z.number().int().nonnegative(),
  updatedAt: z.string(),
});

export const PersonaInputSchema = z.strictObject({
  role: z.string().trim().max(PERSONA_ROLE_MAX, `角色不能超过 ${PERSONA_ROLE_MAX} 字`),
  style: PersonaStyleSchema,
  instructions: z
    .string()
    .trim()
    .max(PERSONA_INSTRUCTIONS_MAX, `自定义指令不能超过 ${PERSONA_INSTRUCTIONS_MAX} 字`),
});

/** PUT /api/v1/personalization/persona 请求体（strict：不接受未知字段）。 */
export const PersonaUpdateRequestSchema = z.strictObject({
  role: z.string().trim().max(PERSONA_ROLE_MAX, `角色不能超过 ${PERSONA_ROLE_MAX} 字`),
  style: PersonaStyleSchema,
  instructions: z
    .string()
    .trim()
    .max(PERSONA_INSTRUCTIONS_MAX, `自定义指令不能超过 ${PERSONA_INSTRUCTIONS_MAX} 字`),
  baseVersion: z.number().int().min(0).optional(),
});
export type PersonaUpdateRequest = z.infer<typeof PersonaUpdateRequestSchema>;

export interface PersonaResponse {
  persona: Persona;
}

export const PERSONA_STYLE_LABELS: Record<PersonaStyle, string> = {
  default: '默认',
  concise: '简洁',
  professional: '专业',
  warm: '温和',
  creative: '创意',
};

export function personaHasContent(input: Partial<PersonaInput> | null | undefined): boolean {
  if (!input) return false;
  return Boolean(input.role?.trim() || input.instructions?.trim() || (input.style && input.style !== 'default'));
}

/**
 * 消息底部 / 上下文条使用的人设标签：
 * - 角色 + 非默认风格：「角色 · 风格」；
 * - 仅角色：角色；仅指令：「自定义指令」；仅非默认风格：风格；
 * - 全空 / 默认：undefined（不显示）。
 */
export function personaLabel(input: Partial<PersonaInput> | null | undefined): string | undefined {
  if (!input) return undefined;
  const role = (input.role ?? '').trim();
  const instructions = (input.instructions ?? '').trim();
  const style = input.style ?? 'default';
  const styleLabel = style !== 'default' ? PERSONA_STYLE_LABELS[style] : '';
  if (role) return styleLabel ? `${role} · ${styleLabel}` : role;
  if (instructions) return '自定义指令';
  if (styleLabel) return styleLabel;
  return undefined;
}

// ---------------------------------------------------------------------------
// 外观（设备级，仅本机；无服务端接口）
// ---------------------------------------------------------------------------

export const THEME_MODES = ['system', 'light', 'dark'] as const;
export const ThemeModeSchema = z.enum(THEME_MODES);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const ACCENT_IDS = ['persimmon', 'teal', 'blue', 'amber'] as const;
export const AccentIdSchema = z.enum(ACCENT_IDS);
export type AccentId = z.infer<typeof AccentIdSchema>;

export const FONT_SIZE_IDS = ['small', 'standard', 'large'] as const;
export const FontSizeIdSchema = z.enum(FONT_SIZE_IDS);
export type FontSizeId = z.infer<typeof FontSizeIdSchema>;

export interface Appearance {
  mode: ThemeMode;
  accent: AccentId;
  font: FontSizeId;
}

export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'system',
  accent: 'persimmon',
  font: 'standard',
};

export const AppearanceSchema = z.strictObject({
  mode: ThemeModeSchema,
  accent: AccentIdSchema,
  font: FontSizeIdSchema,
});

/** 归一化设备端外观：非法 / 缺失字段按默认值补齐（v1.0 本地状态兼容）。 */
export function normalizeAppearance(input: unknown): Appearance {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const mode = ThemeModeSchema.safeParse(record.mode);
  const accent = AccentIdSchema.safeParse(record.accent);
  const font = FontSizeIdSchema.safeParse(record.font);
  return {
    mode: mode.success ? mode.data : DEFAULT_APPEARANCE.mode,
    accent: accent.success ? accent.data : DEFAULT_APPEARANCE.accent,
    font: font.success ? font.data : DEFAULT_APPEARANCE.font,
  };
}

// ---------------------------------------------------------------------------
// 快捷指令（P0）
// ---------------------------------------------------------------------------

export const QUICK_COMMAND_SCOPES = ['all', 'general', 'research', 'document'] as const;
export const QuickCommandScopeSchema = z.enum(QUICK_COMMAND_SCOPES);
export type QuickCommandScope = z.infer<typeof QuickCommandScopeSchema>;

export const QUICK_COMMAND_SOURCES = ['preset', 'user'] as const;
export const QuickCommandSourceSchema = z.enum(QUICK_COMMAND_SOURCES);
export type QuickCommandSource = z.infer<typeof QuickCommandSourceSchema>;

export const QUICK_COMMAND_TITLE_MAX = 20;
export const QUICK_COMMAND_CONTENT_MAX = 500;
export const QUICK_COMMAND_LIMIT = 20;
export const QUICK_COMMAND_PRESETS_COUNT = 4;

export interface QuickCommand {
  id: string;
  title: string;
  content: string;
  scope: QuickCommandScope;
  source: QuickCommandSource;
  sortOrder: number;
  version: number;
  updatedAt: string;
}

export const QuickCommandSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1).max(QUICK_COMMAND_TITLE_MAX),
  content: z.string().min(1).max(QUICK_COMMAND_CONTENT_MAX),
  scope: QuickCommandScopeSchema,
  source: QuickCommandSourceSchema,
  sortOrder: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  updatedAt: z.string(),
});

export const QuickCommandCreateRequestSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, '请填写标题')
    .max(QUICK_COMMAND_TITLE_MAX, `标题不能超过 ${QUICK_COMMAND_TITLE_MAX} 字`),
  content: z
    .string()
    .trim()
    .min(1, '请填写内容')
    .max(QUICK_COMMAND_CONTENT_MAX, `内容不能超过 ${QUICK_COMMAND_CONTENT_MAX} 字`),
  scope: QuickCommandScopeSchema,
});
export type QuickCommandCreateRequest = z.infer<typeof QuickCommandCreateRequestSchema>;

export const QuickCommandUpdateRequestSchema = z
  .strictObject({
    title: z
      .string()
      .trim()
      .min(1, '请填写标题')
      .max(QUICK_COMMAND_TITLE_MAX, `标题不能超过 ${QUICK_COMMAND_TITLE_MAX} 字`)
      .optional(),
    content: z
      .string()
      .trim()
      .min(1, '请填写内容')
      .max(QUICK_COMMAND_CONTENT_MAX, `内容不能超过 ${QUICK_COMMAND_CONTENT_MAX} 字`)
      .optional(),
    scope: QuickCommandScopeSchema.optional(),
    baseVersion: z.number().int().min(0).optional(),
  })
  .refine(
    (value) => value.title !== undefined || value.content !== undefined || value.scope !== undefined,
    { message: '至少需要修改一个字段' },
  );
export type QuickCommandUpdateRequest = z.infer<typeof QuickCommandUpdateRequestSchema>;

export interface QuickCommandListResponse {
  items: QuickCommand[];
  limit: number;
}

export interface QuickCommandResponse {
  item: QuickCommand;
}

export interface QuickCommandPreset {
  title: string;
  content: string;
  scope: QuickCommandScope;
  source: 'preset';
}

/** 首版预置 4 条可编辑 / 可删除示例（每个账号首次读取播种一次，删除后不复活）。 */
export const QUICK_COMMAND_PRESETS: readonly QuickCommandPreset[] = [
  {
    title: '总结成 3 条',
    content: '把上面的内容总结成 3 条要点，每条不超过 20 字。',
    scope: 'all',
    source: 'preset',
  },
  {
    title: '改得更简洁',
    content: '把上面的内容改得更简洁，保留关键信息与结论。',
    scope: 'all',
    source: 'preset',
  },
  {
    title: '研究并给来源',
    content: '研究这个主题，列出至少 5 个来源，并在正文中标注引用。',
    scope: 'research',
    source: 'preset',
  },
  {
    title: '总结文件',
    content: '总结已加载文件的核心结论，并标注真实页码或段落引用。',
    scope: 'document',
    source: 'preset',
  },
];

/** 快捷指令作用域过滤：官方智能体匹配 all / 自身；自建智能体只显示 all。 */
export function quickCommandAppliesTo(scope: QuickCommandScope, agentId: string, customAgent = false): boolean {
  if (scope === 'all') return true;
  if (customAgent) return false;
  return scope === agentId;
}

/** 本地（游客 / 未登录）播种 4 条预置快捷指令；ids 由调用方提供。 */
export function createLocalPresetQuickCommands(
  idFactory: (index: number) => string,
  now: string,
): QuickCommand[] {
  return QUICK_COMMAND_PRESETS.map((preset, index) => ({
    id: idFactory(index),
    title: preset.title,
    content: preset.content,
    scope: preset.scope,
    source: 'preset',
    sortOrder: index + 1,
    version: 1,
    updatedAt: now,
  }));
}

// ---------------------------------------------------------------------------
// P1 预留：记忆与偏好（flag 控制，首版不实现功能）
// ---------------------------------------------------------------------------

export const MEMORY_TAGS = ['preference', 'background', 'constraint'] as const;
export const MemoryTagSchema = z.enum(MEMORY_TAGS);
export type MemoryTag = z.infer<typeof MemoryTagSchema>;

export const MEMORY_TAG_LABELS: Record<MemoryTag, string> = {
  preference: '偏好',
  background: '背景',
  constraint: '约束',
};

export const MEMORY_SOURCES = ['conversation', 'manual', 'edited'] as const;
export const MemorySourceSchema = z.enum(MEMORY_SOURCES);
export type MemorySource = z.infer<typeof MemorySourceSchema>;

export const MEMORY_TEXT_MAX = 200;
export const MEMORY_LIMIT = 100;
export const MEMORY_INJECT_MAX_ITEMS = 20;
export const MEMORY_INJECT_MAX_CHARS = 1200;

export interface MemoryItem {
  id: string;
  text: string;
  tag: MemoryTag;
  source: MemorySource;
  sourceRef?: unknown;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export const MemoryItemSchema = z.strictObject({
  id: z.string().min(1),
  text: z.string().min(1).max(MEMORY_TEXT_MAX),
  tag: MemoryTagSchema,
  source: MemorySourceSchema,
  sourceRef: z.unknown().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int().positive(),
});

/**
 * 共享记忆注入选择器（P1）：≤20 条且总字数 ≤1200 时全量注入；
 * 超出时按调用方排序（最近更新 / 相关性）截断到条数与字数上限；返回实际注入条目。
 */
export function selectMemoriesForInjection<T extends { text: string }>(
  items: readonly T[],
  options: { maxItems?: number; maxChars?: number } = {},
): T[] {
  const maxItems = options.maxItems ?? MEMORY_INJECT_MAX_ITEMS;
  const maxChars = options.maxChars ?? MEMORY_INJECT_MAX_CHARS;
  const selected: T[] = [];
  let chars = 0;
  for (const item of items) {
    if (selected.length >= maxItems) break;
    const text = item.text.trim();
    if (!text) continue;
    if (chars + text.length > maxChars) continue;
    selected.push(item);
    chars += text.length;
  }
  return selected;
}

// ---------------------------------------------------------------------------
// P1 预留：用户自建智能体（flag 控制，首版不实现功能）
// ---------------------------------------------------------------------------

export const AVATAR_ICONS = ['sparkles', 'pen', 'compass', 'book', 'bot'] as const;
export const AvatarIconSchema = z.enum(AVATAR_ICONS);
export type AvatarIcon = z.infer<typeof AvatarIconSchema>;

export const CUSTOM_AGENT_NAME_MAX = 20;
export const CUSTOM_AGENT_PROMPT_MAX = 500;
export const CUSTOM_AGENT_LIMIT = 10;
export const CUSTOM_AGENT_ID_PREFIX = 'ca_';

/** 自建智能体能力硬编码关闭：本版无工具、无知识库、无联网策略（硬门槛）。 */
export const CUSTOM_AGENT_CAPABILITIES = {
  tools: false,
  knowledge: false,
  webSearch: false,
} as const;

export interface CustomAgentCapabilities {
  tools: false;
  knowledge: false;
  webSearch: false;
}

export interface CustomAgent {
  id: string;
  name: string;
  avatarIcon: AvatarIcon;
  prompt: string;
  boundModelId: string;
  boundModelLabel?: string;
  inheritPersona: boolean;
  capabilities: CustomAgentCapabilities;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export const CustomAgentSchema = z.strictObject({
  id: z.string().regex(/^ca_/, '自建智能体 id 必须以 ca_ 开头'),
  name: z.string().min(1).max(CUSTOM_AGENT_NAME_MAX),
  avatarIcon: AvatarIconSchema,
  prompt: z.string().min(1).max(CUSTOM_AGENT_PROMPT_MAX),
  boundModelId: z.string().min(1).max(128),
  boundModelLabel: z.string().max(80).optional(),
  inheritPersona: z.boolean(),
  capabilities: z.strictObject({ tools: z.literal(false), knowledge: z.literal(false), webSearch: z.literal(false) }),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int().positive(),
});

// ---------------------------------------------------------------------------
// 校验辅助（字段级问题，供路由与客户端共用）
// ---------------------------------------------------------------------------

export interface FieldIssue {
  path: string;
  message: string;
}

function toIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

export function validatePersonaInput(
  input: unknown,
): { ok: true; value: PersonaInput } | { ok: false; issues: FieldIssue[] } {
  const parsed = PersonaInputSchema.safeParse(input);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, issues: toIssues(parsed.error) };
}

export function validateQuickCommandCreateInput(
  input: unknown,
): { ok: true; value: QuickCommandCreateRequest } | { ok: false; issues: FieldIssue[] } {
  const parsed = QuickCommandCreateRequestSchema.safeParse(input);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, issues: toIssues(parsed.error) };
}
