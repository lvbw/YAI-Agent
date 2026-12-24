import type { FastifyInstance } from 'fastify';

export function registerHealthRoutes(app: FastifyInstance, deps: { mode: string; version: string }): void {
  app.get('/healthz', async () => ({
    ok: true,
    name: 'yai-agent-server',
    version: deps.version,
    modelMode: deps.mode,
    time: new Date().toISOString(),
  }));
}
