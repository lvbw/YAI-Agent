import { randomBytes } from 'node:crypto';
import { ERROR_CODES, type CreateShareRequest, type ShareSnapshot } from '@yai/shared';
import { AppError } from '../../lib/errors';
import type { ShareRepository } from '../../db/repositories';

export interface ShareServiceOptions {
  repository: ShareRepository;
  now?: () => Date;
}

/** 只读分享（Postgres 持久化；撤销或过期后 GET 返回 410）。 */
export class ShareService {
  private readonly repository: ShareRepository;
  private readonly now: () => Date;

  constructor(options: ShareServiceOptions) {
    this.repository = options.repository;
    this.now = options.now ?? (() => new Date());
  }

  async create(input: CreateShareRequest, options: { userId?: string } = {}): Promise<ShareSnapshot> {
    const token = randomBytes(32).toString('base64url');
    const snapshot: ShareSnapshot = {
      token,
      title: input.title,
      createdAt: this.now().toISOString(),
      messages: input.messages,
      ...(input.sources ? { sources: input.sources } : {}),
      ...(input.artifact ? { artifact: input.artifact } : {}),
    };
    const record = await this.repository.create({
      token,
      userId: options.userId ?? null,
      title: input.title,
      snapshot,
    });
    return record.snapshot;
  }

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

  async revoke(token: string): Promise<void> {
    const record = await this.repository.revoke(token, this.now());
    if (!record) {
      throw new AppError(ERROR_CODES.SHARE_NOT_FOUND, '分享链接不存在或已删除', { statusCode: 404 });
    }
  }
}
