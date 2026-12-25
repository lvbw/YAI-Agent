import type { FastifyInstance } from 'fastify';
import {
  AGENTS,
  BUILTIN_MODELS,
  ERROR_CODES,
  ListQuotaLedgerQuerySchema,
  P1_AGENTS,
  type QuotaLedgerEntry,
  type QuotaLedgerResponse,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireUserId } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { QuotaService } from '../modules/quota/quota.service';
import type { SubscriptionService } from '../modules/subscriptions/subscription.service';

export function registerCatalogRoutes(
  app: FastifyInstance,
  deps: { quota: QuotaService; auth: AuthService; subscriptions: SubscriptionService },
): void {
  /** 内置模型目录：只暴露两档，不暴露真实厂商与模型名。 */
  app.get('/api/v1/models/builtin', async () => ({ models: BUILTIN_MODELS }));

  /** 智能体目录：P0 三个 + P1 写作（仅展示禁用态）。 */
  app.get('/api/v1/agents', async () => ({ agents: AGENTS, p1Agents: P1_AGENTS }));

  /** 当前登录用户额度（需 Authorization: Bearer 会话令牌）；读取前同步到期订阅权益。 */
  app.get('/api/v1/quota', async (request) => {
    const userId = await requireUserId(request, deps.auth);
    await deps.subscriptions.syncEntitlement(userId);
    return deps.quota.getSummary(userId);
  });

  /** 额度流水：预估 / 实扣 / 停止 / 失败 / 套餐调整 / 退回；支持游标分页。 */
  app.get('/api/v1/quota/ledger', async (request): Promise<QuotaLedgerResponse> => {
    const userId = await requireUserId(request, deps.auth);
    const parsed = ListQuotaLedgerQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, 'limit 需为 1–100 的整数，cursor 需为有效游标', {
        statusCode: 400,
        details: {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      });
    }
    const page = await deps.quota.listLedgerPage(userId, {
      limit: parsed.data.limit ?? 50,
      ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
    });
    const entries: QuotaLedgerEntry[] = page.entries.map((entry) => ({
      id: entry.id,
      delta: entry.delta,
      reason: entry.reason,
      refId: entry.refId,
      meta: entry.meta,
      periodStart: entry.periodStart.toISOString(),
      createdAt: entry.createdAt.toISOString(),
    }));
    return { entries, nextCursor: page.nextCursor };
  });
}
