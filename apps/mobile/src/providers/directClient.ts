import { fetch as expoFetch } from 'expo/fetch';
import {
  streamByokChat,
  testByokConnection,
  type ByokChatMessage,
  type ByokStreamOptions,
  type ByokStreamResult,
  type ByokTestResult,
  type CustomModelConfig,
  type FetchLike,
} from '@yai/shared';

/**
 * BYOK 设备端直连。
 * 使用 expo/fetch 以支持原生流式响应；请求只发往用户配置的服务商 / 本机 Ollama，
 * 不经过 YAI 服务端，也不扣平台额度。
 */
const deviceFetch = expoFetch as unknown as FetchLike;

type ByokConfig = Pick<CustomModelConfig, 'providerId' | 'name' | 'baseUrl' | 'apiKey' | 'model'>;

export function testConnectionOnDevice(config: ByokConfig, signal?: AbortSignal): Promise<ByokTestResult> {
  return testByokConnection(config, { fetchImpl: deviceFetch, ...(signal ? { signal } : {}) });
}

export function streamChatOnDevice(
  config: ByokConfig,
  messages: ByokChatMessage[],
  options: ByokStreamOptions,
): Promise<ByokStreamResult> {
  return streamByokChat(config, messages, { ...options, fetchImpl: deviceFetch });
}
