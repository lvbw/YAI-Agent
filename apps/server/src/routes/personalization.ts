import type { FastifyInstance } from 'fastify';
import type { ZodType } from 'zod';
import {
  ERROR_CODES,
  PersonaUpdateRequestSchema,
  QuickCommandCreateRequestSchema,
  QuickCommandUpdateRequestSchema,
  type PersonaResponse,
  type QuickCommandListResponse,
  type QuickCommandResponse,
} from '@yai/shared';
import type { FeatureFlags } from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { PersonalizationService } from '../modules/personalization/personalization.service';

function parseInput<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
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
  return parsed.data;
}

/**
 * P1 预留接口（首版不实现功能）：
 * flag 关闭返回 403 FEATURE_DISABLED；即使演示环境开启 flag，也只返回 501 NOT_IMPLEMENTED，
 * 不交付记忆 / 自建智能体完整能力（保留表、契约与验收映射）。
 */
function rejectP1(enabled: boolean, feature: string): never {
  if (!enabled) {
    throw new AppError(ERROR_CODES.FEATURE_DISABLED, `${feature} 尚未开放（P1，feature flag 已关闭）`, {
      statusCode: 403,
      details: { feature },
    });
  }
  throw new AppError(ERROR_CODES.NOT_IMPLEMENTED, `${feature} 将在后续版本灰度开放（首版仅保留入口与契约）`, {
    statusCode: 501,
    details: { feature },
  });
}

/**
 * v1.1 个性化 P0 接口（登录用户；游客只走本机，不调这些接口）：
 * - GET / PUT /api/v1/personalization/persona
 * - GET / POST /api/v1/personalization/quick-commands
 * - PATCH / DELETE /api/v1/personalization/quick-commands/:id
 */
export function registerPersonalizationRoutes(
  app: FastifyInstance,
  deps: {
    personalization: PersonalizationService;
    auth: AuthService;
    flags: FeatureFlags;
  },
): void {
  app.get('/api/v1/personalization/persona', async (request): Promise<PersonaResponse> => {
    const session = await requireAuth(request, deps.auth);
    const persona = await deps.personalization.getPersona(session.userId);
    return { persona };
  });

  app.put('/api/v1/personalization/persona', async (request): Promise<PersonaResponse> => {
    const session = await requireAuth(request, deps.auth);
    const input = parseInput(PersonaUpdateRequestSchema, request.body);
    const persona = await deps.personalization.updatePersona(session.userId, input);
    return { persona };
  });

  app.get('/api/v1/personalization/quick-commands', async (request): Promise<QuickCommandListResponse> => {
    const session = await requireAuth(request, deps.auth);
    return deps.personalization.listQuickCommands(session.userId);
  });

  app.post('/api/v1/personalization/quick-commands', async (request, reply): Promise<QuickCommandResponse> => {
    const session = await requireAuth(request, deps.auth);
    const input = parseInput(QuickCommandCreateRequestSchema, request.body);
    const item = await deps.personalization.createQuickCommand(session.userId, input);
    reply.code(201);
    return { item };
  });

  app.patch('/api/v1/personalization/quick-commands/:id', async (request): Promise<QuickCommandResponse> => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    const input = parseInput(QuickCommandUpdateRequestSchema, request.body);
    const item = await deps.personalization.updateQuickCommand(session.userId, id, input);
    return { item };
  });

  app.delete('/api/v1/personalization/quick-commands/:id', async (request, reply) => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    await deps.personalization.deleteQuickCommand(session.userId, id);
    reply.code(204).send();
  });

  // --- P1 预留接口（flag 关闭 403 FEATURE_DISABLED；首版不实现功能） ---
  app.get('/api/v1/personalization/settings', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.patch('/api/v1/personalization/settings', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.get('/api/v1/memories', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.post('/api/v1/memories', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.delete('/api/v1/memories', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.patch('/api/v1/memories/:id', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.delete('/api/v1/memories/:id', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.memory, '记忆与偏好');
  });
  app.get('/api/v1/custom-agents', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.customAgents, '用户自建智能体');
  });
  app.post('/api/v1/custom-agents', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.customAgents, '用户自建智能体');
  });
  app.patch('/api/v1/custom-agents/:id', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.customAgents, '用户自建智能体');
  });
  app.delete('/api/v1/custom-agents/:id', async (request) => {
    await requireAuth(request, deps.auth);
    rejectP1(deps.flags.customAgents, '用户自建智能体');
  });
}
