import type { FastifyInstance } from 'fastify';
import { AGENTS, BUILTIN_MODELS, P1_AGENTS } from '@yai/shared';
import type { AuthService } from '../modules/auth/auth.service';
import type { QuotaService } from '../modules/quota/quota.service';
import { requireUserId } from '../lib/user';

export function registerCatalogRoutes(
  app: FastifyInstance,
  deps: { quota: QuotaService; auth: AuthService },
): void {
  /** 内置模型目录：只暴露两档，不暴露真实厂商与模型名。 */
  app.get('/api/v1/models/builtin', async () => ({ models: BUILTIN_MODELS }));

  /** 智能体目录：P0 三个 + P1 写作（仅展示禁用态）。 */
  app.get('/api/v1/agents', async () => ({ agents: AGENTS, p1Agents: P1_AGENTS }));

  /** 当前登录用户额度（需 Authorization: Bearer 会话令牌）。 */
  app.get('/api/v1/quota', async (request) => deps.quota.getSummary(await requireUserId(request, deps.auth)));
}
