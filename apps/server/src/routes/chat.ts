import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  BuiltinChatRequestSchema,
  ERROR_CODES,
  getBuiltinModel,
  type ChatStreamEvent,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { endSse, openSse, writeSse } from '../lib/sse';
import { getUserId } from '../lib/user';
import type { AgentRunResult, AgentRuntime } from '../modules/agents/agent-runtime';
import type { QuotaService } from '../modules/quota/quota.service';

/**
 * 内置模型流式对话：POST /api/v1/chat/stream
 * 响应为 text/event-stream；额度不足等发送前错误以 JSON 返回（402）。
 * 自有模型不调用本接口。
 */
export function registerChatRoutes(
  app: FastifyInstance,
  deps: { quota: QuotaService; runtime: AgentRuntime },
): void {
  app.post('/api/v1/chat/stream', async (request, reply) => {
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
    const userId = getUserId(request);

    // 发送前校验：不足阻断；余额低于预估上限要求显式确认；不静默扣费
    deps.quota.assertCanSpend(userId, body.modelId, body.confirmEstimate === true);

    const sessionId = body.sessionId ?? randomUUID();
    const messageId = randomUUID();
    const model = getBuiltinModel(body.modelId);

    const controller = new AbortController();
    let finished = false;
    reply.raw.on('close', () => {
      if (!finished) controller.abort();
    });

    reply.hijack();
    openSse(reply.raw);
    const emit = (event: ChatStreamEvent) => writeSse(reply.raw, event);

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
    if (result.finishReason !== 'error') {
      const charge = deps.quota.charge(userId, result.quotaCharged);
      quotaCharged = charge.charged;
      quotaRemaining = charge.summary.remaining;
    }

    if (result.error) {
      emit({ type: 'error', ...result.error });
    }
    emit({
      type: 'usage',
      usage: {
        modelId: model.id,
        modelName: model.name,
        source: 'builtin',
        quotaCharged,
        ...(quotaRemaining !== undefined ? { quotaRemaining } : {}),
        estimate: model.estimate,
        ...(result.inputTokens !== undefined ? { inputTokens: result.inputTokens } : {}),
        ...(result.outputTokens !== undefined ? { outputTokens: result.outputTokens } : {}),
      },
    });
    emit({ type: 'done', messageId, finishReason: result.finishReason });

    finished = true;
    endSse(reply.raw);
  });
}
