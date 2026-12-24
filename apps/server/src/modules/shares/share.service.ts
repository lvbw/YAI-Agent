import { randomBytes } from 'node:crypto';
import { ERROR_CODES, type CreateShareRequest, type ShareSnapshot } from '@yai/shared';
import { AppError } from '../../lib/errors';

/** 只读分享（脚手架为内存实现；Phase 2 落 Postgres，并接入撤销与过期策略）。 */
export class ShareService {
  private readonly shares = new Map<string, ShareSnapshot>();

  create(input: CreateShareRequest): ShareSnapshot {
    const token = randomBytes(32).toString('base64url');
    const snapshot: ShareSnapshot = {
      token,
      title: input.title,
      createdAt: new Date().toISOString(),
      messages: input.messages,
      ...(input.sources ? { sources: input.sources } : {}),
      ...(input.artifact ? { artifact: input.artifact } : {}),
    };
    this.shares.set(token, snapshot);
    return snapshot;
  }

  get(token: string): ShareSnapshot {
    const found = this.shares.get(token);
    if (!found) {
      throw new AppError(ERROR_CODES.SHARE_NOT_FOUND, '分享链接不存在或已删除', { statusCode: 404 });
    }
    if (found.revokedAt) {
      throw new AppError(ERROR_CODES.SHARE_REVOKED, '分享链接已失效或已撤销', { statusCode: 410 });
    }
    return found;
  }

  revoke(token: string): void {
    const found = this.shares.get(token);
    if (!found) {
      throw new AppError(ERROR_CODES.SHARE_NOT_FOUND, '分享链接不存在或已删除', { statusCode: 404 });
    }
    if (!found.revokedAt) found.revokedAt = new Date().toISOString();
  }
}
