import type { BuiltinModelId } from '@yai/shared';

export interface GatewayMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GatewayStreamInput {
  modelId: BuiltinModelId;
  messages: GatewayMessage[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

export interface GatewayStreamOutput {
  text: string;
  usage: { inputTokens?: number; outputTokens?: number };
  quotaCharged: number;
}

/**
 * 内置模型网关：把「YAI 极速 / 深度」映射到真实上游，对上层屏蔽厂商与模型名。
 * 自有模型不经过此网关（设备端直连服务商）。
 */
export interface ModelGateway {
  streamChat(input: GatewayStreamInput): Promise<GatewayStreamOutput>;
}
