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

interface QuotaAccount {
  userId: string;
  plan: PlanId;
  total: number;
  used: number;
  periodStart: Date;
  periodEnd: Date;
}

export interface QuotaServiceOptions {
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
 * 额度服务（脚手架为内存实现；Phase 2 替换为 Postgres 账本）。
 * 规则：任务前预估 → 不足则阻断/确认；完成后实扣；失败不扣；停止按已产生内容扣；不静默超额。
 */
export class QuotaService {
  private readonly accounts = new Map<string, QuotaAccount>();
  private readonly options: QuotaServiceOptions;

  constructor(options: QuotaServiceOptions = {}) {
    this.options = options;
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private totalFor(plan: PlanId): number {
    if (plan === 'free') return this.options.freeMonthly ?? QUOTA_PLANS.free.monthlyPoints;
    return this.options.proMonthly ?? QUOTA_PLANS.pro.monthlyPoints;
  }

  private getOrCreate(userId: string): QuotaAccount {
    const existing = this.accounts.get(userId);
    const period = monthPeriod(this.now());
    if (existing && existing.periodStart.getTime() === period.start.getTime()) {
      return existing;
    }
    const plan: PlanId = existing?.plan ?? 'free';
    const account: QuotaAccount = {
      userId,
      plan,
      total: this.totalFor(plan),
      used: 0,
      periodStart: period.start,
      periodEnd: period.end,
    };
    this.accounts.set(userId, account);
    return account;
  }

  getSummary(userId: string): QuotaSummary {
    const account = this.getOrCreate(userId);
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

  /** 发送前校验：余额不足阻断；余额低于预估上限要求显式确认。 */
  assertCanSpend(userId: string, modelId: BuiltinModelId, confirmEstimate: boolean): void {
    const account = this.getOrCreate(userId);
    const remaining = Math.max(0, account.total - account.used);
    const estimate = getBuiltinModel(modelId).estimate;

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
  charge(userId: string, points: number): { charged: number; summary: QuotaSummary } {
    const account = this.getOrCreate(userId);
    const remaining = Math.max(0, account.total - account.used);
    const actual = Math.max(0, Math.min(points, remaining));
    account.used += actual;
    return { charged: actual, summary: this.getSummary(userId) };
  }

  setPlan(userId: string, plan: PlanId): QuotaSummary {
    const account = this.getOrCreate(userId);
    account.plan = plan;
    account.total = this.totalFor(plan);
    return this.getSummary(userId);
  }
}
