import type { FastifyInstance } from 'fastify';
import { createConfigResponse, type ConfigResponse, type FeatureFlags } from '@yai/shared';

/**
 * GET /api/v1/config：启动时拉取 feature flags、上限与提示词版本（公开只读）。
 * P1 flag 默认 false；由服务端环境变量覆盖，客户端不写死开关。
 */
export function registerConfigRoutes(app: FastifyInstance, deps: { flags: FeatureFlags }): void {
  app.get('/api/v1/config', async (): Promise<ConfigResponse> => createConfigResponse(deps.flags));
}
