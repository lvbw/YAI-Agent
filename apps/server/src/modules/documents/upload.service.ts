import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  documentExtension,
  ERROR_CODES,
  MAX_UPLOAD_BYTES,
  MIME_BY_EXTENSION,
  normalizeMime,
  type UploadPresignRequest,
  type UploadPresignResponse,
} from '@yai/shared';
import type { AttachmentRecord, AttachmentRepository } from '../../db/repositories';
import { AppError } from '../../lib/errors';
import type { ObjectStorage } from '../../storage/storage';
import { toDocumentSummary } from './mapper';

export interface UploadServiceDeps {
  attachments: AttachmentRepository;
  storage: ObjectStorage;
  signingSecret: string;
  uploadTtlSeconds: number;
  publicBaseUrl?: string;
  now?: () => Date;
}

export interface UploadContentInput {
  attachmentId: string;
  expires: string;
  signature: string;
  bytes: Buffer;
  contentType: string;
}

function normalizeUploadMime(mime: string): string {
  return normalizeMime(mime);
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * 附件上传：预签名 URL（HMAC，限时）→ 直传内容 → 完成索引（由 DocumentService 触发）。
 * 在对象存储凭据到位前，预签名 URL 指向本服务的受签名保护的上传端点。
 */
export class UploadService {
  private readonly attachments: AttachmentRepository;
  private readonly storage: ObjectStorage;
  private readonly signingSecret: string;
  private readonly uploadTtlSeconds: number;
  private readonly publicBaseUrl: string;
  private readonly now: () => Date;

  constructor(deps: UploadServiceDeps) {
    this.attachments = deps.attachments;
    this.storage = deps.storage;
    this.signingSecret = deps.signingSecret;
    this.uploadTtlSeconds = deps.uploadTtlSeconds;
    this.publicBaseUrl = (deps.publicBaseUrl ?? '').trim().replace(/\/+$/, '');
    this.now = deps.now ?? (() => new Date());
  }

  private sign(attachmentId: string, expires: number): string {
    return createHmac('sha256', this.signingSecret).update(`${attachmentId}:${expires}`).digest('base64url');
  }

  validateFileType(input: { name: string; mime: string }): { extension: string; mime: string } {
    const extension = documentExtension(input.name);
    if (!extension) {
      throw new AppError(ERROR_CODES.UNSUPPORTED_FILE_TYPE, '仅支持 PDF / Word（.doc、.docx）/ TXT 文件', {
        statusCode: 415,
      });
    }
    const mime = normalizeUploadMime(input.mime);
    if (!(MIME_BY_EXTENSION[extension] as readonly string[]).includes(mime)) {
      throw new AppError(ERROR_CODES.UNSUPPORTED_FILE_TYPE, '文件扩展名与 MIME 类型不匹配或不受支持', {
        statusCode: 415,
      });
    }
    return { extension, mime };
  }

  async presign(userId: string, input: UploadPresignRequest): Promise<UploadPresignResponse> {
    if (input.sizeBytes > MAX_UPLOAD_BYTES) {
      throw new AppError(ERROR_CODES.FILE_TOO_LARGE, '单个文件不能超过 20MB', { statusCode: 413 });
    }
    const { extension, mime } = this.validateFileType(input);
    const id = randomUUID();
    const storageKey = `attachments/${id}.${extension}`;
    const attachment = await this.attachments.create({
      id,
      userId,
      sessionId: input.sessionId ?? null,
      name: input.name.trim(),
      mime,
      sizeBytes: input.sizeBytes,
      status: 'indexing',
      storageKey,
    });
    const expires = Math.floor(this.now().getTime() / 1000) + this.uploadTtlSeconds;
    const signature = this.sign(id, expires);
    const path = `/api/v1/uploads/${encodeURIComponent(id)}/content?expires=${expires}&signature=${signature}`;
    return {
      attachment: toDocumentSummary(attachment),
      upload: {
        url: `${this.publicBaseUrl}${path}`,
        method: 'PUT',
        headers: { 'content-type': mime },
        expiresAt: new Date(expires * 1000).toISOString(),
      },
    };
  }

  verifySignature(attachmentId: string, expiresRaw: string, signature: string): void {
    const expires = Number(expiresRaw);
    if (!Number.isInteger(expires) || !signature) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传链接无效', { statusCode: 403 });
    }
    if (expires * 1000 < this.now().getTime()) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传链接已过期，请重新获取', { statusCode: 403 });
    }
    const expected = this.sign(attachmentId, expires);
    if (!safeEqual(expected, signature)) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传链接签名无效', { statusCode: 403 });
    }
  }

  async writeContent(input: UploadContentInput): Promise<AttachmentRecord> {
    this.verifySignature(input.attachmentId, input.expires, input.signature);
    const attachment = await this.attachments.findById(input.attachmentId);
    if (!attachment) {
      throw new AppError(ERROR_CODES.NOT_FOUND, '上传任务不存在', { statusCode: 404 });
    }
    if (input.bytes.length === 0) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传内容为空', { statusCode: 400 });
    }
    if (input.bytes.length > MAX_UPLOAD_BYTES) {
      throw new AppError(ERROR_CODES.FILE_TOO_LARGE, '单个文件不能超过 20MB', { statusCode: 413 });
    }
    if (input.bytes.length !== attachment.sizeBytes) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传大小与预签名时声明的大小不一致', { statusCode: 400 });
    }
    const actualMime = normalizeUploadMime(input.contentType);
    if (actualMime && actualMime !== attachment.mime) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '上传内容类型与预签名不一致', { statusCode: 400 });
    }
    if (!actualMime) {
      throw new AppError(ERROR_CODES.UPLOAD_INVALID, '缺少 Content-Type 请求头', { statusCode: 400 });
    }
    await this.storage.put(attachment.storageKey, input.bytes, attachment.mime);
    return (await this.attachments.updateIndexing(attachment.id, { status: 'indexing', error: null })) ?? attachment;
  }
}
