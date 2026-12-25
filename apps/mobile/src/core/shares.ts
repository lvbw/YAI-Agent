import type {
  Artifact,
  CreateShareRequest,
  ShareListItemStatus,
  ShareListResponse,
  Source,
} from '@yai/shared';
import { formatDateTime } from './format';
import type { ChatMessageItem, ConversationSession } from './types';

export type ShareListItem = ShareListResponse['shares'][number];
export type ShareTone = 'neutral' | 'primary' | 'amber' | 'danger';

const MAX_SHARE_MESSAGES = 200;
const MAX_SHARE_TEXT = 20_000;
const MAX_SHARE_SOURCES = 50;

export interface ShareRequestOptions {
  /** 隐藏附件与文档引用（页码 / 段落 / 原文摘录）；仍保留公网来源标题与链接。 */
  hideAttachments?: boolean;
}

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

function isAttachmentSource(source: Source): boolean {
  return Boolean(source.attachmentId || source.page || source.paragraph || source.quote);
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

function dedupeShareSources(sources: Source[], hideAttachments: boolean): Source[] {
  const deduped = dedupeSources(sources);
  return hideAttachments ? deduped.filter((source) => !isAttachmentSource(source)) : deduped;
}

function toShareMessage(message: ChatMessageItem): CreateShareRequest['messages'][number] | null {
  if (message.role !== 'user' && message.role !== 'assistant') return null;
  const text = message.text.trim().slice(0, MAX_SHARE_TEXT);
  if (!text) return null;
  return {
    role: message.role,
    text,
    ...(message.role === 'assistant' && message.modelName
      ? { modelName: message.modelName.trim().slice(0, 80) }
      : {}),
  };
}

function normalizeShareTitle(raw: string, fallback: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 200) || fallback;
}

/**
 * 从当前会话构造只读分享请求（白名单字段，严格符合 @yai/shared CreateShareRequest）。
 * 只包含对话文本、模型名称、来源与产物；不包含任何 Key、请求头或本机配置。
 */
export function buildShareRequestFromSession(
  session: ConversationSession,
  options: ShareRequestOptions = {},
): CreateShareRequest | null {
  const hideAttachments = options.hideAttachments === true;
  const messages: CreateShareRequest['messages'] = [];
  for (const message of session.messages) {
    const shared = toShareMessage(message);
    if (shared) messages.push(shared);
  }
  const trimmed = messages.slice(-MAX_SHARE_MESSAGES);
  if (trimmed.length === 0) return null;

  const firstUser = session.messages.find((message) => message.role === 'user' && message.text.trim());
  const rawTitle =
    session.title && session.title.trim() && session.title.trim() !== '新会话'
      ? session.title
      : firstUser?.text ?? 'YAI 对话分享';
  const title = normalizeShareTitle(rawTitle, 'YAI 对话分享');

  const sourcePool: Source[] = [];
  let artifact: Artifact | undefined;
  for (const message of session.messages) {
    if (message.role !== 'assistant') continue;
    if (message.sources) sourcePool.push(...message.sources);
    if (message.artifact) artifact = message.artifact;
  }
  const sources = dedupeShareSources(sourcePool, hideAttachments);

  return {
    title,
    messages: trimmed,
    ...(sources.length > 0 ? { sources } : {}),
    ...(artifact ? { artifact } : {}),
    ...(hideAttachments ? { hideAttachments: true } : {}),
  };
}

/**
 * 单条消息分享：只包含该条消息的文本 / 模型标注以及该消息自己的来源与产物。
 * 系统提示、空消息或不存在消息不可分享；同样只输出白名单字段。
 */
export function buildShareRequestForMessage(
  session: ConversationSession,
  messageId: string,
  options: ShareRequestOptions = {},
): CreateShareRequest | null {
  const message = session.messages.find((item) => item.id === messageId);
  if (!message) return null;
  const shared = toShareMessage(message);
  if (!shared) return null;
  const hideAttachments = options.hideAttachments === true;

  const normalized = message.text.replace(/\s+/g, ' ').trim();
  const title = normalizeShareTitle(
    message.role === 'assistant' ? `YAI 回答：${normalized}` : normalized,
    'YAI 消息分享',
  );
  const sources =
    message.role === 'assistant' && message.sources
      ? dedupeShareSources(message.sources, hideAttachments)
      : [];
  const artifact = message.role === 'assistant' ? message.artifact : undefined;

  return {
    title,
    messages: [shared],
    ...(sources.length > 0 ? { sources } : {}),
    ...(artifact ? { artifact } : {}),
    ...(hideAttachments ? { hideAttachments: true } : {}),
  };
}
