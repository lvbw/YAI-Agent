import { z } from 'zod';
import { PROMPT_ASSEMBLY_VERSION } from './prompt';
import { CUSTOM_AGENT_LIMIT, MEMORY_LIMIT, QUICK_COMMAND_LIMIT } from './personalization';

/**
 * GET /api/v1/config 契约：feature flags、上限与提示词版本单一来源。
 * P1 flag 默认关闭；由服务端环境变量覆盖，客户端不写死 P1 开关。
 */

export const PERSONALIZATION_LIMITS = {
  quickCommands: QUICK_COMMAND_LIMIT,
  memories: MEMORY_LIMIT,
  customAgents: CUSTOM_AGENT_LIMIT,
} as const;

export const FeatureFlagsSchema = z.strictObject({
  memory: z.boolean(),
  customAgents: z.boolean(),
});
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>;

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  memory: false,
  customAgents: false,
};

export const PersonalizationLimitsSchema = z.strictObject({
  quickCommands: z.number().int().positive(),
  memories: z.number().int().positive(),
  customAgents: z.number().int().positive(),
});
export type PersonalizationLimits = z.infer<typeof PersonalizationLimitsSchema>;

export const ConfigResponseSchema = z.strictObject({
  flags: FeatureFlagsSchema,
  limits: PersonalizationLimitsSchema,
  promptVersion: z.string().min(1),
});
export type ConfigResponse = z.infer<typeof ConfigResponseSchema>;

export function createConfigResponse(flags: Partial<FeatureFlags> = {}): ConfigResponse {
  return {
    flags: {
      memory: flags.memory ?? DEFAULT_FEATURE_FLAGS.memory,
      customAgents: flags.customAgents ?? DEFAULT_FEATURE_FLAGS.customAgents,
    },
    limits: { ...PERSONALIZATION_LIMITS },
    promptVersion: PROMPT_ASSEMBLY_VERSION,
  };
}
