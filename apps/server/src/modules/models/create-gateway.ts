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
      timeoutMs: env.YAI_UPSTREAM_TIMEOUT_MS,
      streamIdleTimeoutMs: env.YAI_UPSTREAM_STREAM_IDLE_TIMEOUT_MS,
      maxRetries: env.YAI_UPSTREAM_MAX_RETRIES,
      retryBaseDelayMs: env.YAI_UPSTREAM_RETRY_BASE_DELAY_MS,
      retryMaxDelayMs: env.YAI_UPSTREAM_RETRY_MAX_DELAY_MS,
    });
  }
  return new MockModelGateway({ delayMs: env.MOCK_DELAY_MS });
}
