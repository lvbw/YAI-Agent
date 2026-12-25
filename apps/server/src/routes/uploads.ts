import type { FastifyInstance } from 'fastify';
import {
  ERROR_CODES,
  MAX_UPLOAD_BYTES,
  UploadPresignRequestSchema,
  type UploadCompleteResponse,
} from '@yai/shared';
import { AppError } from '../lib/errors';
import { requireAuth } from '../lib/user';
import type { AuthService } from '../modules/auth/auth.service';
import type { DocumentService } from '../modules/documents/document.service';
import type { UploadService } from '../modules/documents/upload.service';

/**
 * 附件上传：
 * - POST /uploads/presign：需登录；校验格式（PDF / Word / TXT）与大小（≤20MB），返回限时预签名直传 URL；
 * - PUT /uploads/:id/content：凭签名直传原始字节（不依赖 Cookie / 登录态）；
 * - POST /uploads/:id/complete：需登录且校验归属；解析、分块、向量化并写入状态（indexing / ready / failed）。
 */
export function registerUploadRoutes(
  app: FastifyInstance,
  deps: { uploads: UploadService; documents: DocumentService; auth: AuthService },
): void {
  app.post('/api/v1/uploads/presign', async (request) => {
    const session = await requireAuth(request, deps.auth);
    const raw = request.body as Record<string, unknown> | null | undefined;
    const rawSize = raw && typeof raw.sizeBytes === 'number' ? raw.sizeBytes : undefined;
    const parsed = UploadPresignRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      if (rawSize !== undefined && rawSize > MAX_UPLOAD_BYTES) {
        throw new AppError(ERROR_CODES.FILE_TOO_LARGE, '单个文件不能超过 20MB', { statusCode: 413 });
      }
      throw new AppError(ERROR_CODES.INVALID_REQUEST, '上传参数不合法（仅支持白名单字段）', {
        statusCode: 400,
        details: {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      });
    }
    return deps.uploads.presign(session.userId, parsed.data);
  });

  app.put(
    '/api/v1/uploads/:id/content',
    { bodyLimit: MAX_UPLOAD_BYTES + 1024 },
    async (request) => {
      const { id } = request.params as { id: string };
      const query = request.query as { expires?: string; signature?: string };
      const body = request.body;
      const bytes = Buffer.isBuffer(body)
        ? body
        : typeof body === 'string'
          ? Buffer.from(body, 'utf8')
          : null;
      if (!bytes) {
        throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传内容格式不合法（需要原始文件字节）', {
          statusCode: 400,
        });
      }
      const header = request.headers['content-type'];
      const contentType = Array.isArray(header) ? (header[0] ?? '') : (header ?? '');
      const attachment = await deps.uploads.writeContent({
        attachmentId: id,
        expires: query.expires ?? '',
        signature: query.signature ?? '',
        bytes,
        contentType,
      });
      return { ok: true, attachmentId: attachment.id, sizeBytes: attachment.sizeBytes };
    },
  );

  app.post('/api/v1/uploads/:id/complete', async (request) => {
    const session = await requireAuth(request, deps.auth);
    const { id } = request.params as { id: string };
    const document = await deps.documents.complete(session.userId, id);
    const response: UploadCompleteResponse = { document };
    return response;
  });
}
