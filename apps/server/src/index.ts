import { buildApp } from './app';
import { loadEnv } from './env';

const env = loadEnv();
const app = await buildApp({ env });

try {
  await app.listen({ host: env.HOST, port: env.PORT });
  app.log.info({ modelMode: env.YAI_MODEL_MODE, port: env.PORT }, 'YAI-Agent server ready');
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}
