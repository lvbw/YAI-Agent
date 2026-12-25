import type { DocumentSummary } from '@yai/shared';
import type { AttachmentRecord } from '../../db/repositories';

export function toDocumentSummary(record: AttachmentRecord): DocumentSummary {
  return {
    id: record.id,
    name: record.name,
    mime: record.mime,
    sizeBytes: record.sizeBytes,
    status: record.status,
    sessionId: record.sessionId,
    pageCount: record.pageCount,
    chunkCount: record.chunkCount,
    error: record.error,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
