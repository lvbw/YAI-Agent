import { z } from 'zod';
import { AgentIdSchema, type AgentId, type BuiltinModelId } from './models';
import { CUSTOM_AGENT_CAPABILITIES, CUSTOM_AGENT_ID_PREFIX, type CustomAgentCapabilities } from './personalization';

/**
 * 智能体目录与注册表契约。
 * P0 仅官方智能体（general / research / document）可用；P1 预留自建智能体 `ca_<uuid>`：
 * - 官方 ID 保留，不可被自建占用；
 * - 自建能力硬编码 `{ tools: false, knowledge: false, webSearch: false }`，DB 不建能力字段；
 * - `agentId` 放宽为注册表解析的字符串在 P1 启用，P0 先冻结类型与校验。
 */

export interface AgentDefinition {
  id: AgentId;
  name: string;
  description: string;
  tools: readonly string[];
  defaultModelId: BuiltinModelId;
  webSearchDefault: boolean;
  p1: boolean;
}

export const AGENTS: readonly AgentDefinition[] = [
  {
    id: 'general',
    name: '通用助手',
    description: '日常问答、改写、写作模板',
    tools: ['可选联网'],
    defaultModelId: 'builtin-fast',
    webSearchDefault: false,
    p1: false,
  },
  {
    id: 'research',
    name: '研究助手',
    description: '联网检索、对比分析、带引用报告',
    tools: ['联网搜索', '来源引用', '报告导出'],
    defaultModelId: 'builtin-deep',
    webSearchDefault: true,
    p1: false,
  },
  {
    id: 'document',
    name: '文档助手',
    description: '基于文件回答，引用到页码',
    tools: ['文件检索', '原文引用', '无依据拒答'],
    defaultModelId: 'builtin-deep',
    webSearchDefault: false,
    p1: false,
  },
];

/** P1 智能体只用于展示禁用态，不可被选择。 */
export const P1_AGENTS = [{ id: 'writing', name: '写作助手', description: '长文写作、改写与风格迁移' }] as const;

export function getAgent(id: AgentId): AgentDefinition {
  const found = AGENTS.find((agent) => agent.id === id);
  if (!found) throw new Error(`Unknown agent: ${id}`);
  return found;
}

/** 自建智能体 ID：`ca_<uuid>`。 */
export const CustomAgentIdSchema = z
  .string()
  .regex(
    /^ca_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    '自建智能体 id 格式应为 ca_<uuid>',
  );

/** 注册表解析后的智能体引用：官方 ID 或自建 `ca_<uuid>`（P1 启用）。 */
export const AgentRefSchema = z.union([AgentIdSchema, CustomAgentIdSchema]);
export type AgentRef = z.infer<typeof AgentRefSchema>;

export function isCustomAgentId(value: string): boolean {
  return value.startsWith(CUSTOM_AGENT_ID_PREFIX) && CustomAgentIdSchema.safeParse(value).success;
}

export interface ResolvedAgent {
  id: string;
  kind: 'official' | 'custom';
  definition?: AgentDefinition;
  capabilities: CustomAgentCapabilities;
}

/**
 * 注册表接口（P1 实现）：先查官方，再查本人自建；他人资源一律视为不存在（404）。
 * P0 阶段只解析官方 ID；自建能力恒为 false。
 */
export interface AgentRegistry {
  resolve(userId: string, agentId: string): Promise<ResolvedAgent | null>;
}

export function resolveOfficialAgent(agentId: string): ResolvedAgent | null {
  const found = AGENTS.find((agent) => agent.id === agentId);
  if (!found) return null;
  return {
    id: found.id,
    kind: 'official',
    definition: found,
    capabilities: { ...CUSTOM_AGENT_CAPABILITIES },
  };
}
