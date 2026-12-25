import {
  ERROR_CODES,
  assemblePrompt,
  getAgent,
  getBuiltinModel,
  type AssembledPrompt,
  type BuiltinChatRequest,
  type ChatMessage,
  type ChatStreamEvent,
  type ErrorAction,
  type MessageMeta,
  type Persona,
  type TaskStep,
} from '@yai/shared';
import { AppError, getAbortQuota, isAbortError } from '../../lib/errors';
import { sleep } from '../../lib/sse';
import type { ArtifactService } from '../artifacts/artifact.service';
import {
  DOCUMENT_SYSTEM_PROMPT,
  buildDocumentPrompt,
  buildDocumentSources,
  composeMockAnswer,
  citationStats,
  finalizeDocumentAnswer,
  refusalText,
} from '../documents/document-answer';
import type { DocumentService } from '../documents/document.service';
import type { ModelGateway } from '../models/model-gateway';
import { RESEARCH_SYSTEM_PROMPT, type ResearchService } from '../research/research.service';

export interface AgentRunContext {
  userId: string;
  sessionId: string;
  messageId: string;
  signal: AbortSignal;
  emit: (event: ChatStreamEvent) => void;
  /** v1.1：登录用户的人设（游客 / 未设置为空）；由服务端按账号读取，客户端不可伪造。 */
  persona?: Persona | null;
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
  /** v1.1 消息元数据快照（人设标签 / 记忆条数 / 提示词版本），SSE 与落库共用。 */
  meta: MessageMeta;
}

type AgentRunCoreResult = Omit<AgentRunResult, 'meta'>;

export interface AgentRuntimeDeps {
  gateway: ModelGateway;
  mockDelayMs: number;
  upstreamMode: boolean;
  research: ResearchService;
  documents: DocumentService;
  artifacts: ArtifactService;
  documentTopK: number;
  documentMaxDistance: number;
}

function lastUserContent(messages: ChatMessage[]): string {
  const found = [...messages].reverse().find((message) => message.role === 'user');
  return found?.content ?? '';
}

function extractTopic(text: string): string {
  const topic = text.replace(/[。！？?!].*$/s, '').trim().slice(0, 28);
  return topic || 'AI 智能体市场';
}

function safeFileStem(topic: string): string {
  return (
    topic
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || '研究报告'
  );
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function countSharedTerms(sources: Array<{ note: string; title: string }>): number {
  const occurrences = new Map<string, Set<number>>();
  sources.forEach((source, index) => {
    const text = `${source.title} ${source.note}`;
    const terms = new Set<string>();
    for (const match of text.matchAll(/\d+(?:\.\d+)?%?|[a-zA-Z]{3,}/g)) terms.add(match[0].toLowerCase());
    for (const term of terms) {
      const set = occurrences.get(term) ?? new Set<number>();
      set.add(index);
      occurrences.set(term, set);
    }
  });
  return [...occurrences.values()].filter((set) => set.size >= 2).length;
}

/**
 * 三个 P0 智能体的运行时。
 * - general：ModelGateway 流式输出（mock / upstream 均可）；
 * - research：真实检索管线（搜索 → 抓取 → 来源校验 / 注入防护 → 报告与产物），
 *   mock 模式下使用本地搜索语料与本地报告合成，upstream 模式由内置模型生成并校验引用；
 * - document：真实上传 / 解析 / 分块 / pgvector 检索管线，引用来自真实分块页码 / 段落，无依据拒答。
 */
export class AgentRuntime {
  private readonly gateway: ModelGateway;
  private readonly mockDelayMs: number;
  private readonly upstreamMode: boolean;
  private readonly research: ResearchService;
  private readonly documents: DocumentService;
  private readonly artifacts: ArtifactService;
  private readonly documentTopK: number;
  private readonly documentMaxDistance: number;

  constructor(deps: AgentRuntimeDeps) {
    this.gateway = deps.gateway;
    this.mockDelayMs = deps.mockDelayMs;
    this.upstreamMode = deps.upstreamMode;
    this.research = deps.research;
    this.documents = deps.documents;
    this.artifacts = deps.artifacts;
    this.documentTopK = deps.documentTopK;
    this.documentMaxDistance = deps.documentMaxDistance;
  }

  async run(request: BuiltinChatRequest, ctx: AgentRunContext): Promise<AgentRunResult> {
    const agent = getAgent(request.agentId);
    const model = getBuiltinModel(request.modelId);
    // 统一提示词编排：安全 → 任务契约 → 自建（P1）→ 人设 → 记忆（P1）→ 风格 → 任务上下文
    const taskContract =
      agent.id === 'research'
        ? RESEARCH_SYSTEM_PROMPT
        : agent.id === 'document'
          ? DOCUMENT_SYSTEM_PROMPT
          : undefined;
    const assembled = assemblePrompt({
      agentId: agent.id,
      persona: ctx.persona ?? null,
      ...(taskContract ? { taskContract } : {}),
    });
    const meta: MessageMeta = {
      ...(assembled.personaLabel ? { personaLabel: assembled.personaLabel } : {}),
      ...(assembled.memoryCount > 0 ? { memoryCount: assembled.memoryCount } : {}),
      promptVersion: assembled.version,
    };
    ctx.emit({
      type: 'message.started',
      messageId: ctx.messageId,
      sessionId: ctx.sessionId,
      agentId: agent.id,
      modelId: model.id,
      createdAt: new Date().toISOString(),
      meta,
    });

    const result =
      agent.id === 'research'
        ? await this.runResearch(request, ctx, assembled)
        : agent.id === 'document'
          ? await this.runDocument(request, ctx, assembled)
          : await this.runGeneral(request, ctx, assembled);
    return { ...result, meta };
  }

  private async runGeneral(
    request: BuiltinChatRequest,
    ctx: AgentRunContext,
    assembled: AssembledPrompt,
  ): Promise<AgentRunCoreResult> {
    let emitted = false;
    try {
      const output = await this.gateway.streamChat({
        modelId: request.modelId,
        messages: [{ role: 'system', content: assembled.systemText }, ...request.messages],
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

  private async runResearch(
    request: BuiltinChatRequest,
    ctx: AgentRunContext,
    assembled: AssembledPrompt,
  ): Promise<AgentRunCoreResult> {
    const question = lastUserContent(request.messages);
    const topic = extractTopic(question);
    const minSources = this.research.minimumSources;
    let currentStep: TaskStep | undefined;
    let emitted = false;
    const emitStep = (step: TaskStep) => {
      currentStep = step;
      ctx.emit({ type: 'step', step });
    };

    try {
      emitStep({ id: 'plan', title: `拆解问题：${topic}`, status: 'running' });
      await sleep(this.mockDelayMs, ctx.signal);
      const queries = this.research.buildQueries(topic, question);
      emitStep({
        id: 'plan',
        title: `拆解问题：${topic}`,
        status: 'done',
        detail: `生成 ${queries.length} 个检索查询`,
      });

      emitStep({ id: 'search', title: `检索来源（目标 ≥${minSources} 个）`, status: 'running' });
      const collected = await this.research.collect(topic, question, ctx.signal);
      const sources = collected.sources;
      const domainCount = new Set(sources.map((source) => source.domain)).size;

      if (sources.length < minSources) {
        emitStep({
          id: 'search',
          title: `检索来源（目标 ≥${minSources} 个）`,
          status: 'done',
          detail: `候选 ${collected.candidates} 个，有效 ${sources.length} 个`,
        });
        emitStep({
          id: 'verify',
          title: `交叉核对来源（至少 ${minSources} 个）`,
          status: 'failed',
          detail: `有效来源 ${sources.length} 个，少于最低要求 ${minSources} 个`,
        });
        return {
          finishReason: 'error',
          quotaCharged: 0,
          error: {
            code: ERROR_CODES.INSUFFICIENT_SOURCES,
            message: `有效来源不足：仅 ${sources.length} 个（需要至少 ${minSources} 个）；抓取失败 ${collected.fetchFailures} 个、无效链接 ${collected.invalidUrls} 个。不会编造来源或声称已核实。`,
            retryable: true,
            actions: ['retry'],
          },
        };
      }
      emitStep({
        id: 'search',
        title: `检索来源（目标 ≥${minSources} 个）`,
        status: 'done',
        detail: `获取 ${sources.length} 个有效来源（${domainCount} 个独立域名）`,
      });

      emitStep({ id: 'verify', title: `交叉核对 ${sources.length} 个来源`, status: 'running' });
      await sleep(this.mockDelayMs, ctx.signal);
      const sharedTerms = countSharedTerms(sources);
      emitStep({
        id: 'verify',
        title: `交叉核对 ${sources.length} 个来源`,
        status: 'done',
        detail: `已校验 URL、清洗不可信内容${collected.strippedInjection ? '（已移除可疑提示注入片段）' : ''}；${sharedTerms} 个关键词在多个来源交叉出现`,
      });

      emitStep({ id: 'write', title: '生成研究报告与产物', status: 'running' });
      ctx.emit({ type: 'sources', sources: this.research.toSharedSources(sources) });

      let report: string;
      let quotaCharged: number;
      let inputTokens: number | undefined;
      let outputTokens: number | undefined;
      if (this.upstreamMode) {
        const prompt = this.research.buildReportPrompt(question, sources);
        const output = await this.gateway.streamChat({
          modelId: request.modelId,
          messages: [
            // 任务契约保留在 system；人设 / 风格作为低优先级块由 PromptAssembler 追加
            { role: 'system', content: assembled.systemText },
            { role: 'user', content: prompt.user },
          ],
          signal: ctx.signal,
          onDelta: () => undefined,
        });
        report = this.research.finalizeReport(output.text, sources);
        quotaCharged = output.quotaCharged;
        inputTokens = output.usage.inputTokens;
        outputTokens = output.usage.outputTokens;
      } else {
        report = this.research.finalizeReport(this.research.composeMockReport(topic, sources), sources);
        quotaCharged = 8;
        inputTokens = estimateTokens(question);
        outputTokens = estimateTokens(report);
      }

      const citations = this.research.citationSummary(report, sources);
      const artifactTitle = `${topic} 研究报告`;
      const fileName = `${safeFileStem(topic)}-研究报告.md`;
      const artifact = await this.artifacts.createMarkdownArtifact({
        sessionId: ctx.sessionId,
        title: artifactTitle,
        fileName,
        content: report,
        meta: {
          sourceCount: sources.length,
          domainCount,
          verified: true,
          citations: citations.citations,
          citationsAllValid: citations.allValid,
          strippedInjection: collected.strippedInjection,
          provider: this.upstreamMode ? 'upstream-model' : 'mock',
        },
      });
      try {
        await this.streamText(report, ctx, () => {
          emitted = true;
        });
      } catch (error) {
        await this.artifacts.deleteArtifact(artifact.id, artifact.fileKey).catch(() => undefined);
        throw error;
      }
      emitStep({
        id: 'write',
        title: '生成研究报告与产物',
        status: 'done',
        detail: `${sources.length} 个来源、${citations.citations} 处引用；产物支持 MD / PDF 导出`,
      });
      ctx.emit({
        type: 'artifact',
        artifact: {
          id: artifact.id,
          title: artifactTitle,
          format: 'md',
          fileName,
          meta: `${sources.length} 个来源 · ${citations.citations} 处引用 · 可导出 MD / PDF`,
          content: report,
          downloadUrl: `/api/v1/artifacts/${artifact.id}/export?format=md`,
        },
      });
      return { finishReason: 'stop', quotaCharged, inputTokens, outputTokens };
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) {
        if (currentStep) emitStep({ ...currentStep, status: 'failed', detail: '已停止' });
        return { finishReason: 'stopped', quotaCharged: emitted ? 1 : 0 };
      }
      if (error instanceof AppError) {
        if (currentStep) emitStep({ ...currentStep, status: 'failed', detail: error.message });
        return {
          finishReason: 'error',
          quotaCharged: 0,
          error: {
            code: error.code,
            message: error.message,
            retryable: error.retryable ?? true,
            actions: ['retry'],
          },
        };
      }
      throw error;
    }
  }

  private async runDocument(
    request: BuiltinChatRequest,
    ctx: AgentRunContext,
    assembled: AssembledPrompt,
  ): Promise<AgentRunCoreResult> {
    const question = lastUserContent(request.messages);
    const attachmentIds = request.attachmentIds ?? [];
    let currentStep: TaskStep | undefined;
    let emitted = false;
    const emitStep = (step: TaskStep) => {
      currentStep = step;
      ctx.emit({ type: 'step', step });
    };

    try {
      const scope = await this.documents.resolveScope(ctx.userId, {
        sessionId: ctx.sessionId,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      });
      if (scope.length === 0) {
        const guidance =
          '当前还没有可用的文件。请先添加 PDF / Word / TXT 文件（单文件 ≤20MB），我会基于文件内容回答，并标注页码或段落引用。';
        await this.streamText(guidance, ctx, () => {
          emitted = true;
        });
        return {
          finishReason: 'stop',
          quotaCharged: 0,
          inputTokens: estimateTokens(question),
          outputTokens: estimateTokens(guidance),
        };
      }

      const ready = scope.filter((item) => item.status === 'ready');
      if (ready.length === 0) {
        const failed = scope.filter((item) => item.status === 'failed');
        const reason = failed.length
          ? `文件索引失败：${failed
              .slice(0, 2)
              .map((item) => item.error || item.name)
              .join('；')}`
          : '文件仍在索引中，请稍后重试';
        return {
          finishReason: 'error',
          quotaCharged: 0,
          error: {
            code: ERROR_CODES.DOCUMENT_NOT_READY,
            message: `${reason}；可重试索引或更换文件。`,
            retryable: true,
            actions: ['retry', 'add_files'],
          },
        };
      }

      const pages = ready.reduce((sum, item) => sum + (item.pageCount ?? 0), 0);
      const chunks = ready.reduce((sum, item) => sum + (item.chunkCount ?? 0), 0);
      emitStep({ id: 'read', title: `读取 ${ready.length} 个文件`, status: 'running' });
      await sleep(this.mockDelayMs, ctx.signal);
      emitStep({
        id: 'read',
        title: `读取 ${ready.length} 个文件`,
        status: 'done',
        detail: pages > 0 ? `${pages} 页 · ${chunks} 个分块` : `${chunks} 个分块`,
      });

      emitStep({ id: 'locate', title: '定位相关段落（向量检索）', status: 'running' });
      const retrieval = await this.documents.retrieve(ctx.userId, {
        attachmentIds: ready.map((item) => item.id),
        question,
        topK: this.documentTopK,
        maxDistance: this.documentMaxDistance,
        signal: ctx.signal,
      });
      if (retrieval.hits.length === 0) {
        emitStep({
          id: 'locate',
          title: '定位相关段落（向量检索）',
          status: 'done',
          detail: '未找到距离阈值内的相关分块',
        });
        const refusal = refusalText(question);
        await this.streamText(refusal, ctx, () => {
          emitted = true;
        });
        return {
          finishReason: 'refused',
          quotaCharged: this.upstreamMode ? 1 : 4,
          inputTokens: estimateTokens(question),
          outputTokens: estimateTokens(refusal),
        };
      }
      emitStep({
        id: 'locate',
        title: '定位相关段落（向量检索）',
        status: 'done',
        detail: `命中 ${retrieval.hits.length} 个相关分块（top-${this.documentTopK}）`,
      });

      emitStep({ id: 'verify', title: `核对 ${retrieval.hits.length} 处页码 / 原文`, status: 'running' });
      const { sources, blocks } = buildDocumentSources(retrieval.hits);
      if (sources.length === 0) {
        emitStep({
          id: 'verify',
          title: `核对 ${retrieval.hits.length} 处页码 / 原文`,
          status: 'failed',
          detail: '分块缺少有效页码或段落编号，已拒答',
        });
        const refusal = refusalText(question);
        await this.streamText(refusal, ctx, () => {
          emitted = true;
        });
        return {
          finishReason: 'refused',
          quotaCharged: this.upstreamMode ? 1 : 4,
          inputTokens: estimateTokens(question),
          outputTokens: estimateTokens(refusal),
        };
      }
      emitStep({
        id: 'verify',
        title: `核对 ${sources.length} 处页码 / 原文`,
        status: 'done',
        detail: '引用页码 / 段落与原文摘录均来自真实分块',
      });
      ctx.emit({ type: 'sources', sources });

      emitStep({ id: 'answer', title: `基于 ${sources.length} 处原文作答`, status: 'running' });
      let answer: string;
      let quotaCharged: number;
      let inputTokens: number | undefined;
      let outputTokens: number | undefined;
      if (this.upstreamMode) {
        const prompt = buildDocumentPrompt(question, blocks);
        const output = await this.gateway.streamChat({
          modelId: request.modelId,
          messages: [
            // 任务契约保留在 system；人设 / 风格作为低优先级块由 PromptAssembler 追加
            { role: 'system', content: assembled.systemText },
            { role: 'user', content: prompt.user },
          ],
          signal: ctx.signal,
          onDelta: () => undefined,
        });
        answer = finalizeDocumentAnswer(output.text, sources);
        quotaCharged = output.quotaCharged;
        inputTokens = output.usage.inputTokens;
        outputTokens = output.usage.outputTokens;
      } else {
        answer = finalizeDocumentAnswer(composeMockAnswer(sources), sources);
        quotaCharged = 6;
        inputTokens = estimateTokens(question);
        outputTokens = estimateTokens(answer);
      }
      const stats = citationStats(answer, sources.length);
      await this.streamText(answer, ctx, () => {
        emitted = true;
      });
      emitStep({
        id: 'answer',
        title: `基于 ${sources.length} 处原文作答`,
        status: 'done',
        detail: `引用 ${sources.length} 处真实原文${stats.allValid ? '' : '（存在未校验引用编号）'}`,
      });
      return { finishReason: 'stop', quotaCharged, inputTokens, outputTokens };
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) {
        if (currentStep) emitStep({ ...currentStep, status: 'failed', detail: '已停止' });
        return { finishReason: 'stopped', quotaCharged: emitted ? 1 : 0 };
      }
      if (error instanceof AppError) {
        if (currentStep) emitStep({ ...currentStep, status: 'failed', detail: error.message });
        return {
          finishReason: 'error',
          quotaCharged: 0,
          error: {
            code: error.code,
            message: error.message,
            retryable: error.retryable ?? true,
            actions: error.code === ERROR_CODES.ATTACHMENT_NOT_FOUND ? ['add_files'] : ['retry', 'add_files'],
          },
        };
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
}
