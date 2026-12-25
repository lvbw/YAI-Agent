import {
  ERROR_CODES,
  type AgentId,
  type MessageMeta,
  type Source,
  type TaskStep,
  type Usage,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import { decodeCursor, encodeCursor, type CursorSpec } from '../../lib/pagination';
import type {
  FinishReason,
  MessageRecord,
  MessageRepository,
  SessionRecord,
  SessionRepository,
} from '../../db/repositories';

const SESSION_CURSOR_SPEC: CursorSpec = {
  keys: ['updatedAt', 'createdAt', 'id'],
  dateKeys: ['updatedAt', 'createdAt'],
};

const MESSAGE_CURSOR_SPEC: CursorSpec = {
  keys: ['createdAt', 'id'],
  dateKeys: ['createdAt'],
  uuidKeys: ['id'],
};

export interface BeginTurnInput {
  sessionId: string;
  userId: string;
  agentId: AgentId;
  userContent: string;
  /** 重新生成时复用原用户消息，不重复插入。 */
  skipUserMessage?: boolean;
}

export interface RecordAssistantInput {
  id: string;
  sessionId: string;
  content: string;
  modelLabel: string;
  steps?: TaskStep[];
  sources?: Source[];
  artifactId?: string | null;
  usage?: Usage | null;
  finishReason: FinishReason;
  /** v1.1 消息元数据快照（人设标签 / 记忆条数 / 自建智能体 / 提示词版本）。 */
  meta?: MessageMeta;
}

function buildTitle(userContent: string): string {
  const normalized = userContent.replace(/\s+/g, ' ').trim().slice(0, 40);
  return normalized || '新会话';
}

/** 会话与消息持久化编排：每个智能体独立会话，消息保留模型标注、步骤、来源与用量。 */
export class ConversationService {
  private readonly sessions: SessionRepository;
  private readonly messages: MessageRepository;

  constructor(deps: { sessions: SessionRepository; messages: MessageRepository }) {
    this.sessions = deps.sessions;
    this.messages = deps.messages;
  }

  async beginTurn(input: BeginTurnInput): Promise<void> {
    const existing = await this.sessions.findById(input.sessionId);
    if (existing) {
      if (existing.userId !== input.userId) {
        throw new AppError(ERROR_CODES.NOT_FOUND, '会话不存在或无权访问', { statusCode: 404 });
      }
      if (existing.agentId !== input.agentId) {
        throw new AppError(ERROR_CODES.INVALID_REQUEST, '会话与当前智能体不匹配', { statusCode: 400 });
      }
      await this.sessions.touch(input.sessionId);
    } else {
      await this.sessions.getOrCreate({
        id: input.sessionId,
        userId: input.userId,
        agentId: input.agentId,
        title: buildTitle(input.userContent),
      });
    }

    if (!input.skipUserMessage && input.userContent) {
      await this.messages.create({
        sessionId: input.sessionId,
        role: 'user',
        content: input.userContent,
      });
    }
  }

  async recordAssistantMessage(input: RecordAssistantInput): Promise<MessageRecord> {
    const message = await this.messages.create({
      id: input.id,
      sessionId: input.sessionId,
      role: 'assistant',
      content: input.content,
      modelSource: 'builtin',
      modelLabel: input.modelLabel,
      steps: input.steps && input.steps.length > 0 ? input.steps : null,
      sources: input.sources ?? null,
      artifactId: input.artifactId ?? null,
      usage: input.usage ?? null,
      finishReason: input.finishReason,
      meta: input.meta ?? {},
    });
    await this.sessions.touch(input.sessionId);
    return message;
  }

  /** 账号会话云同步：列出当前用户会话（可按智能体过滤，支持游标分页）。 */
  async listSessionsPage(
    userId: string,
    options: { agentId?: AgentId; limit?: number; cursor?: string } = {},
  ): Promise<{ sessions: SessionRecord[]; nextCursor: string | null }> {
    const decoded = decodeCursor(options.cursor, SESSION_CURSOR_SPEC);
    const before = decoded
      ? {
          updatedAt: new Date(decoded.updatedAt!),
          createdAt: new Date(decoded.createdAt!),
          id: decoded.id!,
        }
      : undefined;
    const fetchLimit = options.limit !== undefined ? options.limit + 1 : undefined;
    const records = await this.sessions.listByUser(userId, {
      ...(options.agentId ? { agentId: options.agentId } : {}),
      ...(fetchLimit !== undefined ? { limit: fetchLimit } : {}),
      ...(before ? { before } : {}),
    });
    if (options.limit !== undefined && records.length > options.limit) {
      const sessions = records.slice(0, options.limit);
      const last = sessions[sessions.length - 1]!;
      return {
        sessions,
        nextCursor: encodeCursor({
          updatedAt: last.updatedAt.toISOString(),
          createdAt: last.createdAt.toISOString(),
          id: last.id,
        }),
      };
    }
    return { sessions: records, nextCursor: null };
  }

  /** 兼容既有调用：只返回会话数组。 */
  async listSessions(
    userId: string,
    options: { agentId?: AgentId; limit?: number; cursor?: string } = {},
  ): Promise<SessionRecord[]> {
    return (await this.listSessionsPage(userId, options)).sessions;
  }

  /** 读取单个会话并校验归属；非本人 / 不存在统一 404，避免泄露会话存在性。 */
  async getOwnedSession(userId: string, sessionId: string): Promise<SessionRecord> {
    const session = await this.sessions.findById(sessionId);
    if (!session || session.userId !== userId) {
      throw new AppError(ERROR_CODES.NOT_FOUND, '会话不存在或无权访问', { statusCode: 404 });
    }
    return session;
  }

  /** 创建 / 幂等复用会话；id 已存在但属于其他用户或无权限时 404。 */
  async createSession(input: {
    userId: string;
    id?: string;
    agentId: AgentId;
    title?: string | null;
  }): Promise<SessionRecord> {
    if (input.id) {
      const existing = await this.sessions.findById(input.id);
      if (existing) {
        if (existing.userId !== input.userId) {
          throw new AppError(ERROR_CODES.NOT_FOUND, '会话不存在或无权访问', { statusCode: 404 });
        }
        if (existing.agentId !== input.agentId) {
          throw new AppError(ERROR_CODES.INVALID_REQUEST, '会话与智能体不匹配', { statusCode: 400 });
        }
        return existing;
      }
    }
    return this.sessions.getOrCreate({
      ...(input.id ? { id: input.id } : {}),
      userId: input.userId,
      agentId: input.agentId,
      title: input.title ?? null,
    });
  }

  async updateSession(
    userId: string,
    sessionId: string,
    patch: { title?: string | null },
  ): Promise<SessionRecord> {
    await this.getOwnedSession(userId, sessionId);
    const updated = await this.sessions.touch(sessionId, patch);
    if (!updated) {
      throw new AppError(ERROR_CODES.NOT_FOUND, '会话不存在或无权访问', { statusCode: 404 });
    }
    return updated;
  }

  async deleteSession(userId: string, sessionId: string): Promise<void> {
    await this.getOwnedSession(userId, sessionId);
    const deleted = await this.sessions.delete(sessionId);
    if (!deleted) {
      throw new AppError(ERROR_CODES.NOT_FOUND, '会话不存在或无权访问', { statusCode: 404 });
    }
  }

  async listSessionMessagesPage(
    userId: string,
    sessionId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<{ session: SessionRecord; messages: MessageRecord[]; nextCursor: string | null }> {
    const session = await this.getOwnedSession(userId, sessionId);
    const decoded = decodeCursor(options.cursor, MESSAGE_CURSOR_SPEC);
    const before = decoded
      ? { createdAt: new Date(decoded.createdAt!), id: decoded.id! }
      : undefined;
    const fetchLimit = options.limit !== undefined ? options.limit + 1 : undefined;
    const records = await this.messages.listBySession(sessionId, {
      ...(fetchLimit !== undefined ? { limit: fetchLimit } : {}),
      ...(before ? { before } : {}),
    });
    if (options.limit !== undefined && records.length > options.limit) {
      // 仓储按时间正序返回窗口内消息；保留最新 limit 条，并从最旧一条继续向前翻页。
      const messages = records.slice(records.length - options.limit);
      const oldest = messages[0]!;
      return {
        session,
        messages,
        nextCursor: encodeCursor({
          createdAt: oldest.createdAt.toISOString(),
          id: oldest.id,
        }),
      };
    }
    return { session, messages: records, nextCursor: null };
  }

  /** 兼容既有调用：只返回会话与消息数组。 */
  async listSessionMessages(
    userId: string,
    sessionId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<{ session: SessionRecord; messages: MessageRecord[] }> {
    const page = await this.listSessionMessagesPage(userId, sessionId, options);
    return { session: page.session, messages: page.messages };
  }
}
