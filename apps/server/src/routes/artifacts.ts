import type { FastifyInstance } from 'fastify';
import { ERROR_CODES, type Artifact } from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { ArtifactService } from '../modules/artifacts/artifact.service';
import type { AuthService } from '../modules/auth/auth.service';

/** 产物导出：仅完成后可导出；MD 与 PDF 同源（Markdown 源文 → 渲染 PDF）。 */
export function registerArtifactRoutes(
  app: FastifyInstance,
  deps: { artifacts: ArtifactService; auth: AuthService },
): void {
  app.post('/api/v1/artifacts/:id/export', async (request, reply) => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    const query = request.query as { format?: string };
    const format = (query.format ?? 'md').toLowerCase();
    if (format !== 'md' && format !== 'pdf') {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, '导出格式仅支持 md 或 pdf', { statusCode: 400 });
    }
    const result = await deps.artifacts.exportArtifact(session.userId, id, format as Artifact['format']);
    const encoded = encodeURIComponent(result.fileName);
    reply
      .header('content-type', result.contentType)
      .header('content-disposition', `attachment; filename="${result.fileName.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encoded}`)
      .header('content-length', String(result.data.length))
      .send(result.data);
  });
}
