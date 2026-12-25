import { randomUUID } from 'node:crypto';
import type { Source, TaskStep, Usage } from '@yai/shared';
import type {
  ArtifactRecord,
  AttachmentRecord,
  AuthCodeRecord,
  AuthSessionRecord,
  DocumentChunkRecord,
  DocumentChunkSearchResult,
  GuestSessionRecord,
  JsonObject,
  MessageRecord,
  PersonaRecord,
  PersonalizationSettingsRecord,
  QuickCommandRecord,
  QuotaAccountRecord,
  QuotaLedgerRecord,
  Repositories,
  SessionRecord,
  ShareRecord,
  SubscriptionRecord,
  UserRecord,
} from '../../src/db/repositories';

/** 比较两条记录是否严格排在游标之后（时间倒序 + id 倒序）。 */
function isBeforeCursor(
  createdAt: Date,
  id: string,
  cursor: { createdAt: Date; id: string },
): boolean {
  const timeDiff = createdAt.getTime() - cursor.createdAt.getTime();
  if (timeDiff !== 0) return timeDiff < 0;
  return id < cursor.id;
}

function isBeforeSessionCursor(
  session: { updatedAt: Date; createdAt: Date; id: string },
  cursor: { updatedAt: Date; createdAt: Date; id: string },
): boolean {
  const updatedDiff = session.updatedAt.getTime() - cursor.updatedAt.getTime();
  if (updatedDiff !== 0) return updatedDiff < 0;
  const createdDiff = session.createdAt.getTime() - cursor.createdAt.getTime();
  if (createdDiff !== 0) return createdDiff < 0;
  return session.id < cursor.id;
}

function compareTextAsc(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 仅用于单元测试的内存仓储替身；生产路径始终使用 Postgres 实现。 */
export function createInMemoryRepositories(): Repositories {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const messages = new Map<string, MessageRecord>();
  const artifacts = new Map<string, ArtifactRecord>();
  const attachments = new Map<string, AttachmentRecord>();
  const chunks = new Map<string, DocumentChunkRecord>();
  const accounts = new Map<string, QuotaAccountRecord>();
  const ledger: QuotaLedgerRecord[] = [];
  const shares = new Map<string, ShareRecord>();
  const subscriptions = new Map<string, SubscriptionRecord>();
  const authCodes = new Map<string, AuthCodeRecord>();
  const authSessions = new Map<string, AuthSessionRecord>();
  const guestSessions = new Map<string, GuestSessionRecord>();
  const personas = new Map<string, PersonaRecord>();
  const settings = new Map<string, PersonalizationSettingsRecord>();
  const quickCommands = new Map<string, QuickCommandRecord>();

  // 单调递增时间，避免同一毫秒内连续写入时排序不稳定（接近 Postgres 的行级时间精度）。
  let lastTimestamp = 0;
  const now = () => {
    const current = Date.now();
    lastTimestamp = current > lastTimestamp ? current : lastTimestamp + 1;
    return new Date(lastTimestamp);
  };

  const ensureUser = (id: string): UserRecord => {
    const existing = users.get(id);
    if (existing) return existing;
    const timestamp = now();
    const created: UserRecord = {
      id,
      phone: null,
      email: null,
      plan: 'free',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    users.set(id, created);
    return created;
  };

  const appendLedger: Repositories['quota']['appendLedger'] = async (input) => {
    ensureUser(input.userId);
    const record: QuotaLedgerRecord = {
      id: randomUUID(),
      userId: input.userId,
      periodStart: input.periodStart,
      delta: input.delta,
      reason: input.reason,
      refId: input.refId ?? null,
      meta: input.meta ?? null,
      createdAt: now(),
    };
    ledger.push(record);
    return record;
  };

  const quota: Repositories['quota'] = {
    async getOrCreateAccount(input) {
      ensureUser(input.userId);
      const existing = accounts.get(input.userId);
      const samePeriod = existing?.periodStart.getTime() === input.periodStart.getTime();
      const account: QuotaAccountRecord = existing
        ? {
            ...existing,
            used: samePeriod ? existing.used : 0,
            total: samePeriod ? existing.total : existing.plan === 'pro' ? input.proTotal : input.freeTotal,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
          }
        : {
            userId: input.userId,
            plan: 'free',
            total: input.freeTotal,
            used: 0,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
          };
      accounts.set(input.userId, account);
      return { ...account };
    },
    async applyCharge(input) {
      const account = await quota.getOrCreateAccount(input);
      const remaining = Math.max(0, account.total - account.used);
      const charged = Math.min(Math.max(0, Math.round(input.points)), remaining);
      account.used += charged;
      accounts.set(input.userId, account);
      const entry = await appendLedger({
        userId: input.userId,
        periodStart: account.periodStart,
        delta: charged,
        reason: input.reason,
        refId: input.refId ?? null,
        meta: input.meta ?? null,
      });
      return { charged, account: { ...account }, ledger: entry };
    },
    async appendLedger(input) {
      return appendLedger(input);
    },
    async listLedger(userId, options = {}) {
      return ledger
        .filter(
          (entry) =>
            entry.userId === userId &&
            (!options.before || isBeforeCursor(entry.createdAt, entry.id, options.before)),
        )
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() || compareTextAsc(b.id, a.id),
        )
        .slice(0, options.limit ?? 50);
    },
    async setPlan(input) {
      const account = await quota.getOrCreateAccount(input);
      account.plan = input.plan;
      account.total = input.plan === 'pro' ? input.proTotal : input.freeTotal;
      accounts.set(input.userId, account);
      const user = ensureUser(input.userId);
      user.plan = input.plan;
      await appendLedger({
        userId: input.userId,
        periodStart: account.periodStart,
        delta: 0,
        reason: 'adjust',
        meta: { plan: input.plan, total: account.total },
      });
      return { ...account };
    },
  };

  return {
    users: {
      async ensure(id) {
        return { ...ensureUser(id) };
      },
      async findById(id) {
        const found = users.get(id);
        return found ? { ...found } : null;
      },
      async findByPhone(phone) {
        for (const user of users.values()) {
          if (user.phone === phone) return { ...user };
        }
        return null;
      },
      async findByEmail(email) {
        for (const user of users.values()) {
          if (user.email === email) return { ...user };
        }
        return null;
      },
      async getOrCreateByIdentity(input) {
        for (const user of users.values()) {
          if (input.channel === 'phone' ? user.phone === input.target : user.email === input.target) {
            return { ...user };
          }
        }
        const timestamp = now();
        const created: UserRecord = {
          id: input.id,
          phone: input.channel === 'phone' ? input.target : null,
          email: input.channel === 'email' ? input.target : null,
          plan: 'free',
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        users.set(created.id, created);
        return { ...created };
      },
      async setPlan(id, plan) {
        const found = users.get(id);
        if (!found) return null;
        found.plan = plan;
        found.updatedAt = now();
        return { ...found };
      },
    },
    sessions: {
      async findById(id) {
        const found = sessions.get(id);
        return found ? { ...found } : null;
      },
      async listByUser(userId, options = {}) {
        return [...sessions.values()]
          .filter(
            (session) =>
              session.userId === userId &&
              (!options.agentId || session.agentId === options.agentId) &&
              (!options.before || isBeforeSessionCursor(session, options.before)),
          )
          .sort(
            (a, b) =>
              b.updatedAt.getTime() - a.updatedAt.getTime() ||
              b.createdAt.getTime() - a.createdAt.getTime() ||
              compareTextAsc(b.id, a.id),
          )
          .slice(0, options.limit ?? Infinity)
          .map((session) => ({ ...session }));
      },
      async getOrCreate(input) {
        const id = input.id ?? randomUUID();
        const existing = sessions.get(id);
        if (existing) return { ...existing };
        ensureUser(input.userId);
        const timestamp = now();
        const record: SessionRecord = {
          id,
          userId: input.userId,
          agentId: input.agentId,
          title: input.title ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        sessions.set(id, record);
        return { ...record };
      },
      async touch(id, patch = {}) {
        const found = sessions.get(id);
        if (!found) return null;
        if (patch.title !== undefined) found.title = patch.title;
        found.updatedAt = patch.updatedAt ?? now();
        return { ...found };
      },
      async delete(id) {
        return sessions.delete(id);
      },
    },
    messages: {
      async create(input) {
        const id = input.id ?? randomUUID();
        const record: MessageRecord = {
          id,
          sessionId: input.sessionId,
          role: input.role,
          content: input.content,
          modelSource: input.modelSource ?? null,
          modelLabel: input.modelLabel ?? null,
          steps: (input.steps ?? null) as TaskStep[] | null,
          sources: (input.sources ?? null) as Source[] | null,
          artifactId: input.artifactId ?? null,
          usage: (input.usage ?? null) as Usage | null,
          finishReason: input.finishReason ?? null,
          meta: input.meta ?? {},
          createdAt: now(),
        };
        messages.set(id, record);
        return { ...record };
      },
      async findById(id) {
        const found = messages.get(id);
        return found ? { ...found } : null;
      },
      async listBySession(sessionId, options = {}) {
        const list = [...messages.values()]
          .filter(
            (message) =>
              message.sessionId === sessionId &&
              (!options.before || isBeforeCursor(message.createdAt, message.id, options.before)),
          )
          .sort(
            (a, b) =>
              a.createdAt.getTime() - b.createdAt.getTime() || compareTextAsc(a.id, b.id),
          );
        const limited = options.limit !== undefined ? list.slice(-options.limit) : list;
        return limited.map((message) => ({ ...message }));
      },
      async deleteBySession(sessionId) {
        let count = 0;
        for (const [id, message] of messages) {
          if (message.sessionId === sessionId) {
            messages.delete(id);
            count += 1;
          }
        }
        return count;
      },
    },
    artifacts: {
      async create(input) {
        const id = input.id ?? randomUUID();
        if (!sessions.has(input.sessionId)) throw new Error('session not found');
        const record: ArtifactRecord = {
          id,
          sessionId: input.sessionId,
          messageId: input.messageId ?? null,
          title: input.title,
          format: input.format,
          fileKey: input.fileKey ?? null,
          meta: (input.meta ?? null) as JsonObject | null,
          content: input.content ?? null,
          createdAt: now(),
        };
        artifacts.set(id, record);
        return { ...record };
      },
      async findById(id) {
        const found = artifacts.get(id);
        return found ? { ...found } : null;
      },
      async listBySession(sessionId) {
        return [...artifacts.values()].filter((artifact) => artifact.sessionId === sessionId).map((item) => ({ ...item }));
      },
      async delete(id) {
        return artifacts.delete(id);
      },
    },
    attachments: {
      async create(input) {
        ensureUser(input.userId);
        const id = input.id ?? randomUUID();
        const timestamp = now();
        const record: AttachmentRecord = {
          id,
          userId: input.userId,
          sessionId: input.sessionId ?? null,
          name: input.name,
          mime: input.mime,
          sizeBytes: input.sizeBytes,
          status: input.status ?? 'indexing',
          storageKey: input.storageKey,
          pageCount: input.pageCount ?? null,
          chunkCount: input.chunkCount ?? null,
          error: input.error ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        attachments.set(id, record);
        return { ...record };
      },
      async findById(id) {
        const found = attachments.get(id);
        return found ? { ...found } : null;
      },
      async listByUser(userId, options = {}) {
        return [...attachments.values()]
          .filter((item) => item.userId === userId && (!options.sessionId || item.sessionId === options.sessionId))
          .slice(0, options.limit ?? Infinity)
          .map((item) => ({ ...item }));
      },
      async updateStatus(id, status) {
        const found = attachments.get(id);
        if (!found) return null;
        found.status = status;
        found.updatedAt = now();
        return { ...found };
      },
      async updateIndexing(id, patch) {
        const found = attachments.get(id);
        if (!found) return null;
        found.status = patch.status;
        if (patch.pageCount !== undefined) found.pageCount = patch.pageCount;
        if (patch.chunkCount !== undefined) found.chunkCount = patch.chunkCount;
        if (patch.error !== undefined) found.error = patch.error;
        found.updatedAt = now();
        return { ...found };
      },
      async delete(id) {
        return attachments.delete(id);
      },
    },
    documentChunks: {
      async createMany(inputs) {
        const created: DocumentChunkRecord[] = [];
        for (const input of inputs) {
          const id = input.id ?? randomUUID();
          const record: DocumentChunkRecord = {
            id,
            attachmentId: input.attachmentId,
            page: input.page ?? null,
            paragraph: input.paragraph ?? null,
            ordinal: input.ordinal ?? null,
            content: input.content,
            embedding: input.embedding ?? null,
            createdAt: now(),
          };
          chunks.set(id, record);
          created.push({ ...record });
        }
        return created;
      },
      async listByAttachment(attachmentId, options = {}) {
        return [...chunks.values()]
          .filter((chunk) => chunk.attachmentId === attachmentId)
          .sort(
            (a, b) =>
              (a.page ?? 0) - (b.page ?? 0) ||
              (a.paragraph ?? 0) - (b.paragraph ?? 0) ||
              (a.ordinal ?? Number.MAX_SAFE_INTEGER) - (b.ordinal ?? Number.MAX_SAFE_INTEGER) ||
              a.createdAt.getTime() - b.createdAt.getTime(),
          )
          .slice(0, options.limit ?? Infinity)
          .map((chunk) => ({ ...chunk }));
      },
      async deleteByAttachment(attachmentId) {
        let count = 0;
        for (const [id, chunk] of chunks) {
          if (chunk.attachmentId === attachmentId) {
            chunks.delete(id);
            count += 1;
          }
        }
        return count;
      },
      async searchByEmbedding(input) {
        const cosine = (a: number[], b: number[]): number => {
          const dot = a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
          const normA = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0));
          const normB = Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
          return normA && normB ? 1 - dot / (normA * normB) : 1;
        };
        const results: DocumentChunkSearchResult[] = [...chunks.values()]
          .filter((chunk) => input.attachmentIds.includes(chunk.attachmentId) && chunk.embedding)
          .map((chunk) => ({
            chunk: { ...chunk },
            distance: cosine(chunk.embedding ?? [], input.embedding),
          }))
          .sort((a, b) => a.distance - b.distance)
          .slice(0, input.limit ?? 5);
        return results;
      },
    },
    quota,
    shares: {
      async create(input) {
        if (input.userId) ensureUser(input.userId);
        const record: ShareRecord = {
          token: input.token,
          userId: input.userId ?? null,
          title: input.title,
          snapshot: input.snapshot,
          revokedAt: null,
          expiresAt: input.expiresAt ?? null,
          createdAt: new Date(input.snapshot.createdAt),
        };
        shares.set(input.token, record);
        return { ...record };
      },
      async findByToken(token) {
        const found = shares.get(token);
        return found ? { ...found } : null;
      },
      async listByUser(userId, options = {}) {
        return [...shares.values()]
          .filter((item) => item.userId === userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, options.limit ?? 100)
          .map((item) => ({ ...item }));
      },
      async revoke(token, revokedAt) {
        const found = shares.get(token);
        if (!found) return null;
        if (!found.revokedAt) found.revokedAt = revokedAt ?? now();
        return { ...found };
      },
    },
    subscriptions: {
      async upsert(input) {
        ensureUser(input.userId);
        const key = `${input.provider}:${input.originalTransactionId}`;
        const existing = subscriptions.get(key);
        const timestamp = now();
        const record: SubscriptionRecord = {
          id: existing?.id ?? randomUUID(),
          userId: input.userId,
          plan: input.plan,
          provider: input.provider,
          originalTransactionId: input.originalTransactionId,
          expiresAt: input.expiresAt ?? null,
          status: input.status ?? 'active',
          createdAt: existing?.createdAt ?? timestamp,
          updatedAt: timestamp,
        };
        subscriptions.set(key, record);
        return { ...record };
      },
      async findByTransaction(provider, originalTransactionId) {
        const found = subscriptions.get(`${provider}:${originalTransactionId}`);
        return found ? { ...found } : null;
      },
      async listByUser(userId) {
        return [...subscriptions.values()].filter((item) => item.userId === userId).map((item) => ({ ...item }));
      },
      async updateStatus(provider, originalTransactionId, status, options = {}) {
        const found = subscriptions.get(`${provider}:${originalTransactionId}`);
        if (!found) return null;
        found.status = status;
        if (Object.prototype.hasOwnProperty.call(options, 'expiresAt')) found.expiresAt = options.expiresAt ?? null;
        if (options.plan) found.plan = options.plan;
        found.updatedAt = now();
        return { ...found };
      },
    },
    auth: {
      async createCode(input) {
        const timestamp = now();
        for (const code of authCodes.values()) {
          if (code.channel === input.channel && code.target === input.target && !code.consumedAt) {
            code.consumedAt = timestamp;
          }
        }
        const record: AuthCodeRecord = {
          id: randomUUID(),
          channel: input.channel,
          target: input.target,
          codeHash: input.codeHash,
          expiresAt: new Date(input.expiresAt),
          consumedAt: null,
          attempts: 0,
          createdAt: timestamp,
        };
        authCodes.set(record.id, record);
        return { ...record };
      },
      async findActiveCode(input) {
        const found = [...authCodes.values()]
          .filter(
            (code) =>
              code.channel === input.channel &&
              code.target === input.target &&
              !code.consumedAt &&
              code.expiresAt.getTime() > input.now.getTime(),
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return found ? { ...found } : null;
      },
      async incrementCodeAttempts(id) {
        const found = authCodes.get(id);
        if (!found) return null;
        found.attempts += 1;
        return { ...found };
      },
      async consumeCode(id, consumedAt) {
        const found = authCodes.get(id);
        if (!found || found.consumedAt) return false;
        found.consumedAt = consumedAt;
        return true;
      },
      async createSession(input) {
        const timestamp = now();
        const record: AuthSessionRecord = {
          id: randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          refreshTokenHash: input.refreshTokenHash,
          expiresAt: new Date(input.expiresAt),
          refreshExpiresAt: new Date(input.refreshExpiresAt),
          revokedAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        authSessions.set(record.id, record);
        return { ...record };
      },
      async findByTokenHash(tokenHash) {
        for (const session of authSessions.values()) {
          if (session.tokenHash === tokenHash) return { ...session };
        }
        return null;
      },
      async findByRefreshTokenHash(refreshTokenHash) {
        for (const session of authSessions.values()) {
          if (session.refreshTokenHash === refreshTokenHash) return { ...session };
        }
        return null;
      },
      async rotateSession(id, input, updatedAt) {
        const found = authSessions.get(id);
        if (!found || found.revokedAt) return null;
        found.tokenHash = input.tokenHash;
        found.refreshTokenHash = input.refreshTokenHash;
        found.expiresAt = new Date(input.expiresAt);
        found.refreshExpiresAt = new Date(input.refreshExpiresAt);
        found.updatedAt = updatedAt;
        return { ...found };
      },
      async revokeSession(id, revokedAt) {
        const found = authSessions.get(id);
        if (!found) return false;
        if (!found.revokedAt) found.revokedAt = revokedAt;
        found.updatedAt = now();
        return true;
      },
    },
    guest: {
      async create(input) {
        const timestamp = now();
        const record: GuestSessionRecord = {
          id: randomUUID(),
          tokenHash: input.tokenHash,
          remainingChats: input.remainingChats ?? 1,
          expiresAt: new Date(input.expiresAt),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        guestSessions.set(record.id, record);
        return { ...record };
      },
      async findByTokenHash(tokenHash) {
        for (const session of guestSessions.values()) {
          if (session.tokenHash === tokenHash) return { ...session };
        }
        return null;
      },
      async consumeChat(id, nowDate) {
        const found = guestSessions.get(id);
        if (!found || found.remainingChats <= 0 || found.expiresAt.getTime() <= nowDate.getTime()) return null;
        found.remainingChats -= 1;
        found.updatedAt = now();
        return { ...found };
      },
    },
    personalization: {
      async getOrCreatePersona(userId) {
        ensureUser(userId);
        const existing = personas.get(userId);
        if (existing) return { ...existing };
        const timestamp = now();
        const created: PersonaRecord = {
          userId,
          role: '',
          style: 'default',
          instructions: '',
          version: 1,
          updatedAt: timestamp,
        };
        personas.set(userId, created);
        return { ...created };
      },
      async updatePersona(userId, input) {
        ensureUser(userId);
        let existing = personas.get(userId);
        if (!existing) {
          const timestamp = now();
          existing = {
            userId,
            role: '',
            style: 'default',
            instructions: '',
            version: 1,
            updatedAt: timestamp,
          };
          personas.set(userId, existing);
        }
        if (input.baseVersion !== undefined && input.baseVersion !== existing.version) {
          return { status: 'conflict', current: { ...existing } };
        }
        const timestamp = now();
        const next: PersonaRecord = {
          userId,
          role: input.role,
          style: input.style,
          instructions: input.instructions,
          version: existing.version + 1,
          updatedAt: timestamp,
        };
        personas.set(userId, next);
        return { status: 'ok', persona: { ...next } };
      },
      async getOrCreateSettings(userId) {
        ensureUser(userId);
        const existing = settings.get(userId);
        if (existing) return { ...existing };
        const timestamp = now();
        const created: PersonalizationSettingsRecord = {
          userId,
          templatesSeeded: false,
          memoryEnabled: true,
          version: 1,
          updatedAt: timestamp,
        };
        settings.set(userId, created);
        return { ...created };
      },
      async listQuickCommands(userId, presets, limit) {
        ensureUser(userId);
        let current = settings.get(userId);
        if (!current) {
          const timestamp = now();
          current = {
            userId,
            templatesSeeded: false,
            memoryEnabled: true,
            version: 1,
            updatedAt: timestamp,
          };
          settings.set(userId, current);
        }
        if (!current.templatesSeeded) {
          const activeCount = [...quickCommands.values()].filter(
            (item) => item.userId === userId && !item.deletedAt,
          ).length;
          const toSeed = presets.slice(0, Math.max(0, limit - activeCount));
          toSeed.forEach((preset, index) => {
            const id = randomUUID();
            const timestamp = now();
            quickCommands.set(id, {
              id,
              userId,
              title: preset.title,
              content: preset.content,
              scope: preset.scope,
              source: 'preset',
              sortOrder: index + 1,
              version: 1,
              createdAt: timestamp,
              updatedAt: timestamp,
              deletedAt: null,
            });
          });
          current.templatesSeeded = true;
          current.version += 1;
          current.updatedAt = now();
        }
        return [...quickCommands.values()]
          .filter((item) => item.userId === userId && !item.deletedAt)
          .sort(
            (a, b) =>
              a.sortOrder - b.sortOrder ||
              a.createdAt.getTime() - b.createdAt.getTime() ||
              compareTextAsc(a.id, b.id),
          )
          .map((item) => ({ ...item }));
      },
      async createQuickCommand(userId, input, limit) {
        ensureUser(userId);
        let current = settings.get(userId);
        if (!current) {
          const timestamp = now();
          current = {
            userId,
            templatesSeeded: false,
            memoryEnabled: true,
            version: 1,
            updatedAt: timestamp,
          };
          settings.set(userId, current);
        }
        const active = [...quickCommands.values()].filter(
          (item) => item.userId === userId && !item.deletedAt,
        );
        if (active.length >= limit) return { status: 'limit', limit };
        const maxOrder = [...quickCommands.values()]
          .filter((item) => item.userId === userId)
          .reduce((max, item) => Math.max(max, item.sortOrder), 0);
        const id = randomUUID();
        const timestamp = now();
        const record: QuickCommandRecord = {
          id,
          userId,
          title: input.title,
          content: input.content,
          scope: input.scope,
          source: 'user',
          sortOrder: maxOrder + 1,
          version: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null,
        };
        quickCommands.set(id, record);
        return { status: 'ok', item: { ...record } };
      },
      async updateQuickCommand(userId, id, input) {
        const found = quickCommands.get(id);
        if (!found || found.userId !== userId || found.deletedAt) return { status: 'not_found' };
        if (input.baseVersion !== undefined && input.baseVersion !== found.version) {
          return { status: 'conflict', current: { ...found } };
        }
        if (input.title !== undefined) found.title = input.title;
        if (input.content !== undefined) found.content = input.content;
        if (input.scope !== undefined) found.scope = input.scope;
        found.version += 1;
        found.updatedAt = now();
        return { status: 'ok', item: { ...found } };
      },
      async deleteQuickCommand(userId, id) {
        const found = quickCommands.get(id);
        if (!found || found.userId !== userId || found.deletedAt) return { status: 'not_found' };
        found.deletedAt = now();
        found.version += 1;
        found.updatedAt = now();
        return { status: 'ok' };
      },
    },
  };
}
