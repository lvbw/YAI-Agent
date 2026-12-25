import {
  ERROR_CODES,
  QUICK_COMMAND_LIMIT,
  QUICK_COMMAND_PRESETS,
  type Persona,
  type PersonaUpdateRequest,
  type QuickCommand,
  type QuickCommandCreateRequest,
  type QuickCommandUpdateRequest,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import type {
  PersonaRecord,
  PersonalizationRepository,
  QuickCommandRecord,
} from '../../db/repositories';

export function toPersonaDto(record: PersonaRecord): Persona {
  return {
    role: record.role,
    style: record.style,
    instructions: record.instructions,
    version: record.version,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toQuickCommandDto(record: QuickCommandRecord): QuickCommand {
  return {
    id: record.id,
    title: record.title,
    content: record.content,
    scope: record.scope,
    source: record.source,
    sortOrder: record.sortOrder,
    version: record.version,
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * v1.1 个性化 P0 服务：账号级人设与快捷指令。
 * - 归属校验：所有读写按 userId 隔离，他人资源统一 404（不泄露存在性）；
 * - 版本冲突：客户端提交 baseVersion 不匹配时 409 CONFLICT 并返回服务端当前值；
 * - 上限：快捷指令 20 条在仓储事务内锁 settings 行后校验，超限 422 LIMIT_EXCEEDED；
 * - 外观仅设备本地，不经过本服务，也不进入服务端 DB。
 */
export class PersonalizationService {
  private readonly repository: PersonalizationRepository;

  constructor(deps: { repository: PersonalizationRepository }) {
    this.repository = deps.repository;
  }

  async getPersona(userId: string): Promise<Persona> {
    return toPersonaDto(await this.repository.getOrCreatePersona(userId));
  }

  /** 对话编排读取人设：失败时降级为空人设，不阻塞对话。 */
  async getPersonaForPrompt(userId: string): Promise<Persona | null> {
    try {
      return await this.getPersona(userId);
    } catch {
      return null;
    }
  }

  async updatePersona(userId: string, input: PersonaUpdateRequest): Promise<Persona> {
    const result = await this.repository.updatePersona(userId, {
      role: input.role,
      style: input.style,
      instructions: input.instructions,
      ...(input.baseVersion !== undefined ? { baseVersion: input.baseVersion } : {}),
    });
    if (result.status === 'conflict') {
      throw new AppError(ERROR_CODES.CONFLICT, '人设已被其他设备更新，请刷新后重试', {
        statusCode: 409,
        details: { current: toPersonaDto(result.current) },
      });
    }
    return toPersonaDto(result.persona);
  }

  async listQuickCommands(userId: string): Promise<{ items: QuickCommand[]; limit: number }> {
    const records = await this.repository.listQuickCommands(userId, QUICK_COMMAND_PRESETS, QUICK_COMMAND_LIMIT);
    return { items: records.map(toQuickCommandDto), limit: QUICK_COMMAND_LIMIT };
  }

  async createQuickCommand(userId: string, input: QuickCommandCreateRequest): Promise<QuickCommand> {
    const result = await this.repository.createQuickCommand(
      userId,
      { title: input.title, content: input.content, scope: input.scope },
      QUICK_COMMAND_LIMIT,
    );
    if (result.status === 'limit') {
      throw new AppError(ERROR_CODES.LIMIT_EXCEEDED, `快捷指令最多 ${result.limit} 条，请先删除不用的模板`, {
        statusCode: 422,
        details: { limit: result.limit },
      });
    }
    return toQuickCommandDto(result.item);
  }

  async updateQuickCommand(userId: string, id: string, input: QuickCommandUpdateRequest): Promise<QuickCommand> {
    const result = await this.repository.updateQuickCommand(userId, id, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.scope !== undefined ? { scope: input.scope } : {}),
      ...(input.baseVersion !== undefined ? { baseVersion: input.baseVersion } : {}),
    });
    if (result.status === 'not_found') {
      throw new AppError(ERROR_CODES.NOT_FOUND, '快捷指令不存在或无权访问', { statusCode: 404 });
    }
    if (result.status === 'conflict') {
      throw new AppError(ERROR_CODES.CONFLICT, '快捷指令已被其他设备更新，请刷新后重试', {
        statusCode: 409,
        details: { current: toQuickCommandDto(result.current) },
      });
    }
    return toQuickCommandDto(result.item);
  }

  async deleteQuickCommand(userId: string, id: string): Promise<void> {
    const result = await this.repository.deleteQuickCommand(userId, id);
    if (result.status === 'not_found') {
      throw new AppError(ERROR_CODES.NOT_FOUND, '快捷指令不存在或无权访问', { statusCode: 404 });
    }
  }
}
