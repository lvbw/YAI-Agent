import {
  PlanIdSchema,
  QUOTA_PLANS,
  getBuiltinModel,
  quotaState,
  type BuiltinModelId,
  type PlanId,
  type QuotaSummary,
} from '@yai/shared';

export interface QuotaErrorDetails {
  plan?: PlanId;
  remaining?: number;
  estimate?: { min: number; max: number };
}

export function quotaPercent(quota: QuotaSummary | null): number {
  if (!quota || quota.total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((quota.remaining / quota.total) * 100)));
}

export function quotaSummaryLabel(quota: QuotaSummary | null): string {
  if (!quota) return '登录后查看免费额度';
  return `剩余 ${quota.remaining} / ${quota.total} 点`;
}

export function quotaPlanName(plan: PlanId): string {
  return QUOTA_PLANS[plan].name;
}

export function quotaStateLabel(state: QuotaSummary['state']): string {
  if (state === 'exhausted') return '额度已用完';
  if (state === 'low') return '额度偏低';
  return '额度充足';
}

export function formatEstimate(estimate: { min: number; max: number }): string {
  return `${estimate.min}–${estimate.max} 点`;
}

export function builtinEstimate(modelId: BuiltinModelId): { min: number; max: number } {
  return getBuiltinModel(modelId).estimate;
}

/** 根据 usage.quotaRemaining 同步本机额度快照（总/已用/状态保持一致）。 */
export function applyRemainingToQuota(quota: QuotaSummary | null, remaining: number): QuotaSummary | null {
  if (!quota) return null;
  const safeRemaining = Math.max(0, Math.min(quota.total, Math.round(remaining)));
  return {
    ...quota,
    remaining: safeRemaining,
    used: Math.max(0, quota.total - safeRemaining),
    state: quotaState(safeRemaining, quota.total),
  };
}

export function parseQuotaErrorDetails(details: unknown): QuotaErrorDetails {
  if (!details || typeof details !== 'object') return {};
  const record = details as Record<string, unknown>;
  const result: QuotaErrorDetails = {};
  if (typeof record.plan === 'string') {
    const parsed = PlanIdSchema.safeParse(record.plan);
    if (parsed.success) result.plan = parsed.data;
  }
  if (typeof record.remaining === 'number' && Number.isFinite(record.remaining)) {
    result.remaining = Math.max(0, record.remaining);
  }
  if (record.estimate && typeof record.estimate === 'object') {
    const estimate = record.estimate as Record<string, unknown>;
    if (
      typeof estimate.min === 'number' &&
      Number.isFinite(estimate.min) &&
      typeof estimate.max === 'number' &&
      Number.isFinite(estimate.max)
    ) {
      result.estimate = { min: estimate.min, max: estimate.max };
    }
  }
  return result;
}

export function quotaConfirmMessage(input: {
  modelName: string;
  estimate: { min: number; max: number };
  remaining?: number | null;
}): string {
  const remainingText =
    typeof input.remaining === 'number' ? `当前剩余 ${input.remaining} 点` : '当前余额未同步';
  return `本次使用 ${input.modelName} 预计消耗 ${formatEstimate(input.estimate)}，${remainingText}。确认后继续，完成后按实际消耗扣减；失败不扣费。`;
}
