import { fetch as expoFetch } from 'expo/fetch';
import {
  assemblePrompt,
  streamByokChat,
  testByokConnection,
  type AssemblePromptInput,
  type AssembledPrompt,
  type ByokChatMessage,
  type ByokStreamOptions,
  type ByokStreamResult,
  type ByokTestResult,
  type CustomModelConfig,
  type FetchLike,
  type MessageMeta,
} from '@yai/shared';

/**
 * BYOK 设备端直连。
 * 使用 expo/fetch 以支持原生流式响应；请求只发往用户配置的服务商 / 本机 Ollama，
 * 不经过 YAI 服务端，也不扣平台额度。
 *
 * v1.1：直连前调用共享 assemblePrompt 注入安全 / 任务契约 / 人设 / 风格（与内置模型共用同一实现）；
 * 不改变密钥边界与计费，不复制 Key，不把请求转发到 YAI 服务端。
 */
const deviceFetch = expoFetch as unknown as FetchLike;

type ByokConfig = Pick<CustomModelConfig, 'providerId' | 'name' | 'baseUrl' | 'apiKey' | 'model'>;

export type DevicePromptInput = Pick<
  AssemblePromptInput,
  'agentId' | 'persona' | 'memories' | 'memoryEnabled' | 'customAgent' | 'taskContract'
>;

export function testConnectionOnDevice(config: ByokConfig, signal?: AbortSignal): Promise<ByokTestResult> {
  return testByokConnection(config, { fetchImpl: deviceFetch, ...(signal ? { signal } : {}) });
}

/** 设备端直连前组装提示词（与内置模型共用共享 PromptAssembler）。 */
export function prepareByokPrompt(input: DevicePromptInput): AssembledPrompt {
  return assemblePrompt(input);
}

/** 由组装结果生成消息 meta 快照（人设标签 / 实际注入记忆条数 / 提示词版本）。 */
export function promptMetaFromAssembled(assembled: AssembledPrompt): MessageMeta {
  return {
    ...(assembled.personaLabel ? { personaLabel: assembled.personaLabel } : {}),
    ...(assembled.memoryCount > 0 ? { memoryCount: assembled.memoryCount } : {}),
    promptVersion: assembled.version,
  };
}

export interface DeviceStreamOptions extends ByokStreamOptions {
  /** 提示词编排输入；缺省使用通用助手 + 空人设。 */
  prompt?: DevicePromptInput;
}

export interface DeviceStreamResult extends ByokStreamResult {
  meta: MessageMeta;
}

export async function streamChatOnDevice(
  config: ByokConfig,
  messages: ByokChatMessage[],
  options: DeviceStreamOptions,
): Promise<DeviceStreamResult> {
  const { prompt, ...streamOptions } = options;
  const assembled = assemblePrompt(prompt ?? { agentId: 'general' });
  const meta = promptMetaFromAssembled(assembled);
  const withSystem: ByokChatMessage[] = [
    { role: 'system', content: assembled.systemText },
    ...messages,
  ];
  const result = await streamByokChat(config, withSystem, { ...streamOptions, fetchImpl: deviceFetch });
  return { ...result, meta };
}
