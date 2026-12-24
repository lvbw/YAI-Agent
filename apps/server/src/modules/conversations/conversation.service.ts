import {
  ERROR_CODES,
  type AgentId,
  type Source,
  type TaskStep,
  type Usage,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import type {
  FinishReason,
  MessageRecord,
  MessageRepository,
  SessionRepository,
} from '../../db/repositories';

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
    });
    await this.sessions.touch(input.sessionId);
    return message;
  }
}
