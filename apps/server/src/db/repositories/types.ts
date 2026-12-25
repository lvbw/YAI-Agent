import type {
  AgentId,
  AuthChannel,
  MessageMeta,
  PersonaStyle,
  PlanId,
  QuickCommandScope,
  QuickCommandSource,
  ShareSnapshot,
  Source,
  TaskStep,
  Usage,
} from '@yai/shared';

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
  /** 按 id 幂等创建用户（运维/测试初始化用）。 */
  ensure(id: string): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  findByPhone(phone: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  /** 按手机号 / 邮箱幂等获取或创建用户；唯一冲突时返回已有用户。 */
  getOrCreateByIdentity(input: { id: string; channel: AuthChannel; target: string }): Promise<UserRecord>;
  setPlan(id: string, plan: PlanId): Promise<UserRecord | null>;
}

export interface AuthCodeRecord {
  id: string;
  channel: AuthChannel;
  target: string;
  codeHash: string;
  expiresAt: Date;
  consumedAt: Date | null;
  attempts: number;
  createdAt: Date;
}

export interface CreateAuthCodeInput {
  channel: AuthChannel;
  target: string;
  codeHash: string;
  expiresAt: Date;
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  refreshTokenHash: string;
  expiresAt: Date;
  refreshExpiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAuthSessionInput {
  userId: string;
  tokenHash: string;
  refreshTokenHash: string;
  expiresAt: Date;
  refreshExpiresAt: Date;
}

export interface RotateAuthSessionInput {
  tokenHash: string;
  refreshTokenHash: string;
  expiresAt: Date;
  refreshExpiresAt: Date;
}

export interface AuthRepository {
  /** 写入新验证码；同一身份旧的未消费验证码会被作废，仅保留最新一条生效。 */
  createCode(input: CreateAuthCodeInput): Promise<AuthCodeRecord>;
  /** 读取最近一条未消费且未过期的验证码。 */
  findActiveCode(input: { channel: AuthChannel; target: string; now: Date }): Promise<AuthCodeRecord | null>;
  /** 原子增加验证尝试次数并返回最新记录。 */
  incrementCodeAttempts(id: string): Promise<AuthCodeRecord | null>;
  /** 原子消费验证码；仅当尚未消费时返回 true。 */
  consumeCode(id: string, consumedAt: Date): Promise<boolean>;
  createSession(input: CreateAuthSessionInput): Promise<AuthSessionRecord>;
  findByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null>;
  findByRefreshTokenHash(refreshTokenHash: string): Promise<AuthSessionRecord | null>;
  /** 轮换令牌摘要与过期时间；会话已撤销时返回 null。 */
  rotateSession(id: string, input: RotateAuthSessionInput, updatedAt: Date): Promise<AuthSessionRecord | null>;
  revokeSession(id: string, revokedAt: Date): Promise<boolean>;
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

export interface SessionPageCursor {
  updatedAt: Date;
  createdAt: Date;
  id: string;
}

export interface CreatedAtPageCursor {
  createdAt: Date;
  id: string;
}

export interface SessionRepository {
  findById(id: string): Promise<SessionRecord | null>;
  listByUser(
    userId: string,
    options?: { agentId?: AgentId; limit?: number; before?: SessionPageCursor },
  ): Promise<SessionRecord[]>;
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
  /** v1.1 消息元数据快照；旧消息为 {}。 */
  meta: MessageMeta;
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
  meta?: MessageMeta | null;
}

export interface MessageRepository {
  create(input: CreateMessageInput): Promise<MessageRecord>;
  findById(id: string): Promise<MessageRecord | null>;
  /** 按时间正序返回；提供 limit 时返回最近 limit 条，提供 before 时只返回更早的消息。 */
  listBySession(
    sessionId: string,
    options?: { limit?: number; before?: CreatedAtPageCursor },
  ): Promise<MessageRecord[]>;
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
  /** Markdown 源文；完成后才写入，供预览与 MD / PDF 导出。 */
  content: string | null;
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
  content?: string | null;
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
  pageCount: number | null;
  chunkCount: number | null;
  error: string | null;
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
  pageCount?: number | null;
  chunkCount?: number | null;
  error?: string | null;
}

export interface UpdateAttachmentIndexingInput {
  status: AttachmentStatus;
  pageCount?: number | null;
  chunkCount?: number | null;
  error?: string | null;
}

export interface AttachmentRepository {
  create(input: CreateAttachmentInput): Promise<AttachmentRecord>;
  findById(id: string): Promise<AttachmentRecord | null>;
  listByUser(userId: string, options?: { sessionId?: string; limit?: number }): Promise<AttachmentRecord[]>;
  updateStatus(id: string, status: AttachmentStatus): Promise<AttachmentRecord | null>;
  /** 更新索引状态与解析元数据（页码 / 分块数 / 失败原因）。 */
  updateIndexing(id: string, patch: UpdateAttachmentIndexingInput): Promise<AttachmentRecord | null>;
  delete(id: string): Promise<boolean>;
}

export interface DocumentChunkRecord {
  id: string;
  attachmentId: string;
  page: number | null;
  paragraph: number | null;
  ordinal: number | null;
  content: string;
  embedding: number[] | null;
  createdAt: Date;
}

export interface CreateDocumentChunkInput {
  id?: string;
  attachmentId: string;
  page?: number | null;
  paragraph?: number | null;
  ordinal?: number | null;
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
  listLedger(
    userId: string,
    options?: { limit?: number; before?: CreatedAtPageCursor },
  ): Promise<QuotaLedgerRecord[]>;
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
  listByUser(userId: string, options?: { limit?: number }): Promise<ShareRecord[]>;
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

export interface GuestSessionRecord {
  id: string;
  tokenHash: string;
  remainingChats: number;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateGuestSessionInput {
  tokenHash: string;
  expiresAt: Date;
  remainingChats?: number;
}

export interface GuestRepository {
  create(input: CreateGuestSessionInput): Promise<GuestSessionRecord>;
  findByTokenHash(tokenHash: string): Promise<GuestSessionRecord | null>;
  /** 原子消耗 1 次游客对话；剩余为 0 或已过期时返回 null。 */
  consumeChat(id: string, now: Date): Promise<GuestSessionRecord | null>;
}

// ---------------------------------------------------------------------------
// v1.1 个性化（P0：persona / settings / quick commands）
// ---------------------------------------------------------------------------

export interface PersonaRecord {
  userId: string;
  role: string;
  style: PersonaStyle;
  instructions: string;
  version: number;
  updatedAt: Date;
}

export interface PersonaUpdateInput {
  role: string;
  style: PersonaStyle;
  instructions: string;
  baseVersion?: number;
}

export type PersonaWriteResult =
  | { status: 'ok'; persona: PersonaRecord }
  | { status: 'conflict'; current: PersonaRecord };

export interface PersonalizationSettingsRecord {
  userId: string;
  templatesSeeded: boolean;
  memoryEnabled: boolean;
  version: number;
  updatedAt: Date;
}

export interface QuickCommandRecord {
  id: string;
  userId: string;
  title: string;
  content: string;
  scope: QuickCommandScope;
  source: QuickCommandSource;
  sortOrder: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface QuickCommandPresetInput {
  title: string;
  content: string;
  scope: QuickCommandScope;
  source: 'preset';
}

export interface QuickCommandCreateInput {
  title: string;
  content: string;
  scope: QuickCommandScope;
}

export interface QuickCommandUpdateInput {
  title?: string;
  content?: string;
  scope?: QuickCommandScope;
  baseVersion?: number;
}

export type QuickCommandCreateResult =
  | { status: 'ok'; item: QuickCommandRecord }
  | { status: 'limit'; limit: number };

export type QuickCommandUpdateResult =
  | { status: 'ok'; item: QuickCommandRecord }
  | { status: 'not_found' }
  | { status: 'conflict'; current: QuickCommandRecord };

export type QuickCommandDeleteResult = { status: 'ok' } | { status: 'not_found' };

export interface PersonalizationRepository {
  /** 读取或按需 UPSERT 默认人设行（version=1，空值等价默认）。 */
  getOrCreatePersona(userId: string): Promise<PersonaRecord>;
  /** 事务内锁定人设行并校验 baseVersion；版本冲突返回服务端当前值。 */
  updatePersona(userId: string, input: PersonaUpdateInput): Promise<PersonaWriteResult>;
  getOrCreateSettings(userId: string): Promise<PersonalizationSettingsRecord>;
  /**
   * 列出有效快捷指令；首次调用在事务内播种 4 条预置并置 templates_seeded=true（幂等，删除后不复活）。
   */
  listQuickCommands(
    userId: string,
    presets: readonly QuickCommandPresetInput[],
    limit: number,
  ): Promise<QuickCommandRecord[]>;
  /** 事务内对 settings 行加锁后校验有效条数上限（SELECT ... FOR UPDATE）。 */
  createQuickCommand(
    userId: string,
    input: QuickCommandCreateInput,
    limit: number,
  ): Promise<QuickCommandCreateResult>;
  updateQuickCommand(
    userId: string,
    id: string,
    input: QuickCommandUpdateInput,
  ): Promise<QuickCommandUpdateResult>;
  deleteQuickCommand(userId: string, id: string): Promise<QuickCommandDeleteResult>;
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
  auth: AuthRepository;
  guest: GuestRepository;
  personalization: PersonalizationRepository;
}
