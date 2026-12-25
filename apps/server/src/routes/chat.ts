import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  BuiltinChatRequestSchema,
  ERROR_CODES,
  PROMPT_ASSEMBLY_VERSION,
  getBuiltinModel,
  type ChatStreamEvent,
  type Source,
  type TaskStep,
  type Usage,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { endSse, openSse, writeSse } from '../lib/sse';
import { extractBearerToken } from '../lib/user';
import type { AgentRunResult, AgentRuntime } from '../modules/agents/agent-runtime';
import type { AuthService } from '../modules/auth/auth.service';
import type { ConversationService } from '../modules/conversations/conversation.service';
import { GUEST_TOKEN_PREFIX, type GuestService } from '../modules/guest/guest.service';
import type { PersonalizationService } from '../modules/personalization/personalization.service';
import type { QuotaService } from '../modules/quota/quota.service';
import type { SubscriptionService } from '../modules/subscriptions/subscription.service';

/**
 * 内置模型流式对话：POST /api/v1/chat/stream
 * 响应为 text/event-stream；额度不足等发送前错误以 JSON 返回（402）。
 * 登录用户：会话、消息与额度流水写入 Postgres；游客：仅 1 次内置通用对话（不建账号资产、不扣额度）。
 * 自有模型不调用本接口。
 */
export function registerChatRoutes(
  app: FastifyInstance,
  deps: {
    quota: QuotaService;
    runtime: AgentRuntime;
    conversations: ConversationService;
    auth: AuthService;
    guest: GuestService;
    subscriptions: SubscriptionService;
    personalization?: PersonalizationService;
  },
): void {
  app.post('/api/v1/chat/stream', async (request, reply) => {
    const token = extractBearerToken(request);
    if (!token) {
      throw new AppError(ERROR_CODES.UNAUTHORIZED, '未登录或登录已过期', { statusCode: 401 });
    }
    let principal:
      | { kind: 'user'; userId: string }
      | { kind: 'guest'; guestId: string; token: string };
    if (token.startsWith(GUEST_TOKEN_PREFIX)) {
      const guest = await deps.guest.authenticate(token);
      if (!guest) {
        throw new AppError(ERROR_CODES.UNAUTHORIZED, '游客会话不存在或已过期，请重新获取', { statusCode: 401 });
      }
      principal = { kind: 'guest', guestId: guest.id, token };
    } else {
      const session = await deps.auth.authenticate(token);
      principal = { kind: 'user', userId: session.userId };
    }

    const parsed = BuiltinChatRequestSchema.safeParse(request.body);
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

    const body = parsed.data;
    const sessionId = body.sessionId ?? randomUUID();
    const messageId = randomUUID();
    const model = getBuiltinModel(body.modelId);

    if (principal.kind === 'guest') {
      if (body.agentId !== 'general') {
        throw new AppError(ERROR_CODES.UNAUTHORIZED, '登录后可使用研究与文档助手', {
          statusCode: 401,
          details: { reason: 'login_required' },
        });
      }
      if ((body.attachmentIds?.length ?? 0) > 0) {
        throw new AppError(ERROR_CODES.UNAUTHORIZED, '登录后上传文件并使用文档助手', {
          statusCode: 401,
          details: { reason: 'login_required' },
        });
      }
      if (body.regenerateOf) {
        throw new AppError(ERROR_CODES.UNAUTHORIZED, '登录后可重新生成或继续历史对话', {
          statusCode: 401,
          details: { reason: 'login_required' },
        });
      }
      // 1 次游客体验在发送前原子扣减，并发请求不会超用
      await deps.guest.consumeChat(principal.token);
    } else {
      const userId = principal.userId;
      // 到期订阅先降级，再按当前套餐额度校验；不静默扣费
      await deps.subscriptions.syncEntitlement(userId);
      await deps.quota.assertCanSpend(userId, body.modelId, body.confirmEstimate === true, {
        refId: messageId,
      });

      const userContent =
        [...body.messages].reverse().find((message) => message.role === 'user')?.content ?? '';
      await deps.conversations.beginTurn({
        sessionId,
        userId,
        agentId: body.agentId,
        userContent,
        skipUserMessage: Boolean(body.regenerateOf),
      });
    }
    const userId = principal.kind === 'user' ? principal.userId : `guest:${principal.guestId}`;

    const controller = new AbortController();
    let finished = false;
    reply.raw.on('close', () => {
      if (!finished) controller.abort();
    });

    reply.hijack();
    openSse(reply.raw);

    let assistantContent = '';
    const steps = new Map<string, TaskStep>();
    let sources: Source[] | undefined;
    let artifactId: string | undefined;
    const emit = (event: ChatStreamEvent) => {
      if (event.type === 'delta') assistantContent += event.text;
      else if (event.type === 'step') steps.set(event.step.id, event.step);
      else if (event.type === 'sources') sources = event.sources;
      else if (event.type === 'artifact') artifactId = event.artifact.id;
      writeSse(reply.raw, event);
    };

    // 登录用户读取账号级人设用于提示词编排（游客 P0 个性化仅本机，不读取服务端人设）
    const persona =
      principal.kind === 'user' && deps.personalization
        ? await deps.personalization.getPersonaForPrompt(principal.userId)
        : null;

    let result: AgentRunResult;
    try {
      result = await deps.runtime.run(body, {
        userId,
        sessionId,
        messageId,
        signal: controller.signal,
        emit,
        ...(persona ? { persona } : {}),
      });
    } catch (error) {
      request.log.error({ err: error }, 'agent runtime failed');
      result = {
        finishReason: 'error',
        quotaCharged: 0,
        meta: { promptVersion: PROMPT_ASSEMBLY_VERSION },
        error: {
          code: ERROR_CODES.INTERNAL_ERROR,
          message: '服务暂时不可用，请稍后重试',
          retryable: true,
          actions: ['retry'],
        },
      };
    }

    let quotaRemaining: number | undefined;
    let quotaCharged = 0;
    let settlementError: AgentRunResult['error'] = undefined;
    if (principal.kind === 'user') {
      try {
        if (result.finishReason === 'error') {
          await deps.quota.recordFailure(userId, {
            refId: messageId,
            meta: { modelId: model.id, errorCode: result.error?.code ?? null },
          });
        } else {
          const charge = await deps.quota.charge(userId, result.quotaCharged, {
            refId: messageId,
            reason: result.finishReason === 'stopped' ? 'stop' : 'charge',
          });
          quotaCharged = charge.charged;
          quotaRemaining = charge.summary.remaining;
        }
      } catch (error) {
        request.log.error({ err: error }, 'quota settlement failed');
        settlementError = {
          code: ERROR_CODES.INTERNAL_ERROR,
          message: '额度结算失败，请稍后重试',
          retryable: true,
          actions: ['retry'],
        };
      }
    }

    const usage: Usage = {
      modelId: model.id,
      modelName: model.name,
      source: 'builtin',
      quotaCharged,
      ...(quotaRemaining !== undefined ? { quotaRemaining } : {}),
      estimate: model.estimate,
      ...(result.inputTokens !== undefined ? { inputTokens: result.inputTokens } : {}),
      ...(result.outputTokens !== undefined ? { outputTokens: result.outputTokens } : {}),
    };

    if (principal.kind === 'user') {
      try {
        await deps.conversations.recordAssistantMessage({
          id: messageId,
          sessionId,
          content: assistantContent,
          modelLabel: model.name,
          steps: [...steps.values()],
          sources,
          artifactId: artifactId ?? null,
          usage,
          finishReason: result.finishReason,
          meta: result.meta,
        });
      } catch (error) {
        request.log.error({ err: error }, 'persist assistant message failed');
      }
    }

    if (result.error) {
      emit({ type: 'error', ...result.error });
    } else if (settlementError) {
      emit({ type: 'error', ...settlementError });
    }
    emit({ type: 'usage', usage });
    emit({ type: 'done', messageId, finishReason: result.finishReason });

    finished = true;
    endSse(reply.raw);
  });
}
