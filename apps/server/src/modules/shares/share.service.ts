import { randomBytes } from 'node:crypto';
import {
  ERROR_CODES,
  type CreateShareRequest,
  type ShareListItemStatus,
  type ShareSnapshot,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import type { ShareRecord, ShareRepository } from '../../db/repositories';

export interface ShareListEntry {
  token: string;
  title: string;
  status: ShareListItemStatus;
  createdAt: string;
  revokedAt: string | null;
  expiresAt: string | null;
}

export interface ShareServiceOptions {
  repository: ShareRepository;
  now?: () => Date;
}

/** 文档附件来源（含附件引用 / 真实页码 / 段落 / 原文摘录），隐藏附件时从分享快照中剔除。 */
function isAttachmentSource(source: NonNullable<CreateShareRequest['sources']>[number]): boolean {
  return Boolean(source.attachmentId || source.page || source.paragraph || source.quote);
}

/** 只读分享（Postgres 持久化；撤销或过期后 GET 返回 410）。 */
export class ShareService {
  private readonly repository: ShareRepository;
  private readonly now: () => Date;

  constructor(options: ShareServiceOptions) {
    this.repository = options.repository;
    this.now = options.now ?? (() => new Date());
  }

  /** 创建分享必须归属登录用户；token 为 256-bit 随机值。 */
  async create(input: CreateShareRequest, options: { userId: string }): Promise<ShareSnapshot> {
    const token = randomBytes(32).toString('base64url');
    const hideAttachments = input.hideAttachments === true;
    const sources = input.sources
      ? hideAttachments
        ? input.sources.filter((source) => !isAttachmentSource(source))
        : input.sources
      : undefined;
    const snapshot: ShareSnapshot = {
      token,
      title: input.title,
      createdAt: this.now().toISOString(),
      messages: input.messages,
      ...(sources && sources.length > 0 ? { sources } : {}),
      ...(input.artifact ? { artifact: input.artifact } : {}),
      ...(hideAttachments ? { hideAttachments: true } : {}),
    };
    const record = await this.repository.create({
      token,
      userId: options.userId,
      title: input.title,
      snapshot,
    });
    return record.snapshot;
  }

  /** 公开只读：不需要登录；不存在 404，已撤销 / 过期 410。 */
  async get(token: string): Promise<ShareSnapshot> {
    const record = await this.repository.findByToken(token);
    if (!record) {
      throw new AppError(ERROR_CODES.SHARE_NOT_FOUND, '分享链接不存在或已删除', { statusCode: 404 });
    }
    const expired = record.expiresAt !== null && record.expiresAt.getTime() <= this.now().getTime();
    if (record.revokedAt || expired) {
      throw new AppError(ERROR_CODES.SHARE_REVOKED, '分享链接已失效或已撤销', { statusCode: 410 });
    }
    return record.snapshot;
  }

  /** 我创建的分享列表（管理 / 撤销）：按创建时间倒序。 */
  async list(userId: string, options: { limit?: number } = {}): Promise<ShareListEntry[]> {
    const records = await this.repository.listByUser(userId, options);
    const now = this.now().getTime();
    return records.map((record: ShareRecord) => {
      const expired = record.expiresAt !== null && record.expiresAt.getTime() <= now;
      const status: ShareListItemStatus = record.revokedAt
        ? 'revoked'
        : expired
          ? 'expired'
          : 'active';
      return {
        token: record.token,
        title: record.title,
        status,
        createdAt: record.createdAt.toISOString(),
        revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
        expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
      };
    });
  }

  /** 撤销必须由创建者本人操作：非本人 403；不存在 404；重复撤销幂等。 */
  async revoke(token: string, options: { userId: string }): Promise<void> {
    const record = await this.repository.findByToken(token);
    if (!record) {
      throw new AppError(ERROR_CODES.SHARE_NOT_FOUND, '分享链接不存在或已删除', { statusCode: 404 });
    }
    if (record.userId !== options.userId) {
      throw new AppError(ERROR_CODES.FORBIDDEN, '无权撤销该分享', { statusCode: 403 });
    }
    const revoked = await this.repository.revoke(token, this.now());
    if (!revoked) {
      throw new AppError(ERROR_CODES.SHARE_NOT_FOUND, '分享链接不存在或已删除', { statusCode: 404 });
    }
  }
}
