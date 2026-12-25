import { z } from 'zod';
import { ArtifactSchema, SourceSchema } from './chat';

/**
 * Web 只读分享页契约。
 * 分享快照只接受白名单字段（strictObject），从结构上杜绝 apiKey 等敏感字段进入分享。
 */

export const ShareMessageSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(20_000),
  modelName: z.string().max(80).optional(),
});
export type ShareMessage = z.infer<typeof ShareMessageSchema>;

export const CreateShareRequestSchema = z.strictObject({
  title: z.string().min(1).max(200),
  messages: z.array(ShareMessageSchema).min(1).max(200),
  sources: z.array(SourceSchema).max(50).optional(),
  artifact: ArtifactSchema.optional(),
  hideAttachments: z.boolean().optional(),
});
export type CreateShareRequest = z.infer<typeof CreateShareRequestSchema>;

export interface ShareSnapshot {
  token: string;
  title: string;
  createdAt: string;
  revokedAt?: string;
  messages: ShareMessage[];
  sources?: z.infer<typeof SourceSchema>[];
  artifact?: z.infer<typeof ArtifactSchema>;
  /** 分享者选择隐藏附件与文档引用（快照中不保留文档分块来源）。 */
  hideAttachments?: boolean;
}

export interface CreateShareResponse {
  token: string;
  url: string;
  createdAt: string;
}

export type ShareListItemStatus = 'active' | 'revoked' | 'expired';

export interface ShareListResponse {
  shares: Array<{
    token: string;
    url: string;
    title: string;
    status: ShareListItemStatus;
    createdAt: string;
    revokedAt: string | null;
    expiresAt: string | null;
  }>;
}
