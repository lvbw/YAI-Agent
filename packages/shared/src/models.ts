import { z } from 'zod';

/**
 * 模型来源、服务商预设与内置模型定义。
 * 这里只放「可公开」的信息：服务端与客户端共享，不含任何密钥。
 */

export const BUILTIN_MODEL_IDS = ['builtin-fast', 'builtin-deep'] as const;
export const BuiltinModelIdSchema = z.enum(BUILTIN_MODEL_IDS);
export type BuiltinModelId = z.infer<typeof BuiltinModelIdSchema>;

export const AGENT_IDS = ['general', 'research', 'document'] as const;
export const AgentIdSchema = z.enum(AGENT_IDS);
export type AgentId = z.infer<typeof AgentIdSchema>;

/** 与原型保持一致的五个自有模型入口 id。 */
export const PROVIDER_IDS = ['openai', 'anthropic', 'deepseek', 'custom', 'ollama'] as const;
export const ProviderIdSchema = z.enum(PROVIDER_IDS);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export interface BuiltinModel {
  id: BuiltinModelId;
  name: string;
  description: string;
  contextLabel: string;
  /** 对用户展示的预估额度范围（点/次）。 */
  estimate: { min: number; max: number };
  badge: string;
  default: boolean;
}

export const BUILTIN_MODELS: readonly BuiltinModel[] = [
  {
    id: 'builtin-fast',
    name: 'YAI 极速',
    description: '日常问答、改写与轻量任务',
    contextLabel: '128K 上下文',
    estimate: { min: 1, max: 2 },
    badge: '零配置',
    default: true,
  },
  {
    id: 'builtin-deep',
    name: 'YAI 深度',
    description: '研究、复杂推理与长文任务',
    contextLabel: '256K 上下文',
    estimate: { min: 6, max: 12 },
    badge: '更强推理',
    default: false,
  },
];

export function getBuiltinModel(id: BuiltinModelId): BuiltinModel {
  const found = BUILTIN_MODELS.find((model) => model.id === id);
  if (!found) throw new Error(`Unknown builtin model: ${id}`);
  return found;
}

export type ProviderProtocol = 'openai-compatible' | 'anthropic';

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  protocol: ProviderProtocol;
  defaultName: string;
  defaultBaseUrl: string;
  defaultModel: string;
  /** 云端入口 Key 必填；Ollama 允许空 Key。 */
  keyRequired: boolean;
  keyHint: string;
  /** 是否为本地端点（请求不出局域网）。 */
  local: boolean;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai-compatible',
    defaultName: '我的 OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5-mini',
    keyRequired: true,
    keyHint: 'sk-...',
    local: false,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    protocol: 'anthropic',
    defaultName: '我的 Claude',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    keyRequired: true,
    keyHint: 'sk-ant-...',
    local: false,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai-compatible',
    defaultName: '我的 DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    keyRequired: true,
    keyHint: 'sk-...',
    local: false,
  },
  {
    id: 'custom',
    label: 'OpenAI 兼容',
    protocol: 'openai-compatible',
    defaultName: '我的模型',
    defaultBaseUrl: '',
    defaultModel: '',
    keyRequired: true,
    keyHint: 'sk-...',
    local: false,
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    protocol: 'openai-compatible',
    defaultName: '本地 Ollama',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen3:8b',
    keyRequired: false,
    keyHint: '本地服务无需 Key',
    local: true,
  },
];

export function getProviderPreset(id: ProviderId): ProviderPreset {
  const found = PROVIDER_PRESETS.find((preset) => preset.id === id);
  if (!found) throw new Error(`Unknown provider: ${id}`);
  return found;
}

/**
 * 自有模型配置。apiKey 只存在于设备安全存储与单次请求内存中，
 * 不得进入服务端请求体、日志、导出包或云同步。
 */
export interface CustomModelConfig {
  id: string;
  providerId: ProviderId;
  name: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
}

/** 可安全同步 / 导出的模型元数据（永不含 apiKey）。 */
export type CustomModelMeta = Omit<CustomModelConfig, 'apiKey'> & {
  source: 'custom' | 'local';
  status: 'connected';
};

export type ModelRef =
  | { source: 'builtin'; id: BuiltinModelId }
  | { source: 'custom'; id: string }
  | { source: 'local'; id: string };

export function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

/** 判断 Base URL 是否指向本机 / 局域网（允许 http，请求不出局域网）。 */
export function isLocalEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host === 'host.docker.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost')
    ) {
      return true;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
    const match = /^172\.(\d{1,3})\./.exec(host);
    if (match) {
      const second = Number(match[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}
