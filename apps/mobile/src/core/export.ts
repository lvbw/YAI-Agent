import {
  AGENT_IDS,
  DEFAULT_APPEARANCE,
  getAgent,
  type Appearance,
  type Artifact,
  type AuthUser,
  type CustomModelMeta,
  type DocumentSummary,
  type MessageMeta,
  type ModelRef,
  type Persona,
  type QuickCommand,
  type QuotaSummary,
  type Source,
  type TaskStep,
  type Usage,
} from '@yai/shared';
import { formatDateTime } from './format';
import { sanitizeCustomModelMeta } from './state';
import type { AppState, ChatMessageItem, ConversationSession } from './types';

export interface ExportedMessage {
  id: string;
  role: ChatMessageItem['role'];
  text: string;
  createdAt: string;
  modelRef?: ModelRef;
  modelName?: string;
  modelSource?: ChatMessageItem['modelSource'];
  steps?: TaskStep[];
  sources?: Source[];
  artifact?: Artifact;
  artifactId?: string;
  usage?: Usage;
  finishReason?: ChatMessageItem['finishReason'];
  status?: ChatMessageItem['status'];
  error?: { code: string; message: string };
  attachmentIds?: string[];
  meta?: MessageMeta;
}

export interface ExportedSession {
  id: string;
  agentId: ConversationSession['agentId'];
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ExportedMessage[];
  documents: Array<Pick<DocumentSummary, 'id' | 'name' | 'mime' | 'sizeBytes' | 'status' | 'pageCount' | 'chunkCount' | 'createdAt'>>;
}

export interface ExportBundle {
  format: 'yai-agent-export';
  version: 1;
  exportedAt: string;
  account: Pick<AuthUser, 'id' | 'plan' | 'phone' | 'email'> | null;
  currentModel: ModelRef;
  currentAgent: AppState['currentAgent'];
  /** 仅模型元数据白名单字段，永不含 apiKey。 */
  customModels: CustomModelMeta[];
  quota: QuotaSummary | null;
  sessions: ExportedSession[];
  /** v1.1 个性化：人设、快捷指令与设备级外观（完整导出不含 Key）。 */
  persona: Persona;
  quickCommands: QuickCommand[];
  appearance: Appearance;
}

function exportMessage(message: ChatMessageItem): ExportedMessage {
  const result: ExportedMessage = {
    id: message.id,
    role: message.role,
    text: message.text,
    createdAt: message.createdAt,
  };
  if (message.modelRef) result.modelRef = { ...message.modelRef };
  if (message.modelName) result.modelName = message.modelName;
  if (message.modelSource) result.modelSource = message.modelSource;
  if (message.steps) result.steps = message.steps.map((step) => ({ ...step }));
  if (message.sources) result.sources = message.sources.map((source) => ({ ...source }));
  if (message.artifact) result.artifact = { ...message.artifact };
  if (message.artifactId) result.artifactId = message.artifactId;
  if (message.usage) result.usage = { ...message.usage };
  if (message.finishReason) result.finishReason = message.finishReason;
  if (message.status) result.status = message.status;
  if (message.error) result.error = { code: message.error.code, message: message.error.message };
  if (message.attachmentIds && message.attachmentIds.length > 0) result.attachmentIds = [...message.attachmentIds];
  if (message.meta) result.meta = { ...message.meta };
  return result;
}

/**
 * 生成本机数据导出包：对话、模型元数据（不含 Key）、额度快照与产物内容。
 * 所有对象都逐字段构造，apiKey 没有进入导出结构的路径。
 */
export function buildExportBundle(
  state: AppState,
  user: AuthUser | null,
  exportedAt: string = new Date().toISOString(),
  appearance: Appearance = DEFAULT_APPEARANCE,
): ExportBundle {
  const sessions: ExportedSession[] = [];
  for (const agentId of AGENT_IDS) {
    for (const session of state.sessions[agentId]) {
      sessions.push({
        id: session.id,
        agentId,
        title: session.title,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        messages: session.messages.map(exportMessage),
        documents: session.documents.map((doc) => ({
          id: doc.id,
          name: doc.name,
          mime: doc.mime,
          sizeBytes: doc.sizeBytes,
          status: doc.status,
          pageCount: doc.pageCount,
          chunkCount: doc.chunkCount,
          createdAt: doc.createdAt,
        })),
      });
    }
  }
  const customModels = state.customModels
    .map((model) => sanitizeCustomModelMeta(model))
    .filter((model): model is CustomModelMeta => model !== null);
  return {
    format: 'yai-agent-export',
    version: 1,
    exportedAt,
    account: user ? { id: user.id, plan: user.plan, phone: user.phone, email: user.email } : null,
    currentModel: { ...state.currentModel },
    currentAgent: state.currentAgent,
    customModels,
    quota: state.quota ? { ...state.quota } : null,
    sessions,
    persona: { ...state.persona },
    quickCommands: state.quickCommands.map((item) => ({ ...item })),
    appearance: { ...appearance },
  };
}

export function serializeExportBundle(bundle: ExportBundle): string {
  return JSON.stringify(bundle, null, 2);
}

function artifactToMarkdown(artifact: Artifact): string {
  const header = `#### 产物：${artifact.title}（${artifact.fileName}）`;
  if (artifact.content) return `${header}\n\n${artifact.content}`;
  return `${header}\n\n> 产物内容未缓存在本机，可在对话中预览或导出。`;
}

/** 导出单条对话为 Markdown（不含任何密钥）。 */
export function buildConversationMarkdown(session: ConversationSession): string {
  const agent = getAgent(session.agentId);
  const lines: string[] = [`# ${session.title}`, '', `- 智能体：${agent.name}`, `- 更新时间：${formatDateTime(session.updatedAt)}`, ''];
  if (session.documents.length > 0) {
    lines.push('## 文件范围', '');
    for (const doc of session.documents) {
      const status = doc.status === 'ready' ? '可用' : doc.status === 'failed' ? '失败' : '索引中';
      lines.push(`- ${doc.name}（${status}）`);
    }
    lines.push('');
  }
  for (const message of session.messages) {
    if (message.role === 'user') {
      lines.push(`## 用户`, '', message.text, '');
    } else if (message.role === 'system') {
      lines.push(`> ${message.text}`, '');
    } else {
      const label = message.modelSource === 'builtin'
        ? `由 ${message.modelName ?? '内置模型'} 生成${message.usage ? ` · 消耗 ${message.usage.quotaCharged} 额度` : ''}`
        : `由 ${message.modelName ?? '自有模型'} 生成 · ${message.modelSource === 'local' ? '本地模型' : '自有模型'}，不扣平台额度`;
      lines.push(`## 助手（${label}）`, '');
      if (message.steps && message.steps.length > 0) {
        lines.push('### 执行步骤', '');
        for (const step of message.steps) {
          const mark = step.status === 'done' ? 'x' : step.status === 'failed' ? '!' : ' ';
          lines.push(`- [${mark}] ${step.title}${step.detail ? ` — ${step.detail}` : ''}`);
        }
        lines.push('');
      }
      lines.push(message.text || '（无内容）', '');
      if (message.sources && message.sources.length > 0) {
        lines.push('### 引用来源', '');
        for (const source of message.sources) {
          const locator = source.page ? `第 ${source.page} 页` : source.paragraph ? `段落 ${source.paragraph}` : '';
          lines.push(`- ${source.title}${locator ? `（${locator}）` : ''}${source.domain ? ` · ${source.domain}` : ''}${source.url ? ` · ${source.url}` : ''}`);
          if (source.quote) lines.push(`  > ${source.quote}`);
        }
        lines.push('');
      }
      if (message.artifact) {
        lines.push(artifactToMarkdown(message.artifact), '');
      }
    }
  }
  return lines.join('\n');
}
