import {
  ERROR_CODES,
  QUOTA_PLANS,
  getBuiltinModel,
  quotaState,
  type BuiltinModelId,
  type PlanId,
  type QuotaSummary,
} from '@yai/shared';
import { AppError } from '../../lib/errors';
import { decodeCursor, encodeCursor, type CursorSpec } from '../../lib/pagination';
import type {
  QuotaAccountRecord,
  QuotaLedgerRecord,
  QuotaRepository,
} from '../../db/repositories';

const LEDGER_CURSOR_SPEC: CursorSpec = {
  keys: ['createdAt', 'id'],
  dateKeys: ['createdAt'],
  uuidKeys: ['id'],
};

export interface QuotaServiceOptions {
  repository: QuotaRepository;
  freeMonthly?: number;
  proMonthly?: number;
  now?: () => Date;
}

function monthPeriod(now: Date): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

/**
 * 额度服务（Postgres 仓储 + 账本）。
 * 规则：任务前预估 → 不足则阻断/确认；完成后实扣；失败不扣；停止按已产生内容扣；不静默超额。
 */
export class QuotaService {
  private readonly repository: QuotaRepository;
  private readonly options: Omit<QuotaServiceOptions, 'repository'>;

  constructor(options: QuotaServiceOptions) {
    this.repository = options.repository;
    this.options = options;
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private accountContext(userId: string): {
    userId: string;
    periodStart: Date;
    periodEnd: Date;
    freeTotal: number;
    proTotal: number;
  } {
    const period = monthPeriod(this.now());
    return {
      userId,
      periodStart: period.start,
      periodEnd: period.end,
      freeTotal: this.options.freeMonthly ?? QUOTA_PLANS.free.monthlyPoints,
      proTotal: this.options.proMonthly ?? QUOTA_PLANS.pro.monthlyPoints,
    };
  }

  private toSummary(account: QuotaAccountRecord): QuotaSummary {
    const remaining = Math.max(0, account.total - account.used);
    return {
      userId: account.userId,
      plan: account.plan,
      total: account.total,
      used: account.used,
      remaining,
      state: quotaState(remaining, account.total),
      periodStart: account.periodStart.toISOString(),
      periodEnd: account.periodEnd.toISOString(),
    };
  }

  async getSummary(userId: string): Promise<QuotaSummary> {
    const account = await this.repository.getOrCreateAccount(this.accountContext(userId));
    return this.toSummary(account);
  }

  /** 发送前校验：余额不足阻断；余额低于预估上限要求显式确认；预估本身写入账本审计。 */
  async assertCanSpend(
    userId: string,
    modelId: BuiltinModelId,
    confirmEstimate: boolean,
    options: { refId?: string } = {},
  ): Promise<void> {
    const account = await this.repository.getOrCreateAccount(this.accountContext(userId));
    const remaining = Math.max(0, account.total - account.used);
    const estimate = getBuiltinModel(modelId).estimate;

    await this.repository.appendLedger({
      userId,
      periodStart: account.periodStart,
      delta: 0,
      reason: 'estimate',
      refId: options.refId ?? null,
      meta: { modelId, estimate, plan: account.plan, remaining, confirmEstimate },
    });

    if (remaining < estimate.min) {
      throw new AppError(ERROR_CODES.QUOTA_EXHAUSTED, '内置额度不足，请切换自有模型或升级 Pro', {
        statusCode: 402,
        actions: ['use_own_model', 'upgrade_pro'],
        details: { plan: account.plan, remaining, estimate },
      });
    }

    if (remaining < estimate.max && !confirmEstimate) {
      throw new AppError(
        ERROR_CODES.QUOTA_CONFIRM_REQUIRED,
        `本次任务预计消耗 ${estimate.min}–${estimate.max} 额度，当前剩余 ${remaining}，请确认后继续`,
        {
          statusCode: 402,
          actions: ['confirm_estimate', 'use_own_model', 'upgrade_pro'],
          details: { plan: account.plan, remaining, estimate },
        },
      );
    }
  }

  /** 完成后实扣，封顶为当前剩余额度，保证不出现负数；返回实扣点数与最新额度。 */
  async charge(
    userId: string,
    points: number,
    options: { refId?: string; reason?: 'charge' | 'stop' } = {},
  ): Promise<{ charged: number; summary: QuotaSummary }> {
    const result = await this.repository.applyCharge({
      ...this.accountContext(userId),
      points,
      reason: options.reason ?? 'charge',
      refId: options.refId ?? null,
    });
    return { charged: result.charged, summary: this.toSummary(result.account) };
  }

  /** 失败不扣额度，但记录 0 扣流水便于审计。 */
  async recordFailure(
    userId: string,
    options: { refId?: string; meta?: Record<string, unknown> } = {},
  ): Promise<void> {
    const account = await this.repository.getOrCreateAccount(this.accountContext(userId));
    await this.repository.appendLedger({
      userId,
      periodStart: account.periodStart,
      delta: 0,
      reason: 'failure',
      refId: options.refId ?? null,
      meta: options.meta ?? null,
    });
  }

  /** 额度流水分页：按时间倒序，返回 nextCursor 供继续拉取更早流水。 */
  async listLedgerPage(
    userId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<{ entries: QuotaLedgerRecord[]; nextCursor: string | null }> {
    const decoded = decodeCursor(options.cursor, LEDGER_CURSOR_SPEC);
    const before = decoded
      ? { createdAt: new Date(decoded.createdAt!), id: decoded.id! }
      : undefined;
    const limit = options.limit ?? 50;
    const records = await this.repository.listLedger(userId, {
      limit: limit + 1,
      ...(before ? { before } : {}),
    });
    if (records.length > limit) {
      const entries = records.slice(0, limit);
      const last = entries[entries.length - 1]!;
      return {
        entries,
        nextCursor: encodeCursor({
          createdAt: last.createdAt.toISOString(),
          id: last.id,
        }),
      };
    }
    return { entries: records, nextCursor: null };
  }

  /** 兼容既有调用：只返回当前页流水数组。 */
  async listLedger(
    userId: string,
    options?: { limit?: number; cursor?: string },
  ): Promise<QuotaLedgerRecord[]> {
    return (await this.listLedgerPage(userId, options)).entries;
  }

  async setPlan(userId: string, plan: PlanId): Promise<QuotaSummary> {
    const account = await this.repository.setPlan({ ...this.accountContext(userId), plan });
    return this.toSummary(account);
  }
}
