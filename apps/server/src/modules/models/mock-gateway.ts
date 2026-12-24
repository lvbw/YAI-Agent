import { getBuiltinModel } from '@yai/shared';
import { sleep } from '../../lib/sse';
import type { GatewayStreamInput, GatewayStreamOutput, ModelGateway } from './model-gateway';

function buildMockReply(userText: string): string {
  const preview = userText.replace(/\s+/g, ' ').trim().slice(0, 60);
  return [
    '收到，我先给你一个可直接使用的版本：',
    '',
    `1. 已记录你的问题：「${preview}${userText.length > 60 ? '…' : ''}」`,
    '2. 当前是脚手架 Mock 模式（YAI_MODEL_MODE=mock），未调用真实上游模型。',
    '3. 接入 YAI 云网关后，这里会返回真实模型的流式结果；停止、重试与额度扣减逻辑已经就绪。',
    '',
    '你可以继续追问，或切换到研究 / 文档助手体验任务事件协议。',
  ].join('\n');
}

function chunkText(text: string, size: number): string[] {
  const chars = Array.from(text);
  const chunks: string[] = [];
  for (let index = 0; index < chars.length; index += size) {
    chunks.push(chars.slice(index, index + size).join(''));
  }
  return chunks;
}

/** 本地演示网关：输出确定性的流式文本，便于端到端联调 SSE 与额度。 */
export class MockModelGateway implements ModelGateway {
  private readonly delayMs: number;

  constructor(options: { delayMs?: number } = {}) {
    this.delayMs = options.delayMs ?? 12;
  }

  async streamChat(input: GatewayStreamInput): Promise<GatewayStreamOutput> {
    const lastUser = [...input.messages].reverse().find((message) => message.role === 'user')?.content ?? '';
    const text = buildMockReply(lastUser);
    for (const chunk of chunkText(text, 10)) {
      await sleep(this.delayMs, input.signal);
      input.onDelta(chunk);
    }
    const model = getBuiltinModel(input.modelId);
    return {
      text,
      usage: {
        inputTokens: Math.ceil(lastUser.length / 4),
        outputTokens: Math.ceil(text.length / 4),
      },
      quotaCharged: input.modelId === 'builtin-deep' ? Math.max(6, model.estimate.min) : Math.max(1, model.estimate.min + 1),
    };
  }
}
