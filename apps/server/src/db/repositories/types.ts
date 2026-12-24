import type { AgentId, PlanId, ShareSnapshot, Source, TaskStep, Usage } from '@yai/shared';

/**
 * 仓储接口（Phase 2）：业务服务只依赖这些接口，Postgres 实现位于 ./postgres。
 * 约定：所有读取返回的 Date 为真实 Date 对象；JSONB 字段已解析为对象 / 数组。
 */

export type JsonObject = Record<string, unknown>;
export type MessageRole = 'user' | 'assistant' | 'system';
export type ModelSource = 'builtin' | 'custom' | 'local';
export type FinishReason = 'stop' | 'stopped' | 'refused' | 'error';
export type ArtifactFormat = 'md' | 'pdf';
export type AttachmentStatus = 'indexing' | 'ready' | 'failed';
export type SubscriptionStatus = 'active' | 'expired' | 'revoked' | 'pending';
export type QuotaLedgerReason = 'estimate' | 'charge' | 'stop' | 'failure' | 'adjust' | 'refund';

export interface UserRecord {
  id: string;
  phone: string | null;
  email: string | null;
  plan: PlanId;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserRepository {
  /** 幂等创建占位用户（x-user-id 占位阶段使用）。 */
  ensure(id: string): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  setPlan(id: string, plan: PlanId): Promise<UserRecord | null>;
}

export interface SessionRecord {
  id: string;
  userId: string;
  agentId: AgentId;
  title: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSessionInput {
  id?: string;
  userId: string;
  agentId: AgentId;
  title?: string | null;
}

export interface SessionRepository {
  findById(id: string): Promise<SessionRecord | null>;
  listByUser(userId: string, options?: { agentId?: AgentId; limit?: number }): Promise<SessionRecord[]>;
  /** 幂等创建会话；若 id 已存在则返回原记录（调用方负责归属校验）。 */
  getOrCreate(input: CreateSessionInput): Promise<SessionRecord>;
  /** 更新标题或刷新 updated_at；patch 为空时只刷新 updated_at。 */
  touch(id: string, patch?: { title?: string | null; updatedAt?: Date }): Promise<SessionRecord | null>;
  delete(id: string): Promise<boolean>;
}

export interface MessageRecord {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  modelSource: ModelSource | null;
  modelLabel: string | null;
  steps: TaskStep[] | null;
  sources: Source[] | null;
  artifactId: string | null;
  usage: Usage | null;
  finishReason: FinishReason | null;
  createdAt: Date;
}

export interface CreateMessageInput {
  id?: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  modelSource?: ModelSource | null;
  modelLabel?: string | null;
  steps?: TaskStep[] | null;
  sources?: Source[] | null;
  artifactId?: string | null;
  usage?: Usage | null;
  finishReason?: FinishReason | null;
}

export interface MessageRepository {
  create(input: CreateMessageInput): Promise<MessageRecord>;
  findById(id: string): Promise<MessageRecord | null>;
  listBySession(sessionId: string, options?: { limit?: number }): Promise<MessageRecord[]>;
  deleteBySession(sessionId: string): Promise<number>;
}

export interface ArtifactRecord {
  id: string;
  sessionId: string;
  messageId: string | null;
  title: string;
  format: ArtifactFormat;
  fileKey: string | null;
  meta: JsonObject | null;
  createdAt: Date;
}

export interface CreateArtifactInput {
  id?: string;
  sessionId: string;
  messageId?: string | null;
  title: string;
  format: ArtifactFormat;
  fileKey?: string | null;
  meta?: JsonObject | null;
}

export interface ArtifactRepository {
  create(input: CreateArtifactInput): Promise<ArtifactRecord>;
  findById(id: string): Promise<ArtifactRecord | null>;
  listBySession(sessionId: string): Promise<ArtifactRecord[]>;
  delete(id: string): Promise<boolean>;
}

export interface AttachmentRecord {
  id: string;
  userId: string;
  sessionId: string | null;
  name: string;
  mime: string;
  sizeBytes: number;
  status: AttachmentStatus;
  storageKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAttachmentInput {
  id?: string;
  userId: string;
  sessionId?: string | null;
  name: string;
  mime: string;
  sizeBytes: number;
  status?: AttachmentStatus;
  storageKey: string;
}

export interface AttachmentRepository {
  create(input: CreateAttachmentInput): Promise<AttachmentRecord>;
  findById(id: string): Promise<AttachmentRecord | null>;
  listByUser(userId: string, options?: { sessionId?: string; limit?: number }): Promise<AttachmentRecord[]>;
  updateStatus(id: string, status: AttachmentStatus): Promise<AttachmentRecord | null>;
  delete(id: string): Promise<boolean>;
}

export interface DocumentChunkRecord {
  id: string;
  attachmentId: string;
  page: number | null;
  paragraph: number | null;
  content: string;
  embedding: number[] | null;
  createdAt: Date;
}

export interface CreateDocumentChunkInput {
  id?: string;
  attachmentId: string;
  page?: number | null;
  paragraph?: number | null;
  content: string;
  embedding?: number[] | null;
}

export interface DocumentChunkSearchResult {
  chunk: DocumentChunkRecord;
  distance: number;
}

export interface DocumentChunkRepository {
  createMany(inputs: CreateDocumentChunkInput[]): Promise<DocumentChunkRecord[]>;
  listByAttachment(attachmentId: string, options?: { limit?: number }): Promise<DocumentChunkRecord[]>;
  deleteByAttachment(attachmentId: string): Promise<number>;
  /** pgvector 余弦距离检索（embedding <=> query），仅返回带 embedding 的分块。 */
  searchByEmbedding(input: {
    attachmentIds: string[];
    embedding: number[];
    limit?: number;
  }): Promise<DocumentChunkSearchResult[]>;
}

export interface QuotaAccountRecord {
  userId: string;
  plan: PlanId;
  total: number;
  used: number;
  periodStart: Date;
  periodEnd: Date;
}

export interface QuotaLedgerRecord {
  id: string;
  userId: string;
  periodStart: Date;
  delta: number;
  reason: QuotaLedgerReason;
  refId: string | null;
  meta: JsonObject | null;
  createdAt: Date;
}

export interface QuotaAccountContext {
  userId: string;
  periodStart: Date;
  periodEnd: Date;
  freeTotal: number;
  proTotal: number;
}

export interface QuotaRepository {
  /** 读取或创建/重置当前周期账户（跨月时 used 归零，保留 plan）。 */
  getOrCreateAccount(input: QuotaAccountContext): Promise<QuotaAccountRecord>;
  /** 原子实扣：封顶为剩余额度、不出现负数，并写入账本流水。 */
  applyCharge(
    input: QuotaAccountContext & {
      points: number;
      reason: 'charge' | 'stop';
      refId?: string | null;
      meta?: JsonObject | null;
    },
  ): Promise<{ charged: number; account: QuotaAccountRecord; ledger: QuotaLedgerRecord }>;
  appendLedger(input: {
    userId: string;
    periodStart: Date;
    delta: number;
    reason: QuotaLedgerReason;
    refId?: string | null;
    meta?: JsonObject | null;
  }): Promise<QuotaLedgerRecord>;
  listLedger(userId: string, options?: { limit?: number }): Promise<QuotaLedgerRecord[]>;
  setPlan(input: QuotaAccountContext & { plan: PlanId }): Promise<QuotaAccountRecord>;
}

export interface ShareRecord {
  token: string;
  userId: string | null;
  title: string;
  snapshot: ShareSnapshot;
  revokedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface CreateShareRecordInput {
  token: string;
  userId?: string | null;
  title: string;
  snapshot: ShareSnapshot;
  expiresAt?: Date | null;
}

export interface ShareRepository {
  create(input: CreateShareRecordInput): Promise<ShareRecord>;
  findByToken(token: string): Promise<ShareRecord | null>;
  /** 幂等撤销：已撤销时保留原 revokedAt。 */
  revoke(token: string, revokedAt?: Date): Promise<ShareRecord | null>;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  plan: PlanId;
  provider: string;
  originalTransactionId: string;
  expiresAt: Date | null;
  status: SubscriptionStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSubscriptionInput {
  userId: string;
  plan: PlanId;
  provider: string;
  originalTransactionId: string;
  expiresAt?: Date | null;
  status?: SubscriptionStatus;
}

export interface SubscriptionRepository {
  /** 按 (provider, original_transaction_id) 幂等写入 / 更新。 */
  upsert(input: CreateSubscriptionInput): Promise<SubscriptionRecord>;
  findByTransaction(provider: string, originalTransactionId: string): Promise<SubscriptionRecord | null>;
  listByUser(userId: string): Promise<SubscriptionRecord[]>;
  updateStatus(
    provider: string,
    originalTransactionId: string,
    status: SubscriptionStatus,
    options?: { expiresAt?: Date | null; plan?: PlanId },
  ): Promise<SubscriptionRecord | null>;
}

/** 服务端数据层依赖集合，便于 buildApp 注入 Postgres 实现或测试替身。 */
export interface Repositories {
  users: UserRepository;
  sessions: SessionRepository;
  messages: MessageRepository;
  artifacts: ArtifactRepository;
  attachments: AttachmentRepository;
  documentChunks: DocumentChunkRepository;
  quota: QuotaRepository;
  shares: ShareRepository;
  subscriptions: SubscriptionRepository;
}
