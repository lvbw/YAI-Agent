import {
  ERROR_CODES,
  getAgent,
  getBuiltinModel,
  type BuiltinChatRequest,
  type ChatMessage,
  type ChatStreamEvent,
  type ErrorAction,
  type TaskStep,
} from '@yai/shared';
import { AppError, getAbortQuota, isAbortError } from '../../lib/errors';
import { sleep } from '../../lib/sse';
import type { ModelGateway } from '../models/model-gateway';
import {
  DOCUMENT_REFUSAL,
  DOCUMENT_SOURCES,
  DOCUMENT_STEPS,
  DOCUMENT_SUMMARY,
  RESEARCH_ARTIFACT,
  RESEARCH_SOURCES,
  buildResearchReport,
  buildResearchSteps,
} from './fixtures';

export interface AgentRunContext {
  userId: string;
  sessionId: string;
  messageId: string;
  signal: AbortSignal;
  emit: (event: ChatStreamEvent) => void;
}

export interface AgentRunError {
  code: string;
  message: string;
  retryable: boolean;
  actions?: ErrorAction[];
}

export interface AgentRunResult {
  finishReason: 'stop' | 'stopped' | 'refused' | 'error';
  /** 本次应扣额度；路由层负责实扣并保证不出现负数。 */
  quotaCharged: number;
  inputTokens?: number;
  outputTokens?: number;
  error?: AgentRunError;
}

const GENERAL_SYSTEM_PROMPT =
  '你是 YAI 通用助手。回答准确、简洁、可执行；不确定时明确说明，不编造事实或来源。';

function lastUserContent(messages: ChatMessage[]): string {
  const found = [...messages].reverse().find((message) => message.role === 'user');
  return found?.content ?? '';
}

function extractTopic(text: string): string {
  const topic = text.replace(/[。！？?!].*$/s, '').trim().slice(0, 28);
  return topic || 'AI 智能体市场';
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * 三个 P0 智能体的运行时。
 *
 * 脚手架阶段：
 * - general：已接入 ModelGateway（mock / upstream 均可流式输出）。
 * - research / document：仅 mock 模式提供事件协议演示；upstream 模式明确返回
 *   AGENT_NOT_IMPLEMENTED，真实检索 / 索引管线由全栈开发工程师实现。
 */
export class AgentRuntime {
  private readonly gateway: ModelGateway;
  private readonly mockDelayMs: number;
  private readonly upstreamMode: boolean;

  constructor(deps: { gateway: ModelGateway; mockDelayMs: number; upstreamMode: boolean }) {
    this.gateway = deps.gateway;
    this.mockDelayMs = deps.mockDelayMs;
    this.upstreamMode = deps.upstreamMode;
  }

  async run(request: BuiltinChatRequest, ctx: AgentRunContext): Promise<AgentRunResult> {
    const agent = getAgent(request.agentId);
    const model = getBuiltinModel(request.modelId);
    ctx.emit({
      type: 'message.started',
      messageId: ctx.messageId,
      sessionId: ctx.sessionId,
      agentId: agent.id,
      modelId: model.id,
      createdAt: new Date().toISOString(),
    });

    if (agent.id === 'research') {
      if (this.upstreamMode) return this.notImplemented('研究助手');
      return this.runResearch(request, ctx);
    }
    if (agent.id === 'document') {
      if (this.upstreamMode) return this.notImplemented('文档助手');
      return this.runDocument(request, ctx);
    }
    return this.runGeneral(request, ctx);
  }

  private async runGeneral(request: BuiltinChatRequest, ctx: AgentRunContext): Promise<AgentRunResult> {
    let emitted = false;
    try {
      const output = await this.gateway.streamChat({
        modelId: request.modelId,
        messages: [{ role: 'system', content: GENERAL_SYSTEM_PROMPT }, ...request.messages],
        signal: ctx.signal,
        onDelta: (text) => {
          emitted = true;
          ctx.emit({ type: 'delta', text });
        },
      });
      return {
        finishReason: 'stop',
        quotaCharged: output.quotaCharged,
        inputTokens: output.usage.inputTokens,
        outputTokens: output.usage.outputTokens,
      };
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) {
        // 停止：保留已生成内容；上游已收到 usage 时按已用 token 结算，无 usage 时按 1 点
        const partialQuota = getAbortQuota(error);
        return { finishReason: 'stopped', quotaCharged: emitted ? (partialQuota ?? 1) : 0 };
      }
      if (error instanceof AppError) {
        return {
          finishReason: 'error',
          quotaCharged: 0,
          error: {
            code: error.code,
            message: error.message,
            retryable: error.retryable ?? true,
            actions: ['retry', 'use_own_model'],
          },
        };
      }
      return {
        finishReason: 'error',
        quotaCharged: 0,
        error: {
          code: ERROR_CODES.UPSTREAM_ERROR,
          message: '模型暂时不可用，请重试或切换自有模型',
          retryable: true,
          actions: ['retry', 'use_own_model'],
        },
      };
    }
  }

  private async runResearch(request: BuiltinChatRequest, ctx: AgentRunContext): Promise<AgentRunResult> {
    const topic = extractTopic(lastUserContent(request.messages));
    let currentStep: TaskStep | undefined;
    let emitted = false;
    try {
      for (const step of buildResearchSteps(topic)) {
        currentStep = { ...step, status: 'running' };
        ctx.emit({ type: 'step', step: currentStep });
        await sleep(this.mockDelayMs, ctx.signal);
        currentStep = { ...step, status: 'done' };
        ctx.emit({ type: 'step', step: currentStep });
      }
      ctx.emit({ type: 'sources', sources: RESEARCH_SOURCES });
      const report = buildResearchReport(topic);
      ctx.emit({ type: 'artifact', artifact: { ...RESEARCH_ARTIFACT, content: report } });
      await this.streamText(report, ctx, () => {
        emitted = true;
      });
      return {
        finishReason: 'stop',
        quotaCharged: 8,
        inputTokens: estimateTokens(topic),
        outputTokens: estimateTokens(report),
      };
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) {
        if (currentStep) ctx.emit({ type: 'step', step: { ...currentStep, status: 'failed', detail: '已停止' } });
        return { finishReason: 'stopped', quotaCharged: emitted ? 1 : 0 };
      }
      throw error;
    }
  }

  private async runDocument(request: BuiltinChatRequest, ctx: AgentRunContext): Promise<AgentRunResult> {
    const question = lastUserContent(request.messages);
    const attachments = request.attachmentIds ?? [];

    if (attachments.length === 0) {
      const guidance =
        '当前还没有可用的文件。请先添加 PDF / Word / TXT 文件（单文件 ≤20MB），我会基于文件内容回答，并标注页码或段落引用。';
      await this.streamText(guidance, ctx, () => undefined);
      return { finishReason: 'stop', quotaCharged: 0, inputTokens: estimateTokens(question), outputTokens: estimateTokens(guidance) };
    }

    let currentStep: TaskStep | undefined;
    let emitted = false;
    try {
      for (const step of DOCUMENT_STEPS) {
        currentStep = { ...step, status: 'running' };
        ctx.emit({ type: 'step', step: currentStep });
        await sleep(this.mockDelayMs, ctx.signal);
        currentStep = { ...step, status: 'done' };
        ctx.emit({ type: 'step', step: currentStep });
      }

      const refused = /营收|收入|利润/.test(question);
      if (refused) {
        await this.streamText(DOCUMENT_REFUSAL, ctx, () => {
          emitted = true;
        });
        return {
          finishReason: 'refused',
          quotaCharged: 4,
          inputTokens: estimateTokens(question),
          outputTokens: estimateTokens(DOCUMENT_REFUSAL),
        };
      }

      ctx.emit({ type: 'sources', sources: DOCUMENT_SOURCES });
      await this.streamText(DOCUMENT_SUMMARY, ctx, () => {
        emitted = true;
      });
      return {
        finishReason: 'stop',
        quotaCharged: 6,
        inputTokens: estimateTokens(question),
        outputTokens: estimateTokens(DOCUMENT_SUMMARY),
      };
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) {
        if (currentStep) ctx.emit({ type: 'step', step: { ...currentStep, status: 'failed', detail: '已停止' } });
        return { finishReason: 'stopped', quotaCharged: emitted ? 1 : 0 };
      }
      throw error;
    }
  }

  private async streamText(text: string, ctx: AgentRunContext, onFirstDelta: () => void): Promise<void> {
    const chars = Array.from(text);
    for (let index = 0; index < chars.length; index += 14) {
      await sleep(this.mockDelayMs, ctx.signal);
      onFirstDelta();
      ctx.emit({ type: 'delta', text: chars.slice(index, index + 14).join('') });
    }
  }

  private notImplemented(agentName: string): AgentRunResult {
    return {
      finishReason: 'error',
      quotaCharged: 0,
      error: {
        code: ERROR_CODES.AGENT_NOT_IMPLEMENTED,
        message: `${agentName}在 upstream 模式下尚未实现（脚手架阶段请使用 YAI_MODEL_MODE=mock 联调事件协议）`,
        retryable: false,
        actions: ['retry'],
      },
    };
  }
}
