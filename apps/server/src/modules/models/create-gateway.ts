import type { Env } from '../../env';
import { MockModelGateway } from './mock-gateway';
import type { ModelGateway } from './model-gateway';
import { UpstreamModelGateway } from './upstream-gateway';

export function createGateway(env: Env): ModelGateway {
  if (env.YAI_MODEL_MODE === 'upstream') {
    return new UpstreamModelGateway({
      baseUrl: env.YAI_CLOUD_BASE_URL,
      apiKey: env.YAI_CLOUD_API_KEY,
      modelFast: env.YAI_CLOUD_MODEL_FAST,
      modelDeep: env.YAI_CLOUD_MODEL_DEEP,
      pointsPer1kFast: env.YAI_POINTS_PER_1K_FAST,
      pointsPer1kDeep: env.YAI_POINTS_PER_1K_DEEP,
    });
  }
  return new MockModelGateway({ delayMs: env.MOCK_DELAY_MS });
}
