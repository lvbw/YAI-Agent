import {
  ERROR_CODES,
  MAX_UPLOAD_BYTES,
  type DocumentChunkView,
  type DocumentDetailResponse,
  type DocumentSummary,
} from '@yai/shared';
import type {
  AttachmentRecord,
  AttachmentRepository,
  DocumentChunkRecord,
  DocumentChunkRepository,
} from '../../db/repositories';
import { AppError, isAbortError } from '../../lib/errors';
import type { ObjectStorage } from '../../storage/storage';
import { chunkBlocks } from './chunker';
import type { EmbeddingProvider } from './embedding';
import { toDocumentSummary } from './mapper';
import { parseDocument } from './parser';

export interface DocumentServiceDeps {
  attachments: AttachmentRepository;
  documentChunks: DocumentChunkRepository;
  embedding: EmbeddingProvider;
  storage: ObjectStorage;
  chunkSize: number;
  overlap: number;
}

export interface DocumentHit {
  chunk: DocumentChunkRecord;
  distance: number;
  attachment: AttachmentRecord;
}

export interface RetrievalResult {
  attachments: AttachmentRecord[];
  readyAttachments: AttachmentRecord[];
  hits: DocumentHit[];
  queryEmbedding: number[] | null;
}

function isValidChunkForAttachment(chunk: DocumentChunkRecord, attachment: AttachmentRecord): boolean {
  if (chunk.page !== null) {
    if (!Number.isInteger(chunk.page) || chunk.page <= 0) return false;
    if (attachment.pageCount !== null && chunk.page > attachment.pageCount) return false;
    return true;
  }
  return chunk.paragraph !== null && Number.isInteger(chunk.paragraph) && chunk.paragraph > 0;
}

/** 文档索引、列表 / 详情与 pgvector 检索。 */
export class DocumentService {
  private readonly attachments: AttachmentRepository;
  private readonly chunks: DocumentChunkRepository;
  private readonly embedding: EmbeddingProvider;
  private readonly storage: ObjectStorage;
  private readonly chunkSize: number;
  private readonly overlap: number;

  constructor(deps: DocumentServiceDeps) {
    this.attachments = deps.attachments;
    this.chunks = deps.documentChunks;
    this.embedding = deps.embedding;
    this.storage = deps.storage;
    this.chunkSize = deps.chunkSize;
    this.overlap = deps.overlap;
  }

  private async findOwned(userId: string, attachmentId: string): Promise<AttachmentRecord> {
    const attachment = await this.attachments.findById(attachmentId);
    if (!attachment || attachment.userId !== userId) {
      throw new AppError(ERROR_CODES.ATTACHMENT_NOT_FOUND, '附件不存在或无权访问', { statusCode: 404 });
    }
    return attachment;
  }

  async list(userId: string, options: { sessionId?: string } = {}): Promise<DocumentSummary[]> {
    const records = await this.attachments.listByUser(userId, { sessionId: options.sessionId });
    return records.map(toDocumentSummary);
  }

  async get(userId: string, attachmentId: string): Promise<DocumentDetailResponse> {
    const attachment = await this.findOwned(userId, attachmentId);
    const chunks = await this.chunks.listByAttachment(attachment.id);
    const views: DocumentChunkView[] = chunks.map((chunk) => ({
      id: chunk.id,
      page: chunk.page,
      paragraph: chunk.paragraph,
      content: chunk.content,
    }));
    return { document: toDocumentSummary(attachment), chunks: views };
  }

  /**
   * 解析已上传内容 → 按真实页 / 段落分块 → embedding → 写入 document_chunks。
   * 失败时附件状态置为 failed 并记录原因，可重新上传后再次调用 complete 重试。
   */
  async complete(userId: string, attachmentId: string): Promise<DocumentSummary> {
    const attachment = await this.findOwned(userId, attachmentId);
    const bytes = await this.storage.get(attachment.storageKey);
    if (!bytes) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '尚未收到上传内容，请先完成文件上传', { statusCode: 409 });
    }
    if (bytes.length === 0) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传内容为空', { statusCode: 400 });
    }
    if (bytes.length > MAX_UPLOAD_BYTES) {
      throw new AppError(ERROR_CODES.FILE_TOO_LARGE, '单个文件不能超过 20MB', { statusCode: 413 });
    }

    await this.attachments.updateIndexing(attachment.id, { status: 'indexing', error: null });
    try {
      const parsed = await parseDocument(bytes, { name: attachment.name, mime: attachment.mime });
      const drafts = chunkBlocks(parsed.blocks, { chunkSize: this.chunkSize, overlap: this.overlap });
      if (drafts.length === 0) {
        throw new AppError(ERROR_CODES.INDEXING_FAILED, '文档没有可用文本分块', { statusCode: 422 });
      }
      const vectors = await this.embedding.embed(drafts.map((draft) => draft.content));
      if (vectors.length !== drafts.length) {
        throw new AppError(ERROR_CODES.INDEXING_FAILED, '向量化数量与分块数量不一致', { statusCode: 422 });
      }
      await this.chunks.deleteByAttachment(attachment.id);
      await this.chunks.createMany(
        drafts.map((draft, index) => ({
          attachmentId: attachment.id,
          page: draft.page,
          paragraph: draft.paragraph,
          ordinal: index,
          content: draft.content,
          embedding: vectors[index] ?? null,
        })),
      );
      const updated = await this.attachments.updateIndexing(attachment.id, {
        status: 'ready',
        pageCount: parsed.pageCount,
        chunkCount: drafts.length,
        error: null,
      });
      return toDocumentSummary(updated ?? attachment);
    } catch (error) {
      const message =
        isAbortError(error) || !(error instanceof AppError)
          ? '文档解析或索引失败'
          : error.message.slice(0, 200);
      await this.attachments.updateIndexing(attachment.id, { status: 'failed', error: message }).catch(() => undefined);
      if (isAbortError(error)) throw error;
      const retryable = error instanceof AppError ? (error.retryable ?? true) : true;
      if (error instanceof AppError && error.code === ERROR_CODES.INDEXING_FAILED) {
        throw new AppError(ERROR_CODES.INDEXING_FAILED, message, { statusCode: 422, retryable });
      }
      throw new AppError(ERROR_CODES.INDEXING_FAILED, `索引失败：${message}`, { statusCode: 422, retryable });
    }
  }

  /** 确定文档助手的文件范围：显式 attachmentIds 优先，否则回退「当前会话附件 + 已加载的未绑定会话附件」。 */
  async resolveScope(
    userId: string,
    input: { sessionId?: string; attachmentIds?: string[] },
  ): Promise<AttachmentRecord[]> {
    if (input.attachmentIds && input.attachmentIds.length > 0) {
      const unique = [...new Set(input.attachmentIds)];
      const found: AttachmentRecord[] = [];
      for (const id of unique) {
        found.push(await this.findOwned(userId, id));
      }
      return found;
    }
    if (input.sessionId) {
      const all = await this.attachments.listByUser(userId);
      return all.filter((item) => item.sessionId === null || item.sessionId === input.sessionId);
    }
    return [];
  }

  /** 对问题做 embedding，并用 pgvector 余弦距离在可用附件范围内检索相关分块。 */
  async retrieve(
    userId: string,
    input: {
      sessionId?: string;
      attachmentIds?: string[];
      question: string;
      topK: number;
      maxDistance: number;
      signal?: AbortSignal;
    },
  ): Promise<RetrievalResult> {
    const attachments = await this.resolveScope(userId, {
      sessionId: input.sessionId,
      attachmentIds: input.attachmentIds,
    });
    const readyAttachments = attachments.filter((item) => item.status === 'ready');
    if (readyAttachments.length === 0 || !input.question.trim()) {
      return { attachments, readyAttachments, hits: [], queryEmbedding: null };
    }
    if (input.signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
    const [queryEmbedding] = await this.embedding.embed([input.question], { signal: input.signal });
    if (!queryEmbedding || queryEmbedding.length === 0) {
      return { attachments, readyAttachments, hits: [], queryEmbedding: null };
    }
    const results = await this.chunks.searchByEmbedding({
      attachmentIds: readyAttachments.map((item) => item.id),
      embedding: queryEmbedding,
      limit: Math.max(input.topK * 2, input.topK),
    });
    const byId = new Map(readyAttachments.map((item) => [item.id, item]));
    const hits: DocumentHit[] = [];
    for (const result of results) {
      if (result.distance > input.maxDistance) continue;
      const attachment = byId.get(result.chunk.attachmentId);
      if (!attachment) continue;
      if (!isValidChunkForAttachment(result.chunk, attachment)) continue;
      hits.push({ chunk: result.chunk, distance: result.distance, attachment });
      if (hits.length >= input.topK) break;
    }
    return { attachments, readyAttachments, hits, queryEmbedding };
  }

  toSummary(record: AttachmentRecord): DocumentSummary {
    return toDocumentSummary(record);
  }
}
