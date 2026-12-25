import { z } from 'zod';

/**
 * 文档助手契约：附件上传、文档列表 / 详情与解析状态。
 * 上传采用「预签名 URL → 直传内容 → 完成索引」流程；对象存储可插拔
 * （当前服务端实现为本地磁盘驱动，S3 兼容驱动待凭据接入）。
 */

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export const SUPPORTED_DOCUMENT_EXTENSIONS = ['pdf', 'docx', 'doc', 'txt'] as const;
export type SupportedDocumentExtension = (typeof SUPPORTED_DOCUMENT_EXTENSIONS)[number];

/** 允许的 MIME；text/plain 可带 charset 参数，由服务端在入口做归一化。 */
export const SUPPORTED_DOCUMENT_MIMES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/plain',
] as const;

export const MIME_BY_EXTENSION: Record<SupportedDocumentExtension, readonly string[]> = {
  pdf: ['application/pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
  doc: ['application/msword', 'application/octet-stream'],
  txt: ['text/plain'],
};

export function documentExtension(name: string): SupportedDocumentExtension | null {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  const ext = match?.[1]?.toLowerCase();
  return ext && (SUPPORTED_DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)
    ? (ext as SupportedDocumentExtension)
    : null;
}

export function normalizeMime(mime: string): string {
  return mime.trim().toLowerCase().split(';')[0]?.trim() ?? '';
}

export const UploadPresignRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(255),
  mime: z.string().trim().min(1).max(128),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  sessionId: z.string().min(1).max(128).optional(),
});
export type UploadPresignRequest = z.infer<typeof UploadPresignRequestSchema>;

export const DocumentStatusSchema = z.enum(['indexing', 'ready', 'failed']);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export interface DocumentSummary {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  status: DocumentStatus;
  sessionId: string | null;
  pageCount: number | null;
  chunkCount: number | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UploadPresignResponse {
  attachment: DocumentSummary;
  upload: {
    url: string;
    method: 'PUT';
    headers: Record<string, string>;
    expiresAt: string;
  };
}

export interface UploadCompleteResponse {
  document: DocumentSummary;
}

export interface DocumentListResponse {
  documents: DocumentSummary[];
}

export interface DocumentChunkView {
  id: string;
  page: number | null;
  paragraph: number | null;
  content: string;
}

export interface DocumentDetailResponse {
  document: DocumentSummary;
  chunks: DocumentChunkView[];
}
