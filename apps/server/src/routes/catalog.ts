import type { FastifyInstance } from 'fastify';
import { AGENTS, BUILTIN_MODELS, P1_AGENTS } from '@yai/shared';
import type { QuotaService } from '../modules/quota/quota.service';
import { getUserId } from '../lib/user';

export function registerCatalogRoutes(app: FastifyInstance, deps: { quota: QuotaService }): void {
  /** 内置模型目录：只暴露两档，不暴露真实厂商与模型名。 */
  app.get('/api/v1/models/builtin', async () => ({ models: BUILTIN_MODELS }));

  /** 智能体目录：P0 三个 + P1 写作（仅展示禁用态）。 */
  app.get('/api/v1/agents', async () => ({ agents: AGENTS, p1Agents: P1_AGENTS }));

  /** 当前用户额度（脚手架身份来自 x-user-id）。 */
  app.get('/api/v1/quota', async (request) => deps.quota.getSummary(getUserId(request)));
}
