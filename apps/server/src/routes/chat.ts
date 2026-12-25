import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  BuiltinChatRequestSchema,
  ERROR_CODES,
  getBuiltinModel,
  type ChatStreamEvent,
  type Source,
  type TaskStep,
  type Usage,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { endSse, openSse, writeSse } from '../lib/sse';
import { requireUserId } from '../lib/user';
import type { AgentRunResult, AgentRuntime } from '../modules/agents/agent-runtime';
import type { AuthService } from '../modules/auth/auth.service';
import type { ConversationService } from '../modules/conversations/conversation.service';
import type { QuotaService } from '../modules/quota/quota.service';

/**
 * 内置模型流式对话：POST /api/v1/chat/stream
 * 响应为 text/event-stream；额度不足等发送前错误以 JSON 返回（402）。
 * 会话、消息与额度流水写入 Postgres；自有模型不调用本接口。
 */
export function registerChatRoutes(
  app: FastifyInstance,
  deps: { quota: QuotaService; runtime: AgentRuntime; conversations: ConversationService; auth: AuthService },
): void {
  app.post('/api/v1/chat/stream', async (request, reply) => {
    const userId = await requireUserId(request, deps.auth);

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

    // 发送前校验：不足阻断；余额低于预估上限要求显式确认；不静默扣费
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

    let result: AgentRunResult;
    try {
      result = await deps.runtime.run(body, {
        userId,
        sessionId,
        messageId,
        signal: controller.signal,
        emit,
      });
    } catch (error) {
      request.log.error({ err: error }, 'agent runtime failed');
      result = {
        finishReason: 'error',
        quotaCharged: 0,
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
      });
    } catch (error) {
      request.log.error({ err: error }, 'persist assistant message failed');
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
