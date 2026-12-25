import type {
  Artifact,
  CreateShareRequest,
  ShareListItemStatus,
  ShareListResponse,
  Source,
} from '@yai/shared';
import { formatDateTime } from './format';
import type { ConversationSession } from './types';

export type ShareListItem = ShareListResponse['shares'][number];
export type ShareTone = 'neutral' | 'primary' | 'amber' | 'danger';

const MAX_SHARE_MESSAGES = 200;
const MAX_SHARE_TEXT = 20_000;
const MAX_SHARE_SOURCES = 50;

export function shareStatusLabel(status: ShareListItemStatus): string {
  if (status === 'active') return '有效';
  if (status === 'revoked') return '已撤销';
  return '已过期';
}

export function shareStatusTone(status: ShareListItemStatus): ShareTone {
  if (status === 'active') return 'primary';
  if (status === 'revoked') return 'danger';
  return 'amber';
}

export function shareIsActive(status: ShareListItemStatus): boolean {
  return status === 'active';
}

export function shareLifecycleText(
  share: Pick<ShareListItem, 'status' | 'expiresAt' | 'revokedAt'>,
): string {
  if (share.status === 'revoked') {
    return share.revokedAt ? `撤销于 ${formatDateTime(share.revokedAt)}` : '已撤销';
  }
  if (share.status === 'expired') {
    return share.expiresAt ? `过期于 ${formatDateTime(share.expiresAt)}` : '已过期';
  }
  return share.expiresAt ? `有效期至 ${formatDateTime(share.expiresAt)}` : '长期有效（可随时撤销）';
}

function dedupeSources(sources: Source[]): Source[] {
  const seen = new Set<string>();
  const result: Source[] = [];
  for (const source of sources) {
    if (result.length >= MAX_SHARE_SOURCES) break;
    const key = [source.id, source.url ?? '', source.title, source.page ?? '', source.paragraph ?? '', source.quote ?? ''].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(source);
  }
  return result;
}

/**
 * 从当前会话构造只读分享请求（白名单字段，严格符合 @yai/shared CreateShareRequest）。
 * 只包含对话文本、模型名称、来源与产物；不包含任何 Key、请求头或本机配置。
 */
export function buildShareRequestFromSession(session: ConversationSession): CreateShareRequest | null {
  const messages: CreateShareRequest['messages'] = [];
  for (const message of session.messages) {
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    const text = message.text.trim().slice(0, MAX_SHARE_TEXT);
    if (!text) continue;
    messages.push({
      role: message.role,
      text,
      ...(message.role === 'assistant' && message.modelName
        ? { modelName: message.modelName.trim().slice(0, 80) }
        : {}),
    });
  }
  const trimmed = messages.slice(-MAX_SHARE_MESSAGES);
  if (trimmed.length === 0) return null;

  const firstUser = session.messages.find((message) => message.role === 'user' && message.text.trim());
  const rawTitle =
    session.title && session.title.trim() && session.title.trim() !== '新会话'
      ? session.title
      : firstUser?.text ?? 'YAI 对话分享';
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 200) || 'YAI 对话分享';

  const sourcePool: Source[] = [];
  let artifact: Artifact | undefined;
  for (const message of session.messages) {
    if (message.role !== 'assistant') continue;
    if (message.sources) sourcePool.push(...message.sources);
    if (message.artifact) artifact = message.artifact;
  }
  const sources = dedupeSources(sourcePool);

  return {
    title,
    messages: trimmed,
    ...(sources.length > 0 ? { sources } : {}),
    ...(artifact ? { artifact } : {}),
  };
}
