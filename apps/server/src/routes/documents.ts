import type { FastifyInstance } from 'fastify';
import type { DocumentDetailResponse, DocumentListResponse } from '@yai/shared';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { DocumentService } from '../modules/documents/document.service';

/** 文档助手文件范围：列出当前用户已上传文件与单个文件的解析分块（用于引用定位）。 */
export function registerDocumentRoutes(
  app: FastifyInstance,
  deps: { documents: DocumentService; auth: AuthService },
): void {
  app.get('/api/v1/documents', async (request): Promise<DocumentListResponse> => {
    const session = await requireAuth(request, deps.auth);
    const query = request.query as { sessionId?: string };
    const documents = await deps.documents.list(session.userId, {
      ...(query.sessionId ? { sessionId: query.sessionId } : {}),
    });
    return { documents };
  });

  app.get('/api/v1/documents/:id', async (request): Promise<DocumentDetailResponse> => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    return deps.documents.get(session.userId, id);
  });
}
