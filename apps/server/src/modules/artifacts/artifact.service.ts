import { randomUUID } from 'node:crypto';
import { ERROR_CODES, type Artifact } from '@yai/shared';
import type {
  ArtifactRecord,
  ArtifactRepository,
  JsonObject,
  SessionRepository,
} from '../../db/repositories';
import type { ObjectStorage } from '../../storage/storage';
import { AppError } from '../../lib/errors';
import { renderMarkdownToPdf } from './pdf';

export interface ArtifactServiceDeps {
  artifacts: ArtifactRepository;
  sessions: SessionRepository;
  storage: ObjectStorage;
  pdfFontPath?: string;
}

export interface CreateMarkdownArtifactInput {
  id?: string;
  sessionId: string;
  title: string;
  fileName: string;
  content: string;
  meta?: JsonObject;
}

export interface ArtifactExportResult {
  fileName: string;
  contentType: string;
  data: Buffer;
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\r\n"\\/]+/g, '_').replace(/^\.+/, '').trim();
  return cleaned || 'artifact';
}

function withExtension(fileName: string, extension: string): string {
  const base = fileName.replace(/\.[a-z0-9]{1,8}$/i, '');
  return `${base}.${extension}`;
}

/** 产物持久化与导出：只在内容完整生成后落库（完成后才可导出）。 */
export class ArtifactService {
  private readonly artifacts: ArtifactRepository;
  private readonly sessions: SessionRepository;
  private readonly storage: ObjectStorage;
  private readonly pdfFontPath: string | undefined;

  constructor(deps: ArtifactServiceDeps) {
    this.artifacts = deps.artifacts;
    this.sessions = deps.sessions;
    this.storage = deps.storage;
    this.pdfFontPath = deps.pdfFontPath;
  }

  async createMarkdownArtifact(input: CreateMarkdownArtifactInput): Promise<ArtifactRecord> {
    const id = input.id ?? randomUUID();
    const fileKey = `artifacts/${id}.md`;
    await this.storage.put(fileKey, Buffer.from(input.content, 'utf8'), 'text/markdown');
    return this.artifacts.create({
      id,
      sessionId: input.sessionId,
      title: input.title,
      format: 'md',
      fileKey,
      content: input.content,
      meta: { ...(input.meta ?? {}), fileName: sanitizeFileName(input.fileName) },
    });
  }

  /** 停止 / 失败时清理未完成产物，避免半成品被导出。 */
  async deleteArtifact(id: string, fileKey?: string | null): Promise<void> {
    await this.artifacts.delete(id);
    await this.storage.delete(fileKey ?? `artifacts/${id}.md`).catch(() => undefined);
    await this.storage.delete(`artifacts/${id}.pdf`).catch(() => undefined);
  }

  async exportArtifact(
    userId: string,
    artifactId: string,
    format: Artifact['format'],
  ): Promise<ArtifactExportResult> {
    const artifact = await this.artifacts.findById(artifactId);
    if (!artifact) {
      throw new AppError(ERROR_CODES.ARTIFACT_NOT_FOUND, '产物不存在', { statusCode: 404 });
    }
    const session = await this.sessions.findById(artifact.sessionId);
    if (!session) {
      throw new AppError(ERROR_CODES.ARTIFACT_NOT_FOUND, '产物不存在', { statusCode: 404 });
    }
    if (session.userId !== userId) {
      throw new AppError(ERROR_CODES.FORBIDDEN, '无权导出该产物', { statusCode: 403 });
    }
    const content = artifact.content ?? (artifact.fileKey ? (await this.storage.get(artifact.fileKey))?.toString('utf8') : null);
    if (!content || !content.trim()) {
      throw new AppError(ERROR_CODES.ARTIFACT_NOT_READY, '产物尚未完成，暂不可导出', { statusCode: 409 });
    }
    const metaFileName = typeof artifact.meta?.fileName === 'string' ? artifact.meta.fileName : `${artifact.title}.md`;
    if (format === 'md') {
      return {
        fileName: sanitizeFileName(withExtension(metaFileName, 'md')),
        contentType: 'text/markdown; charset=utf-8',
        data: Buffer.from(content, 'utf8'),
      };
    }
    const cacheKey = `artifacts/${artifact.id}.pdf`;
    const cached = await this.storage.get(cacheKey);
    const pdfData =
      cached ??
      (await (async () => {
        const rendered = await renderMarkdownToPdf(content, {
          title: artifact.title,
          fontPath: this.pdfFontPath,
        });
        await this.storage.put(cacheKey, rendered, 'application/pdf').catch(() => undefined);
        return rendered;
      })());
    return {
      fileName: sanitizeFileName(withExtension(metaFileName, 'pdf')),
      contentType: 'application/pdf',
      data: pdfData,
    };
  }
}
