import type { FastifyInstance } from 'fastify';
import type { ZodType } from 'zod';
import {
  CreateSessionRequestSchema,
  ERROR_CODES,
  ListMessagesQuerySchema,
  ListSessionsQuerySchema,
  UpdateSessionRequestSchema,
  type SessionListResponse,
  type SessionMessage,
  type SessionMessagesResponse,
  type SessionResponse,
  type SessionSummary,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { ConversationService } from '../modules/conversations/conversation.service';
import type { MessageRecord, SessionRecord } from '../db/repositories';

function parseInput<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, '请求参数不合法', {
      statusCode: 400,
      details: {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }
  return parsed.data;
}

export function toSessionSummary(record: SessionRecord): SessionSummary {
  return {
    id: record.id,
    agentId: record.agentId,
    title: record.title,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toSessionMessage(record: MessageRecord): SessionMessage {
  return {
    id: record.id,
    sessionId: record.sessionId,
    role: record.role,
    content: record.content,
    modelSource: record.modelSource,
    modelLabel: record.modelLabel,
    steps: record.steps,
    sources: record.sources,
    artifactId: record.artifactId,
    usage: record.usage,
    finishReason: record.finishReason,
    ...(record.meta && Object.keys(record.meta).length > 0 ? { meta: record.meta } : {}),
    createdAt: record.createdAt.toISOString(),
  };
}

/**
 * 会话云同步：GET/POST /api/v1/sessions、GET/PATCH/DELETE /sessions/:id、GET /sessions/:id/messages。
 * 仅当前登录用户可访问自己的会话；非本人 / 不存在统一 404。
 */
export function registerSessionRoutes(
  app: FastifyInstance,
  deps: { conversations: ConversationService; auth: AuthService },
): void {
  app.get('/api/v1/sessions', async (request): Promise<SessionListResponse> => {
    const session = await requireAuth(request, deps.auth);
    const query = parseInput(ListSessionsQuerySchema, request.query);
    const page = await deps.conversations.listSessionsPage(session.userId, {
      ...(query.agentId ? { agentId: query.agentId } : {}),
      ...(query.limit ? { limit: query.limit } : {}),
      ...(query.cursor ? { cursor: query.cursor } : {}),
    });
    return {
      sessions: page.sessions.map(toSessionSummary),
      nextCursor: page.nextCursor,
    };
  });

  app.post('/api/v1/sessions', async (request, reply): Promise<SessionResponse> => {
    const session = await requireAuth(request, deps.auth);
    const input = parseInput(CreateSessionRequestSchema, request.body);
    const record = await deps.conversations.createSession({
      userId: session.userId,
      ...(input.id ? { id: input.id } : {}),
      agentId: input.agentId,
      ...(input.title !== undefined ? { title: input.title } : {}),
    });
    reply.code(201);
    return { session: toSessionSummary(record) };
  });

  app.get('/api/v1/sessions/:id', async (request): Promise<SessionResponse> => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    const record = await deps.conversations.getOwnedSession(session.userId, id);
    return { session: toSessionSummary(record) };
  });

  app.patch('/api/v1/sessions/:id', async (request): Promise<SessionResponse> => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    const input = parseInput(UpdateSessionRequestSchema, request.body);
    const record = await deps.conversations.updateSession(session.userId, id, { title: input.title });
    return { session: toSessionSummary(record) };
  });

  app.delete('/api/v1/sessions/:id', async (request, reply) => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    await deps.conversations.deleteSession(session.userId, id);
    reply.code(204).send();
  });

  app.get('/api/v1/sessions/:id/messages', async (request): Promise<SessionMessagesResponse> => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    const query = parseInput(ListMessagesQuerySchema, request.query);
    const page = await deps.conversations.listSessionMessagesPage(session.userId, id, {
      ...(query.limit ? { limit: query.limit } : {}),
      ...(query.cursor ? { cursor: query.cursor } : {}),
    });
    return {
      session: toSessionSummary(page.session),
      messages: page.messages.map(toSessionMessage),
      nextCursor: page.nextCursor,
    };
  });
}
