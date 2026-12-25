import {
  BUILTIN_MODELS,
  getAgent,
  getBuiltinModel,
  getProviderPreset,
  isLocalEndpoint,
  type AgentId,
  type BuiltinModelId,
  type CustomModelMeta,
  type ModelRef,
} from '@yai/shared';
import type { AppState } from './types';

export function modelKey(ref: ModelRef): string {
  return `${ref.source}:${ref.id}`;
}

export function sameModelRef(left: ModelRef, right: ModelRef): boolean {
  return left.source === right.source && left.id === right.id;
}

export function isBuiltinRef(ref: ModelRef): ref is { source: 'builtin'; id: BuiltinModelId } {
  return ref.source === 'builtin';
}

export function isBuiltinModelId(value: string): value is BuiltinModelId {
  return BUILTIN_MODELS.some((model) => model.id === value);
}

export function getCustomModel(state: Pick<AppState, 'customModels'>, id: string): CustomModelMeta | null {
  return state.customModels.find((model) => model.id === id) ?? null;
}

/** 把任意选择归一化为当前可用模型；无效时回退到 YAI 极速。 */
export function normalizeModelRef(
  customModels: readonly CustomModelMeta[],
  ref: ModelRef | null | undefined,
): ModelRef {
  if (ref?.source === 'builtin' && isBuiltinModelId(ref.id)) return ref;
  if (ref && (ref.source === 'custom' || ref.source === 'local')) {
    const meta = customModels.find((model) => model.id === ref.id);
    if (meta) return { source: meta.source, id: meta.id };
  }
  return { source: 'builtin', id: 'builtin-fast' };
}

export function resolveModel(state: Pick<AppState, 'customModels'>, ref: ModelRef): {
  ref: ModelRef;
  name: string;
  source: 'builtin' | 'custom' | 'local';
  builtinId?: BuiltinModelId;
  meta?: CustomModelMeta;
} {
  const normalized = normalizeModelRef(state.customModels, ref);
  if (normalized.source === 'builtin') {
    const builtin = getBuiltinModel(normalized.id);
    return { ref: normalized, name: builtin.name, source: 'builtin', builtinId: builtin.id };
  }
  const meta = getCustomModel(state, normalized.id);
  if (meta) {
    return { ref: { source: meta.source, id: meta.id }, name: meta.name, source: meta.source, meta };
  }
  return { ref: { source: 'builtin', id: 'builtin-fast' }, name: getBuiltinModel('builtin-fast').name, source: 'builtin', builtinId: 'builtin-fast' };
}

export function modelDisplayName(state: Pick<AppState, 'customModels'>, ref: ModelRef): string {
  return resolveModel(state, ref).name;
}

export function modelSourceLabel(source: 'builtin' | 'custom' | 'local'): string {
  if (source === 'builtin') return '内置模型';
  if (source === 'local') return '本地模型';
  return '自有模型';
}

export function hostFromBaseUrl(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl.replace(/^https?:\/\//i, '').split('/')[0] ?? baseUrl;
  }
}

export function providerLabel(providerId: CustomModelMeta['providerId']): string {
  return getProviderPreset(providerId).label;
}

/** 上下文条文案：始终说明数据去向与是否扣平台额度。 */
export function dataDestinationText(state: Pick<AppState, 'customModels'>, ref: ModelRef): string {
  const resolved = resolveModel(state, ref);
  if (resolved.source === 'builtin') {
    return '内置模型 · 数据发往 YAI 云 · 默认不用于训练';
  }
  const meta = resolved.meta;
  if (!meta) return '内置模型 · 数据发往 YAI 云';
  const host = hostFromBaseUrl(meta.baseUrl);
  if (resolved.source === 'local' || isLocalEndpoint(meta.baseUrl)) {
    return `本地模型 · 请求发往本机 / 局域网（${host}）· 不扣平台额度`;
  }
  return `自有模型 · 直连 ${host} · 不扣平台额度 · 对话记录仅保存在本机`;
}

export function dataDestinationShort(state: Pick<AppState, 'customModels'>, ref: ModelRef): string {
  const resolved = resolveModel(state, ref);
  if (resolved.source === 'builtin') return '内置模型 · YAI 云';
  const meta = resolved.meta;
  if (!meta) return '内置模型 · YAI 云';
  if (resolved.source === 'local' || isLocalEndpoint(meta.baseUrl)) return '本地模型 · 本机 / 局域网';
  return `自有模型 · 直连 ${hostFromBaseUrl(meta.baseUrl)}`;
}

export function builtinEstimateText(modelId: BuiltinModelId): string {
  const model = getBuiltinModel(modelId);
  return `约 ${model.estimate.min}–${model.estimate.max} 点 / 次`;
}

export function builtinContextText(modelId: BuiltinModelId): string {
  return getBuiltinModel(modelId).contextLabel;
}

export function agentDefaultBuiltinId(agentId: AgentId): BuiltinModelId {
  return getAgent(agentId).defaultModelId;
}

export function customModelToRef(meta: CustomModelMeta): ModelRef {
  return { source: meta.source, id: meta.id };
}
