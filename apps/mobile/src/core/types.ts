import type {
  AgentId,
  Artifact,
  BuiltinModelId,
  CustomModelMeta,
  DocumentSummary,
  ErrorAction,
  MessageMeta,
  ModelRef,
  Persona,
  QuickCommand,
  QuotaSummary,
  Source,
  TaskStep,
  Usage,
} from '@yai/shared';

/**
 * 移动端本机领域模型。
 * 只保存可安全落盘的数据：模型元数据、会话文本、消息标注、文档摘要与本机偏好。
 * apiKey 永不进入这些结构（只存 Keychain / Keystore，按 modelId 取用）。
 */

export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error' | 'refused';
export type MessageFinishReason = 'stop' | 'stopped' | 'refused' | 'error';

export interface ChatError {
  code: string;
  message: string;
  retryable: boolean;
  actions?: ErrorAction[];
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  createdAt: string;
  /** 助手消息：生成时使用的模型（旧消息保留原标注，不随后续切换改变）。 */
  modelRef?: ModelRef;
  modelName?: string;
  modelSource?: 'builtin' | 'custom' | 'local';
  steps?: TaskStep[];
  sources?: Source[];
  artifact?: Artifact;
  /** 服务端产物引用 id（跨设备拉取时可能只有引用、没有完整产物内容）。 */
  artifactId?: string;
  usage?: Usage;
  finishReason?: MessageFinishReason;
  status?: MessageStatus;
  error?: ChatError;
  /** 用户消息附带的本机会话文件 id（文档助手 / 通用助手）。 */
  attachmentIds?: string[];
  /** 服务端分配的消息 id（用于重新生成 / 重试时携带 regenerateOf）。 */
  serverMessageId?: string;
  /** v1.1 消息元数据快照（人设标签 / 记忆条数 / 提示词版本）；旧消息不改写。 */
  meta?: MessageMeta;
}

export interface ConversationSession {
  id: string;
  agentId: AgentId;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** 服务端会话 id；与本地会话分开，切换账号时重新生成，避免跨账号串会话。 */
  serverSessionId?: string;
  messages: ChatMessageItem[];
  /** 当前会话已加载 / 上传的文档（默认仅本机记录，服务端以 attachmentIds 校验归属）。 */
  documents: DocumentSummary[];
}

export interface AppState {
  currentModel: ModelRef;
  currentAgent: AgentId;
  customModels: CustomModelMeta[];
  sessions: Record<AgentId, ConversationSession[]>;
  currentSessionId: Record<AgentId, string>;
  webSearch: Record<AgentId, boolean>;
  quota: QuotaSummary | null;
  /** v1.1 个性化：账号级人设 / 快捷指令的本机缓存（外观仅设备本地，独立存储）。 */
  persona: Persona;
  quickCommands: QuickCommand[];
}

export interface IdFactory {
  (prefix: string): string;
}

export const DEFAULT_BUILTIN_MODEL_ID: BuiltinModelId = 'builtin-fast';
