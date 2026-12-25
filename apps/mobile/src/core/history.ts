import type { ByokChatMessage } from '@yai/shared';
import { getSession } from './state';
import type { AppState } from './types';

/** 构造设备端直连自有模型的历史消息（仅文本；系统切换提示不发送给模型）。 */
export function buildByokHistory(
  state: AppState,
  sessionId: string,
  options: { excludeMessageId?: string } = {},
): ByokChatMessage[] {
  const session = getSession(state, sessionId);
  if (!session) return [];
  const result: ByokChatMessage[] = [];
  for (const message of session.messages) {
    if (message.role === 'system') continue;
    if (options.excludeMessageId && message.id === options.excludeMessageId) continue;
    const content = message.text.trim();
    if (!content) continue;
    result.push({ role: message.role, content: content.slice(0, 32_000) });
  }
  return result.slice(-100);
}
